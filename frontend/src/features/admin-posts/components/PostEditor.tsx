'use client';

import { useQuery } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { Button } from '@/components/ui/Button';
import { cn } from '@/lib/cn';
import { formatClockTime } from '@/lib/format-date-time';
import { ImagePickerDialog } from '@/components/admin/ImagePickerDialog';
import { FORCE_PUBLISH_CODE } from '../hooks/use-conflict-resolution';
import { useImageInsertion, type ImageInsertion } from '../hooks/use-image-insertion';
import { useManualSaveToast } from '../hooks/use-manual-save-toast';
import { usePostEditor, type PostEditorState } from '../hooks/use-post-editor';
import { MAX_TITLE_LENGTH } from '../lib/editor-fields';
import {
  applyImageLayout,
  applyMarkdownCommand,
  type ImageLayout,
  type MarkdownCommand,
} from '../lib/markdown-commands';
import { CATEGORY_QUERY_KEY, fetchAdminCategories } from '@/lib/categories/category-api';
import { ConflictDialog } from './ConflictDialog';
import { EditorToolbar } from './EditorToolbar';
import { ForcePublishDialog } from './ForcePublishDialog';
import { MarkdownPreview } from './MarkdownPreview';
import { MarkdownSourceInput, type MarkdownSourceHandle } from './MarkdownSourceInput';
import { PublishDialog } from './PublishDialog';
import { PublishPanel, REFLECT_ON_PUBLISH, type InstantControls } from './PublishPanel';
import { RevisionDialogs, type RevisionDialog } from './RevisionDialogs';

// 글 에디터 화면 (지시서 M3-11 규약 3~12·M3-12b1 충돌 확인창·M3-12b2 즉시 반영·비공개, 프론트 §7.3).
// 저장·발행·충돌·즉시 반영·비공개 흐름은 usePostEditor가, 이 파일은 배치와 입력 연결을 맡는다.

const STATUS_TEXT = {
  publishing: '발행 중…',
  discarding: '작업본 폐기 중…',
  unpublishing: '비공개로 바꾸는 중…',
  saving: '저장 중…',
  failed: '저장 실패',
  titleRequired: '제목을 입력하면 저장됩니다',
  unsaved: '저장되지 않은 변경이 있습니다',
} as const;

const NO_DRAFT_BAR = '공개본을 편집합니다. 저장하면 작업본이 만들어집니다';
const draftBar = (savedAt: string) =>
  `공개본과 다른 작업본을 편집 중입니다 · 마지막 저장 ${formatClockTime(savedAt)}`;

type PaneMode = 'edit' | 'split' | 'preview';
type PublishFlowDialog = 'publish' | 'publishRevision' | 'discardRevision';
type OpenDialog = PublishFlowDialog | RevisionDialog | null;

const VIEW_TABS: ReadonlyArray<{ view: PaneMode; label: string }> = [
  { view: 'edit', label: 'Edit' },
  { view: 'split', label: 'Split' },
  { view: 'preview', label: 'Preview' },
];

// 태블릿 폭(--breakpoint-tablet) 미만은 두 칸을 나란히 둘 자리가 없어 Edit·Preview만 둔다(규약 11).
const TABLET_QUERY = '(min-width: 768px)';

const CATEGORY_STALE_MS = 5 * 60_000;

function useTabletUp(): boolean {
  const [matches, setMatches] = useState(
    () => typeof window.matchMedia !== 'function' || window.matchMedia(TABLET_QUERY).matches,
  );
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const media = window.matchMedia(TABLET_QUERY);
    const update = () => setMatches(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  return matches;
}

function saveStatusText(editor: PostEditorState): string {
  const { lockingPhase, saving, saveFailed, dirty, snapshot, fields, lastSavedAt } = editor;
  if (lockingPhase) return STATUS_TEXT[lockingPhase];
  if (saving) return STATUS_TEXT.saving;
  if (saveFailed && dirty) return STATUS_TEXT.failed;
  if (dirty && snapshot.mode === 'new' && fields.title.trim() === '') {
    return STATUS_TEXT.titleRequired;
  }
  if (dirty) return STATUS_TEXT.unsaved;
  return lastSavedAt ? `저장됨 · ${formatClockTime(lastSavedAt)}` : '';
}

/** 발행 글 편집 화면 위의 상태 바(규약 8): 공개본은 수정사항 발행 전까지 바뀌지 않는다는 것을 알린다. */
function RevisionBar({ editor }: { editor: PostEditorState }) {
  const { mode, draft } = editor.snapshot;
  if (mode !== 'revision') return null;
  return (
    <p className="bg-primary-soft text-primary-text text-b5-medium rounded-md px-4 py-3">
      {draft ? draftBar(draft.updatedAt) : NO_DRAFT_BAR}
    </p>
  );
}

function BackupNotice({ editor }: { editor: PostEditorState }) {
  if (!editor.backupNotice) return null;
  return (
    <div className="border-border-strong bg-surface-2 flex flex-wrap items-center gap-3 rounded-md border px-4 py-3">
      <p className="text-b5 text-body mr-auto">저장되지 않은 내용이 있습니다</p>
      <Button variant="primary" className="px-3 py-1.5" onClick={editor.restoreBackup}>
        복원
      </Button>
      <Button variant="outline" className="px-3 py-1.5" onClick={editor.discardBackup}>
        버리기
      </Button>
    </div>
  );
}

const CONFLICT_PENDING_NOTICE = '저장 충돌을 해결해야 저장할 수 있습니다.';

/** [나중에]로 충돌 확인창을 닫은 동안의 안내(M3-12b1 규약 7). 자동저장은 멈춰 있고 [충돌 다시 보기]로 같은 창을 연다. */
function ConflictPendingNotice({ editor }: { editor: PostEditorState }) {
  const { conflict, conflictOpen } = editor;
  if (!conflict || conflictOpen || conflict.code === FORCE_PUBLISH_CODE) return null;
  return (
    <div className="border-border-strong bg-surface-2 flex flex-wrap items-center gap-3 rounded-md border px-4 py-3">
      <p role="alert" className="text-b5 text-danger mr-auto">
        {CONFLICT_PENDING_NOTICE}
      </p>
      <Button variant="outline" className="px-3 py-1.5" onClick={editor.reopenConflict}>
        충돌 다시 보기
      </Button>
    </div>
  );
}

/**
 * 열려 있는 충돌 확인창: 공개본 기준 버전 어긋남은 강제 확인창(수정사항 발행 또는 합치는 비공개, M3-12b2 규약 8),
 * 그 밖에는 충돌 확인창(규약 3·9).
 */
function ConflictDialogs({ editor }: { editor: PostEditorState }) {
  const { conflict, conflictOpen } = editor;
  if (!conflict || !conflictOpen) return null;
  if (conflict.code === FORCE_PUBLISH_CODE) {
    const force = conflict.action === 'unpublish' ? editor.forceUnpublish : editor.forcePublish;
    return (
      <ForcePublishDialog
        server={conflict.server}
        mine={conflict.mine}
        retried={conflict.retried}
        action={conflict.action}
        onForcePublish={() => void force()}
        onCancel={editor.cancelForcePublish}
      />
    );
  }
  return (
    <ConflictDialog
      code={conflict.code}
      server={conflict.server}
      mine={conflict.mine}
      allowApplyMine={conflict.allowApplyMine}
      onLoadServer={editor.loadServerVersion}
      onApplyMine={() => void editor.applyMyVersion()}
      onLater={editor.postponeConflict}
    />
  );
}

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

function ViewTabs({
  view,
  tabletUp,
  onSelect,
}: {
  view: PaneMode;
  tabletUp: boolean;
  onSelect: (view: PaneMode) => void;
}) {
  const tabs = tabletUp ? VIEW_TABS : VIEW_TABS.filter((tab) => tab.view !== 'split');
  return (
    <div role="tablist" aria-label="편집 화면" className="bg-bg-subtle flex rounded-md p-1">
      {tabs.map((tab) => (
        <button
          key={tab.view}
          type="button"
          role="tab"
          aria-selected={view === tab.view}
          onClick={() => onSelect(tab.view)}
          className={cn(
            'text-b5-medium min-h-9 rounded-sm px-3',
            view === tab.view ? 'bg-surface text-strong' : 'text-muted hover:text-strong',
          )}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}

const UPLOAD_PENDING_NOTICE = '이미지 업로드가 끝나면 발행할 수 있습니다.';

/** 이미지 업로드 중이면 발행류 버튼을 막는 이유를 알린다(자리 표시가 공개 본문에 남지 않게). 영역은 늘 두어 변화를 읽게 한다. */
function UploadPendingNotice({ pending }: { pending: boolean }) {
  return (
    <p aria-live="polite" className="text-b5 text-muted w-full">
      {pending ? UPLOAD_PENDING_NOTICE : ''}
    </p>
  );
}

function PrimaryActions({
  editor,
  onSave,
  onOpen,
  uploadPending,
}: {
  editor: PostEditorState;
  onSave: () => void;
  onOpen: (dialog: OpenDialog) => void;
  uploadPending: boolean;
}) {
  const { mode, post, draft } = editor.snapshot;
  const saveButton = (
    <Button
      variant="outline"
      className="px-4 py-2"
      disabled={editor.lockingPhase !== null}
      onClick={onSave}
    >
      임시저장
    </Button>
  );
  if (mode !== 'revision') {
    return (
      <>
        {saveButton}
        <Button
          variant="primary"
          className="px-4 py-2"
          disabled={editor.busy || uploadPending}
          onClick={() => onOpen('publish')}
        >
          발행
        </Button>
        <UploadPendingNotice pending={uploadPending} />
      </>
    );
  }
  const publishLabel = post?.state === 'SCHEDULED' ? '수정사항 저장(예약 유지)' : '수정사항 발행';
  return (
    <>
      {saveButton}
      <Button
        variant="primary"
        className="px-4 py-2"
        disabled={!draft || editor.busy || uploadPending}
        onClick={() => onOpen('publishRevision')}
      >
        {publishLabel}
      </Button>
      <Button
        variant="outline"
        className="text-danger px-4 py-2"
        disabled={!draft || editor.busy}
        onClick={() => onOpen('discardRevision')}
      >
        작업본 폐기
      </Button>
      {/* 비공개는 작업본이 없어도 할 수 있다(M3-12b2 규약 7). 다른 요청 중에는 같은 줄에서 기다리지 않고 막는다. */}
      <Button
        variant="outline"
        className="text-danger px-4 py-2"
        disabled={editor.busy || editor.lockingPhase !== null}
        onClick={() => onOpen('unpublish')}
      >
        비공개로 전환
      </Button>
      <UploadPendingNotice pending={uploadPending} />
    </>
  );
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

const REVISION_DIALOGS: ReadonlySet<OpenDialog> = new Set<RevisionDialog>([
  'slug',
  'schedule',
  'unpublish',
]);
const isRevisionDialog = (open: OpenDialog): open is RevisionDialog => REVISION_DIALOGS.has(open);

function EditorDialogs({
  editor,
  open,
  onClose,
}: {
  editor: PostEditorState;
  open: OpenDialog;
  onClose: () => void;
}) {
  if (isRevisionDialog(open)) {
    return <RevisionDialogs open={open} editor={editor} onClose={onClose} />;
  }
  return <PublishFlowDialogs editor={editor} open={open} onClose={onClose} />;
}

function PublishFlowDialogs({
  editor,
  open,
  onClose,
}: {
  editor: PostEditorState;
  open: PublishFlowDialog | null;
  onClose: () => void;
}) {
  const scheduled = editor.snapshot.post?.state === 'SCHEDULED';
  if (open === 'publish') {
    return (
      <PublishDialog
        onCancel={onClose}
        onPublish={(publishedAt) => {
          onClose();
          void editor.publish(publishedAt);
        }}
      />
    );
  }
  if (open === 'publishRevision') {
    return (
      <ConfirmDialog
        title={scheduled ? '수정사항을 저장할까요?' : '수정사항을 발행할까요?'}
        description={
          scheduled
            ? '작업본 내용을 예약된 글에 반영합니다. 예약 시각은 그대로입니다.'
            : '작업본 내용을 공개본에 반영합니다. 공개 사이트에 바로 보입니다.'
        }
        onCancel={onClose}
        onConfirm={() => {
          onClose();
          void editor.publishRevision();
        }}
      />
    );
  }
  if (open === 'discardRevision') {
    return (
      <ConfirmDialog
        title="작업본을 폐기할까요?"
        description="작업본의 변경이 사라지고 공개본 내용으로 돌아갑니다. 되돌릴 수 없습니다."
        onCancel={onClose}
        onConfirm={() => {
          onClose();
          void editor.discardRevision();
        }}
      />
    );
  }
  return null;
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
  const tabletUp = useTabletUp();
  const [view, setView] = useState<PaneMode>('edit');
  const shownView: PaneMode = view === 'split' && !tabletUp ? 'edit' : view;
  const { fields, editFields, snapshot } = editor;
  // 발행·폐기 요청 중에는 응답으로 편집을 다시 시작하므로 입력을 잠근다(판정 8).
  const locked = editor.lockingPhase !== null;

  function runCommand(command: MarkdownCommand) {
    const input = sourceRef.current;
    if (!input || locked) return;
    // [이미지]는 빈 틀 대신 이미지 선택 창을 연다(M3-12a 규약 8).
    if (command === 'image') {
      images.openBodyPicker();
      return;
    }
    const { from, to } = input.getSelection();
    const result = applyMarkdownCommand(command, { text: fields.contentMd, from, to });
    input.replace(result.text, result.from, result.to);
    input.focus();
  }

  function runImageLayout(layout: ImageLayout) {
    const input = sourceRef.current;
    if (!input || locked) return;
    const { from, to } = input.getSelection();
    const result = applyImageLayout({ text: fields.contentMd, from, to }, layout);
    input.replace(result.text, result.from, result.to);
    input.focus();
  }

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
          className="text-h4 bg-input-bg text-strong placeholder:text-input-placeholder border-border-strong rounded-md border px-4 py-3"
          placeholder="제목을 입력하세요"
        />
        {snapshot.mode === 'revision' && (
          <p className="text-b5 text-muted">본문과 함께 {REFLECT_ON_PUBLISH}</p>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <EditorToolbar
          onCommand={runCommand}
          onApplyImageLayout={runImageLayout}
          disabled={locked || shownView === 'preview'}
        />
        <ViewTabs view={shownView} tabletUp={tabletUp} onSelect={setView} />
      </div>
      <div className={cn('grid gap-4', shownView === 'split' && 'tablet:grid-cols-2')}>
        {/* 미리보기만 볼 때도 입력은 남겨 두어 실행 취소 기록·선택을 잃지 않는다. */}
        <div className={cn('min-w-0', shownView === 'preview' && 'hidden')}>
          <MarkdownSourceInput
            label="본문"
            value={fields.contentMd}
            readOnly={locked}
            onChange={(contentMd) => {
              images.noteText(contentMd);
              editFields({ contentMd });
            }}
            inputRef={sourceRef}
            onFiles={images.insertFiles}
          />
        </div>
        {shownView !== 'edit' && (
          <div className="border-border min-w-0 rounded-md border p-4">
            <MarkdownPreview markdown={fields.contentMd} />
          </div>
        )}
      </div>
      {/* 입력 영역은 Preview에서 숨겨지므로, 업로드 실패 안내는 보기 모드와 관계없이 보이는 이 자리에 둔다. */}
      {images.uploadMessage && (
        <p role="alert" className="text-b5 text-danger">
          {images.uploadMessage}
        </p>
      )}
    </div>
  );
}

/** 커버·본문 이미지 버튼이 함께 쓰는 이미지 선택 창. 열려 있을 때만 그린다. */
function ImageDialog({ images }: { images: ImageInsertion }) {
  if (!images.picker) return null;
  return (
    <ImagePickerDialog
      onSelect={images.selectImage}
      onClose={images.closePicker}
      // 본문 이미지는 창이 닫힌 뒤 에디터가 본문 포커스를 정한다(선택 범위를 지키려고).
      returnFocus={images.picker.kind !== 'body'}
    />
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
        <h1 className="text-h1 text-strong">{heading}</h1>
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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-h1 text-strong">{heading}</h1>
        <div className="flex flex-wrap items-center gap-3">
          {/* 즉시 반영·비공개 성공 안내(M3-12b2 규약 2·8). 비어 있어도 두어 바뀐 내용을 읽게 한다. */}
          <p aria-live="polite" className="text-b5-medium text-primary-text">
            {editor.noticeMessage ?? ''}
          </p>
          <p aria-live="polite" className="text-b5 text-muted">
            {saveStatusText(editor)}
          </p>
        </div>
      </div>
      <RevisionBar editor={editor} />
      <BackupNotice editor={editor} />
      {editor.alertMessage && (
        <p role="alert" className="text-b5 text-danger">
          {editor.alertMessage}
        </p>
      )}
      <ConflictPendingNotice editor={editor} />
      <div className="grid gap-8 laptop:grid-cols-[minmax(0,1fr)_20rem]">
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
          actions={
            <PrimaryActions
              editor={editor}
              onSave={() => void saveManually()}
              onOpen={setOpenDialog}
              uploadPending={images.pendingUploads > 0}
            />
          }
        />
      </div>
      <EditorDialogs editor={editor} open={openDialog} onClose={() => setOpenDialog(null)} />
      <ConflictDialogs editor={editor} />
      <ImageDialog images={images} />
      <SaveToast message={toastMessage} />
    </section>
  );
}
