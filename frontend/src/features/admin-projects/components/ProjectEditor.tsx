'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRef, useState } from 'react';
import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { Notices } from '@/components/admin/Notices';
import { useLeaveGuard } from '@/components/admin/use-leave-guard';
import { useNotice } from '@/components/admin/use-notice';
import { useUnloadWarning } from '@/components/admin/use-unload-warning';
import { ImageInsertionDialog } from '@/components/markdown-editor/ImageInsertionDialog';
import type { MarkdownSourceHandle } from '@/components/markdown-editor/MarkdownSourceInput';
import { useImageInsertion } from '@/components/markdown-editor/use-image-insertion';
import { Button } from '@/components/ui/Button';
import { ProjectApiError, fetchAdminProject, type AdminProject } from '../lib/project-api';
import { isProjectDirty } from '../lib/project-form';
import { EDITOR_MESSAGES, LEAVE_CONFIRM, SLUG_CONFIRM } from '../lib/project-messages';
import { useProjectForm } from '../lib/use-project-form';
import { useProjectSave } from '../lib/use-project-save';
import { useSaveShortcut } from '../lib/use-save-shortcut';
import { ProjectContentFields } from './ProjectContentFields';
import { ProjectSettingsFields } from './ProjectSettingsFields';

// 프로젝트 추가·편집 화면 (지시서 M4-10b 규약 9~27). 폼 값은 useProjectForm, 저장 흐름은 useProjectSave가 맡고
// 이 파일은 불러오기와 배치·확인창 연결을 맡는다.

const LIST_PATH = '/admin/projects';
const NEW_TITLE = '새 프로젝트';
const EDIT_TITLE = '프로젝트 편집';
const HTTP_NOT_FOUND = 404;

function saveStatusText(saving: boolean, dirty: boolean): string {
  if (saving) return EDITOR_MESSAGES.saving;
  return dirty ? EDITOR_MESSAGES.unsaved : '';
}

/** initial이 없으면 새 프로젝트다. 처음 한 번만 폼을 채우고, 첫 저장 뒤에는 다시 마운트하지 않고 편집으로 바뀐다. */
function ProjectEditorForm({ initial }: { initial?: AdminProject }) {
  const sourceRef = useRef<MarkdownSourceHandle>(null);
  const { notice, notify } = useNotice();
  const form = useProjectForm(initial, sourceRef);
  const images = useImageInsertion({
    sourceRef,
    contentMd: form.values.contentMd,
    locked: false,
  });
  const uploading = images.pendingUploads > 0;
  const { saving, save, confirmingSlug, confirmSlugChange, cancelSlugChange } = useProjectSave({
    form,
    notify,
    uploading,
  });
  const dirty = isProjectDirty(form.saved, form.values);
  const losesWorkOnLeave = dirty || saving || uploading;
  const leaveGuard = useLeaveGuard(losesWorkOnLeave);
  useUnloadWarning(losesWorkOnLeave);
  useSaveShortcut(save);

  return (
    <section className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <Link href={LIST_PATH} className="text-b5-medium text-primary-text self-start py-2">
          목록으로
        </Link>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-h1 text-strong">{form.saved ? EDIT_TITLE : NEW_TITLE}</h1>
          <div className="flex flex-wrap items-center gap-3">
            <p aria-live="polite" className="text-b5 text-muted">
              {saveStatusText(saving, dirty)}
            </p>
            <Button
              variant="primary"
              className="px-6 py-2"
              disabled={saving || uploading}
              onClick={save}
            >
              저장
            </Button>
          </div>
        </div>
        <p aria-live="polite" className="text-b5 text-muted empty:hidden">
          {uploading ? EDITOR_MESSAGES.uploadPending : ''}
        </p>
        <Notices notice={notice} />
      </div>
      <div className="laptop:grid-cols-[minmax(0,1fr)_20rem] grid gap-8">
        <ProjectContentFields form={form} sourceRef={sourceRef} images={images} />
        <ProjectSettingsFields form={form} />
      </div>
      <ImageInsertionDialog images={images} />
      {confirmingSlug && (
        <ConfirmDialog
          {...SLUG_CONFIRM}
          onConfirm={confirmSlugChange}
          onCancel={cancelSlugChange}
        />
      )}
      {leaveGuard.pendingHref !== null && (
        <ConfirmDialog
          {...LEAVE_CONFIRM}
          onConfirm={leaveGuard.confirm}
          onCancel={leaveGuard.cancel}
        />
      )}
    </section>
  );
}

function LoadFailure({ error }: { error: Error }) {
  if (error instanceof ProjectApiError) {
    // 401이면 adminApi가 로그인으로 보내는 중이라 안내하지 않는다.
    if (error.isSignedOut) return null;
    if (error.status === HTTP_NOT_FOUND) {
      return <p className="text-b4 text-muted">{EDITOR_MESSAGES.missing}</p>;
    }
  }
  return (
    <p role="alert" className="text-b4 text-danger">
      {EDITOR_MESSAGES.loadFailed}
    </p>
  );
}

// 편집 화면을 열 때마다 새 번호를 받는다. 렌더 사이에는 바뀌지 않는다(useState 초기값).
let openCount = 0;

function StoredProjectEditor({ projectId }: { projectId: number }) {
  const [openId] = useState(() => (openCount += 1));
  // 열 때마다 별도 키·gcTime 0으로 새로 받는다: 캐시를 함께 쓰면 이전에 연 화면의 옛 값으로 폼을 채워 다른 탭의 변경을 덮어쓴다.
  // 폼은 처음 받은 값만 쓰므로 창 포커스 등으로 다시 받지 않는다(staleTime).
  const project = useQuery({
    queryKey: ['admin', 'project-detail', projectId, openId],
    queryFn: () => fetchAdminProject(projectId),
    gcTime: 0,
    staleTime: Infinity,
  });

  // 받은 값이 있으면 이후 재조회가 실패해도 편집 화면은 그대로 둔다.
  if (project.data) return <ProjectEditorForm initial={project.data} />;
  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-h1 text-strong">{EDIT_TITLE}</h1>
      {project.isError ? (
        <LoadFailure error={project.error} />
      ) : (
        <p aria-live="polite" className="text-b4 text-muted">
          {EDITOR_MESSAGES.loading}
        </p>
      )}
    </section>
  );
}

export function ProjectEditor({ projectId }: { projectId: number | 'new' }) {
  if (projectId === 'new') return <ProjectEditorForm />;
  return <StoredProjectEditor projectId={projectId} />;
}
