import { AdminButton } from '@/components/admin/ui/AdminButton';
import { FORCE_PUBLISH_CODE } from '../hooks/use-conflict-resolution';
import type { PostEditorState } from '../hooks/use-post-editor';

// 작업 줄 아래에 필요할 때만 나오는 안내: 백업 복원, 오류, 충돌 대기 (지시서 M4-U6 규약 5).

const NOTICE_CLASS =
  'border-border-strong bg-surface-2 flex flex-wrap items-center gap-3 rounded-lg border px-4 py-3';
const CONFLICT_PENDING_NOTICE = '저장 충돌을 해결해야 저장할 수 있습니다.';

function BackupNotice({ editor }: { editor: PostEditorState }) {
  if (!editor.backupNotice) return null;
  return (
    <div className={NOTICE_CLASS}>
      <p className="text-b5 text-body mr-auto">저장되지 않은 내용이 있습니다</p>
      <AdminButton onClick={editor.restoreBackup}>복원</AdminButton>
      <AdminButton variant="text" onClick={editor.discardBackup}>
        버리기
      </AdminButton>
    </div>
  );
}

/** [나중에]로 충돌 확인창을 닫은 동안의 안내(M3-12b1 규약 7). 자동저장은 멈춰 있고 [충돌 다시 보기]로 같은 창을 연다. */
function ConflictPendingNotice({ editor }: { editor: PostEditorState }) {
  const { conflict, conflictOpen } = editor;
  if (!conflict || conflictOpen || conflict.code === FORCE_PUBLISH_CODE) return null;
  return (
    <div className={NOTICE_CLASS}>
      <p role="alert" className="text-b5 text-danger mr-auto">
        {CONFLICT_PENDING_NOTICE}
      </p>
      <AdminButton onClick={editor.reopenConflict}>충돌 다시 보기</AdminButton>
    </div>
  );
}

export function EditorNotices({ editor }: { editor: PostEditorState }) {
  return (
    <>
      <BackupNotice editor={editor} />
      {editor.alertMessage && (
        <p role="alert" className="text-b5 text-danger">
          {editor.alertMessage}
        </p>
      )}
      <ConflictPendingNotice editor={editor} />
    </>
  );
}
