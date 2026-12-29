'use client';

import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { FORCE_PUBLISH_CODE } from '../hooks/use-conflict-resolution';
import type { PostEditorState } from '../hooks/use-post-editor';
import { ConflictDialog } from './ConflictDialog';
import { ForcePublishDialog } from './ForcePublishDialog';
import { PublishDialog } from './PublishDialog';
import { RevisionDialogs, type RevisionDialog } from './RevisionDialogs';

// 글 에디터가 여는 확인창 모음. 어떤 창을 열지는 PostEditor가 정하고, 여기서는 그 창과 요청을 잇는다.

type PublishFlowDialog = 'publish' | 'publishRevision' | 'discardRevision';
export type OpenDialog = PublishFlowDialog | RevisionDialog | null;

const REVISION_DIALOGS: ReadonlySet<OpenDialog> = new Set<RevisionDialog>([
  'slug',
  'schedule',
  'unpublish',
]);
const isRevisionDialog = (open: OpenDialog): open is RevisionDialog => REVISION_DIALOGS.has(open);

export function EditorDialogs({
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

/**
 * 열려 있는 충돌 확인창: 공개본 기준 버전 어긋남은 강제 확인창(수정사항 발행 또는 합치는 비공개, M3-12b2 규약 8),
 * 그 밖에는 충돌 확인창(규약 3·9).
 */
export function ConflictDialogs({ editor }: { editor: PostEditorState }) {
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
