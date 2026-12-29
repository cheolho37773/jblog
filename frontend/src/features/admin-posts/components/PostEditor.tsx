'use client';

import { useQuery } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import { ImageInsertionDialog } from '@/components/markdown-editor/ImageInsertionDialog';
import { MarkdownBodyEditor } from '@/components/markdown-editor/MarkdownBodyEditor';
import type { MarkdownSourceHandle } from '@/components/markdown-editor/MarkdownSourceInput';
import {
  useImageInsertion,
  type ImageInsertion,
} from '@/components/markdown-editor/use-image-insertion';
import { useManualSaveToast } from '../hooks/use-manual-save-toast';
import { usePostEditor, type PostEditorState } from '../hooks/use-post-editor';
import { MAX_TITLE_LENGTH } from '../lib/editor-fields';
import { CATEGORY_QUERY_KEY, fetchAdminCategories } from '@/lib/categories/category-api';
import { ConflictDialogs, EditorDialogs, type OpenDialog } from './EditorDialogs';
import { EditorNotices } from './EditorNotices';
import { EditorWorkRow } from './EditorWorkRow';
import { REFLECT_ON_PUBLISH, type InstantControls } from './panel-fields';
import { PublishPanel } from './PublishPanel';
import type { RevisionDialog } from './RevisionDialogs';

// 글 에디터 화면 (지시서 M3-11 규약 3~12·M3-12b1 충돌 확인창·M3-12b2 즉시 반영·비공개, 프론트 §7.3).
// 저장·발행·충돌·즉시 반영·비공개 흐름은 usePostEditor가, 이 파일은 배치와 입력 연결을 맡는다.
// 맨 위 작업 줄은 EditorWorkRow, 오른쪽 카드는 PublishPanel, 확인창은 EditorDialogs다 (배치는 지시서 M4-U6).

const CATEGORY_STALE_MS = 5 * 60_000;

/**
 * 충돌 확인창이 닫힌 뒤 포커스가 문서 밖(body)으로 빠졌으면 에디터 본문으로 옮긴다(규약 10).
 * 연 버튼이 남아 있으면 확인창이 그쪽으로 돌려 주므로 여기서는 손대지 않는다(예: [충돌 다시 보기]가 사라진 경우만).
 */
function useFocusEditorAfterConflict(
  open: boolean,
  sourceRef: RefObject<MarkdownSourceHandle | null>,
) {
  const wasOpen = useRef(open);
  useEffect(() => {
    const closed = wasOpen.current && !open;
    wasOpen.current = open;
    if (!closed) return;
    const focusLost = document.activeElement === null || document.activeElement === document.body;
    if (focusLost) sourceRef.current?.focus();
  }, [open, sourceRef]);
}

/** 수동 임시저장 결과 토스트(FIX-222). 영역은 늘 두고 글자만 바꿔 스크린 리더가 변화를 읽게 한다. 모양은 공개 CopyGuard 토스트와 같다. */
function SaveToast({ message }: { message: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="save-toast"
      className="pointer-events-none fixed inset-x-0 bottom-6 z-50 flex justify-center px-4"
    >
      {message && (
        <p className="bg-surface border-border text-strong text-b5 shadow-md rounded-md border px-4 py-3">
          {message}
        </p>
      )}
    </div>
  );
}

/** 단축키를 받을 수 있는가: 불러오는 중·발행·폐기 중(잠금)이거나 충돌 확인창이 열려 있으면 받지 않는다. */
const acceptsShortcuts = (editor: PostEditorState) =>
  editor.loadState === 'ready' && editor.lockingPhase === null && !editor.conflictOpen;

/** 에디터 어디서나 쓰는 단축키(규약 9·11): Cmd/Ctrl+S 저장, Cmd/Ctrl+Enter 발행 확인창. */
function useEditorShortcuts(onSave: () => void, onPublish: () => void, enabled: boolean) {
  const latest = useRef({ onSave, onPublish });
  useEffect(() => {
    latest.current = { onSave, onPublish };
  });
  useEffect(() => {
    if (!enabled) return;
    function onKeyDown(event: KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key !== 's' && key !== 'enter') return;
      // 본문 입력(CodeMirror)보다 먼저 받아 브라우저 저장 대화상자·줄 추가를 막는다.
      event.preventDefault();
      event.stopPropagation();
      if (key === 's') latest.current.onSave();
      else latest.current.onPublish();
    }
    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true });
  }, [enabled]);
}

function EditorBody({
  editor,
  sourceRef,
  images,
}: {
  editor: PostEditorState;
  sourceRef: RefObject<MarkdownSourceHandle | null>;
  images: ImageInsertion;
}) {
  const titleId = useId();
  const { fields, editFields, snapshot } = editor;
  // 발행·폐기 요청 중에는 응답으로 편집을 다시 시작하므로 입력을 잠근다(판정 8).
  const locked = editor.lockingPhase !== null;

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-col gap-2">
        <label htmlFor={titleId} className="text-b5-medium text-strong">
          제목
        </label>
        <input
          id={titleId}
          type="text"
          value={fields.title}
          maxLength={MAX_TITLE_LENGTH}
          readOnly={locked}
          onChange={(event) => editFields({ title: event.target.value })}
          className="text-h4 bg-surface text-strong placeholder:text-input-placeholder border-border-strong rounded-admin-control border px-4 py-4"
          placeholder="제목을 입력하세요"
        />
        {snapshot.mode === 'revision' && (
          <p className="text-b5 text-muted">본문과 함께 {REFLECT_ON_PUBLISH}</p>
        )}
      </div>
      <MarkdownBodyEditor
        label="본문"
        value={fields.contentMd}
        onChange={(contentMd) => editFields({ contentMd })}
        locked={locked}
        sourceRef={sourceRef}
        images={images}
      />
    </div>
  );
}

/**
 * 발행 글(revision)의 즉시 반영 필드 조작(M3-12b2 규약 2~6). 다른 서버 요청 중이거나 잠겨 있으면 막는다(저장과 동시에 보내지 않는다).
 * 초안·새 글은 모든 필드를 한 번에 저장하므로 없다(규약 1).
 */
function instantControlsOf(
  editor: PostEditorState,
  open: (dialog: RevisionDialog) => void,
): InstantControls | undefined {
  if (editor.snapshot.mode !== 'revision') return undefined;
  return {
    disabled: editor.busy || editor.lockingPhase !== null,
    featured: editor.pendingFeatured ?? editor.fields.isFeatured,
    onFeaturedChange: (checked) => void editor.setFeatured(checked),
    onChangeSlug: () => open('slug'),
    onChangeSchedule: () => open('schedule'),
  };
}

export function PostEditor({ postId }: { postId: number | 'new' }) {
  const editor = usePostEditor(postId);
  const sourceRef = useRef<MarkdownSourceHandle>(null);
  const images = useImageInsertion({
    sourceRef,
    contentMd: editor.fields.contentMd,
    locked: editor.lockingPhase !== null,
    onPickCover: (coverImageUrl) => editor.editFields({ coverImageUrl }),
  });
  const [openDialog, setOpenDialog] = useState<OpenDialog>(null);
  const categories = useQuery({
    queryKey: CATEGORY_QUERY_KEY,
    queryFn: fetchAdminCategories,
    staleTime: CATEGORY_STALE_MS,
  });
  const { snapshot, loadState } = editor;

  function openPublishDialog() {
    // 이미지 선택 창이 열려 있으면(업로드 중일 수 있다) 발행으로 들어가지 않는다. 닫으면 다시 가능하다.
    // 충돌 확인창이 열려 있을 때도 그 위에 발행 확인창을 겹쳐 열지 않는다.
    const blocked = editor.busy || editor.conflictOpen || images.pendingUploads > 0;
    if (openDialog || blocked || images.picker) return;
    if (snapshot.mode !== 'revision') setOpenDialog('publish');
    else if (snapshot.draft) setOpenDialog('publishRevision');
  }

  const { toastMessage, saveManually } = useManualSaveToast(editor);

  useEditorShortcuts(
    () => void saveManually(),
    openPublishDialog,
    acceptsShortcuts(editor) && openDialog === null,
  );
  useFocusEditorAfterConflict(editor.conflictOpen, sourceRef);
  const instant = instantControlsOf(editor, setOpenDialog);

  const heading = postId === 'new' ? '새 글' : '글 편집';
  if (loadState !== 'ready') {
    return (
      <section className="flex flex-col gap-4">
        <h1 className="text-admin-title text-strong">{heading}</h1>
        {loadState === 'loading' && (
          <p aria-live="polite" className="text-b4 text-muted">
            글을 불러오고 있습니다…
          </p>
        )}
        {loadState === 'missing' && <p className="text-b4 text-muted">글을 찾을 수 없습니다.</p>}
        {loadState === 'failed' && (
          <p role="alert" className="text-b4 text-danger">
            글을 불러오지 못했습니다. 새로고침해 주세요.
          </p>
        )}
      </section>
    );
  }

  return (
    <section className="flex flex-col gap-6">
      <h1 className="sr-only">{heading}</h1>
      <EditorWorkRow
        editor={editor}
        uploadPending={images.pendingUploads > 0}
        onSave={() => void saveManually()}
        onOpen={setOpenDialog}
      />
      <EditorNotices editor={editor} />
      <div className="laptop:grid-cols-[minmax(0,1fr)_max(288px,28%)] grid gap-6">
        <EditorBody editor={editor} sourceRef={sourceRef} images={images} />
        <PublishPanel
          mode={snapshot.mode}
          post={snapshot.post}
          fields={editor.fields}
          categories={categories.data ?? []}
          onEdit={editor.editFields}
          locked={editor.lockingPhase !== null}
          onPickCover={images.openCoverPicker}
          instant={instant}
        />
      </div>
      <EditorDialogs editor={editor} open={openDialog} onClose={() => setOpenDialog(null)} />
      <ConflictDialogs editor={editor} />
      <ImageInsertionDialog images={images} />
      <SaveToast message={toastMessage} />
    </section>
  );
}
