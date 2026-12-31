import { ArrowLeft, Eye, Send } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef } from 'react';
import { isFocusLost } from '@/components/admin/use-refocus-after-pending';
import { ActionMenu } from '@/components/admin/ui/ActionMenu';
import { AdminButton } from '@/components/admin/ui/AdminButton';
import { AdminIconLink } from '@/components/admin/ui/AdminIconButton';
import { StatusTag } from '@/components/admin/ui/StatusTag';
import { formatClockTime } from '@/lib/format-date-time';
import type { PostEditorState } from '../hooks/use-post-editor';
import type { OpenDialog } from './EditorDialogs';
import { PostStateBadges } from './PostStateBadges';

// 글 에디터 맨 위의 작업 줄 (지시서 M4-U6 규약 2~7): 왼쪽은 목록 링크·상태·저장 안내, 오른쪽은 버튼과 ⋯ 메뉴.

const POST_LIST_PATH = '/admin/posts';
const PUBLISH_BUTTON_SELECTOR = '[data-editor-publish]';
const MENU_BUTTON_SELECTOR = '[aria-haspopup="menu"]';

/**
 * 글 상태가 바뀌어 누른 버튼이 사라지거나 잠기면 포커스가 body로 빠진다. 키보드 사용자가 자리를 잃지 않게
 * 모양이 바뀐 쪽의 짝 버튼으로 잇는다. 공개본이 생겨 ⋯ 메뉴가 나타나면 ⋯ 버튼으로, 비공개로 돌아가 ⋯가 사라지면 발행 버튼으로 간다.
 * 새 글이 처음 저장되어 초안이 되는 것처럼 버튼이 그대로인 변화에서는 아무것도 하지 않는다.
 * 포커스가 이미 어딘가에 있으면(사용자가 옮겼거나 확인창이 돌려줬으면) 옮기지 않는다.
 */
function useWorkRowFocusHandoff(isPublic: boolean) {
  const rowRef = useRef<HTMLDivElement>(null);
  const wasPublic = useRef(isPublic);

  useEffect(() => {
    const changed = wasPublic.current !== isPublic;
    wasPublic.current = isPublic;
    if (!changed || !isFocusLost()) return;
    const selector = isPublic ? MENU_BUTTON_SELECTOR : PUBLISH_BUTTON_SELECTOR;
    rowRef.current?.querySelector<HTMLElement>(selector)?.focus();
  }, [isPublic]);

  return rowRef;
}

const STATUS_TEXT = {
  publishing: '발행 중…',
  discarding: '작업본 폐기 중…',
  unpublishing: '비공개로 바꾸는 중…',
  saving: '저장 중…',
  failed: '저장 실패',
  titleRequired: '제목을 입력하면 저장됩니다',
  unsaved: '저장되지 않은 변경이 있습니다',
} as const;
const UPLOAD_PENDING_NOTICE = '이미지 업로드가 끝나면 발행할 수 있습니다.';

/** 고친 내용이 아직 저장되지 않았을 때의 안내. */
function unsavedText({ saveFailed, snapshot, fields }: PostEditorState): string {
  if (saveFailed) return STATUS_TEXT.failed;
  const needsTitle = snapshot.mode === 'new' && fields.title.trim() === '';
  return needsTitle ? STATUS_TEXT.titleRequired : STATUS_TEXT.unsaved;
}

function saveStatusText(editor: PostEditorState): string {
  const { lockingPhase, saving, dirty, snapshot, lastSavedAt } = editor;
  if (lockingPhase) return STATUS_TEXT[lockingPhase];
  if (saving) return STATUS_TEXT.saving;
  if (dirty) return unsavedText(editor);
  if (lastSavedAt) return `저장됨 · ${formatClockTime(lastSavedAt)}`;
  return snapshot.draft ? `마지막 저장 ${formatClockTime(snapshot.draft.updatedAt)}` : '';
}

/** 저장·즉시 반영 안내. 비어 있어도 영역을 두어 스크린 리더가 바뀐 내용을 읽게 한다. */
function SaveStatus({ editor }: { editor: PostEditorState }) {
  return (
    <>
      <p aria-live="polite" className="text-b5 text-muted">
        {saveStatusText(editor)}
      </p>
      <p aria-live="polite" className="text-b5-medium text-primary-text">
        {editor.noticeMessage ?? ''}
      </p>
    </>
  );
}

function PreviewLink({ postId }: { postId: number }) {
  return (
    <AdminButton asChild variant="text" icon={Eye}>
      <Link href={`/admin/preview/${postId}`} target="_blank" rel="noopener noreferrer">
        미리보기
      </Link>
    </AdminButton>
  );
}

type WorkRowProps = {
  editor: PostEditorState;
  /** 이미지 업로드 중이면 발행류 버튼을 막는다(자리 표시가 공개 본문에 남지 않게). */
  uploadPending: boolean;
  onSave: () => void;
  onOpen: (dialog: OpenDialog) => void;
};

function PublishButton({ editor, uploadPending, onOpen }: Omit<WorkRowProps, 'onSave'>) {
  const { mode, post, draft } = editor.snapshot;
  const blocked = editor.busy || uploadPending;
  if (mode !== 'revision') {
    return (
      <AdminButton
        variant="primary"
        icon={Send}
        data-editor-publish=""
        disabled={blocked}
        onClick={() => onOpen('publish')}
      >
        발행
      </AdminButton>
    );
  }
  return (
    <AdminButton
      variant="primary"
      icon={Send}
      disabled={!draft || blocked}
      onClick={() => onOpen('publishRevision')}
    >
      {post?.state === 'SCHEDULED' ? '수정사항 저장(예약 유지)' : '수정사항 발행'}
    </AdminButton>
  );
}

/** 되돌리기 어려운 작업은 ⋯ 메뉴에 둔다. 요청 중에도 메뉴는 열리고 항목만 꺼진다. */
function RevisionMenu({ editor, onOpen }: Pick<WorkRowProps, 'editor' | 'onOpen'>) {
  return (
    <ActionMenu
      label="글 작업 더 보기"
      items={[
        {
          label: '작업본 폐기',
          tone: 'danger',
          disabled: !editor.snapshot.draft || editor.busy,
          onSelect: () => onOpen('discardRevision'),
        },
        {
          // 비공개는 작업본이 없어도 할 수 있다(M3-12b2 규약 7).
          label: '비공개로 전환',
          tone: 'danger',
          disabled: editor.busy || editor.lockingPhase !== null,
          onSelect: () => onOpen('unpublish'),
        },
      ]}
    />
  );
}

export function EditorWorkRow({ editor, uploadPending, onSave, onOpen }: WorkRowProps) {
  const { mode, post, draft } = editor.snapshot;
  const rowRef = useWorkRowFocusHandoff(mode === 'revision');
  return (
    <div
      ref={rowRef}
      role="group"
      aria-label="글 작업"
      className="border-admin-line rounded-lg border px-4 py-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
          <AdminIconLink label="글 목록으로" icon={ArrowLeft} href={POST_LIST_PATH} />
          {post ? (
            <PostStateBadges state={post.state} hasDraft={draft !== null} />
          ) : (
            <StatusTag tone="neutral">새 글</StatusTag>
          )}
          <SaveStatus editor={editor} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {post && <PreviewLink postId={post.id} />}
          <AdminButton disabled={editor.lockingPhase !== null} onClick={onSave}>
            임시저장
          </AdminButton>
          {/* 줄이 바뀌어도 ⋯ 버튼만 다음 줄에 남지 않게 발행 버튼과 묶는다. */}
          <div className="flex items-center gap-2">
            <PublishButton editor={editor} uploadPending={uploadPending} onOpen={onOpen} />
            {mode === 'revision' && <RevisionMenu editor={editor} onOpen={onOpen} />}
          </div>
        </div>
      </div>
      <p aria-live="polite" className="text-b5 text-muted not-empty:mt-2">
        {uploadPending ? UPLOAD_PENDING_NOTICE : ''}
      </p>
    </div>
  );
}
