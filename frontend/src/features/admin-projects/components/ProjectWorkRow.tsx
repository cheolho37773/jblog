import { ArrowLeft, Check } from 'lucide-react';
import { AdminButton } from '@/components/admin/ui/AdminButton';
import { AdminIconLink } from '@/components/admin/ui/AdminIconButton';
import { StatusTag } from '@/components/admin/ui/StatusTag';
import type { AdminProject } from '../lib/project-api';
import { EDITOR_MESSAGES } from '../lib/project-messages';

// 편집 화면 맨 위의 작업 줄 (지시서 M4-U7 규약 5): 왼쪽은 목록 링크·제목·상태·저장 안내, 오른쪽은 "저장".

const LIST_PATH = '/admin/projects';
const NEW_TITLE = '새 프로젝트';
const EDIT_TITLE = '프로젝트 편집';

function saveStatusText(saving: boolean, dirty: boolean): string {
  if (saving) return EDITOR_MESSAGES.saving;
  return dirty ? EDITOR_MESSAGES.unsaved : '';
}

type ProjectWorkRowProps = {
  /** 마지막으로 저장된 프로젝트. 한 번도 저장하지 않은 새 프로젝트면 없다. */
  saved: AdminProject | undefined;
  saving: boolean;
  dirty: boolean;
  uploading: boolean;
  onSave: () => void;
};

export function ProjectWorkRow({ saved, saving, dirty, uploading, onSave }: ProjectWorkRowProps) {
  return (
    <div
      role="group"
      aria-label="프로젝트 작업"
      className="border-admin-line rounded-lg border px-4 py-3"
    >
      {/* 바깥 줄은 바꾸지 않는다: 왼쪽 묶음이 줄어들며 그 안에서 줄을 바꿔 "저장"이 늘 오른쪽에 있다. */}
      <div className="flex items-center justify-between gap-x-4">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
          <AdminIconLink label="프로젝트 목록으로" icon={ArrowLeft} href={LIST_PATH} />
          <h1 className="text-h4 text-strong">{saved ? EDIT_TITLE : NEW_TITLE}</h1>
          {/* 상태는 저장된 값 기준이다. 스위치를 바꿔도 저장하기 전에는 그대로다. */}
          {saved && (
            <StatusTag tone={saved.isPublished ? 'success' : 'neutral'}>
              {saved.isPublished ? '공개' : '비공개'}
            </StatusTag>
          )}
          <p aria-live="polite" className="text-b5 text-muted">
            {saveStatusText(saving, dirty)}
          </p>
        </div>
        <AdminButton
          variant="primary"
          icon={Check}
          className="shrink-0"
          disabled={saving || uploading}
          onClick={onSave}
        >
          저장
        </AdminButton>
      </div>
      <p aria-live="polite" className="text-b5 text-muted not-empty:mt-2">
        {uploading ? EDITOR_MESSAGES.uploadPending : ''}
      </p>
    </div>
  );
}
