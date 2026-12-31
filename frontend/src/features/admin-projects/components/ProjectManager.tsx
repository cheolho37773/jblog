'use client';

import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import Link from 'next/link';
import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { Notices } from '@/components/admin/Notices';
import { useRowRemovedFocus } from '@/components/admin/use-row-removed-focus';
import { useDialogSession } from '@/components/admin/use-dialog-session';
import { useNotice } from '@/components/admin/use-notice';
import { AdminButton } from '@/components/admin/ui/AdminButton';
import {
  PROJECT_LIST_QUERY_KEY,
  ProjectApiError,
  fetchAdminProjects,
  type AdminProjectListItem,
} from '../lib/project-api';
import {
  DELETE_CONFIRM_TITLE,
  LIST_MESSAGES,
  deleteConfirmDescription,
} from '../lib/project-messages';
import { useProjectDelete } from '../lib/use-project-delete';
import { useProjectOrder } from '../lib/use-project-order';
import type { ProjectCardHandlers } from './ProjectCard';
import { ProjectCardList } from './ProjectCardList';

function ListBody({
  list,
  rowHandlers,
}: {
  list: UseQueryResult<AdminProjectListItem[]>;
  rowHandlers: ProjectCardHandlers;
}) {
  if (list.isPending) {
    return (
      <p role="status" aria-live="polite" className="text-b4 text-muted">
        {LIST_MESSAGES.loading}
      </p>
    );
  }
  if (list.isError) {
    // 401이면 adminApi가 로그인으로 보내는 중이라 안내하지 않는다.
    if (list.error instanceof ProjectApiError && list.error.isSignedOut) return null;
    return (
      <p role="alert" className="text-b4 text-danger">
        {LIST_MESSAGES.loadFailed}
      </p>
    );
  }
  if (list.data.length === 0) return <p className="text-b4 text-muted">{LIST_MESSAGES.empty}</p>;
  return <ProjectCardList projects={list.data} {...rowHandlers} />;
}

/**
 * 관리자 프로젝트 목록 (지시서 M4-10b 규약 1~8, 프론트 §7.2). 순서와 삭제를 맡고, 추가·편집은 따로 있는 화면으로 간다.
 * 요청 결과는 목록 위 안내(`Notices`) 하나로 알리며, 다음 동작을 시작할 때 지운다.
 */
export function ProjectManager() {
  const { notice, notify } = useNotice();
  const { dialog: deleteTarget, show, trackOpen } = useDialogSession<AdminProjectListItem>();
  const list = useQuery({ queryKey: PROJECT_LIST_QUERY_KEY, queryFn: fetchAdminProjects });
  const {
    containerRef: listContainerRef,
    locked: orderLocked,
    move: moveProject,
  } = useProjectOrder(list.data, notify);
  const { deletingIds, remove } = useProjectDelete(notify, { trackOpen, close: () => show(null) });

  const rowFocus = useRowRemovedFocus(list.data);

  function askDelete(project: AdminProjectListItem) {
    notify.clear();
    rowFocus.remember('delete', project.id);
    show(project);
  }

  return (
    <section className="flex flex-col gap-6">
      {/* 줄을 바꾸지 않는다: 안내가 길어도 주 버튼은 좁은 화면에서 오른쪽에 남고, 안내 글자가 줄을 바꾼다. */}
      <div className="flex items-center justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 tabIndex={-1} className="text-admin-title text-strong">
            프로젝트
          </h1>
          <p className="text-b5 text-muted">{LIST_MESSAGES.pageGuide}</p>
        </div>
        <AdminButton asChild variant="primary" icon={Plus} className="shrink-0">
          <Link href="/admin/projects/new">새 프로젝트</Link>
        </AdminButton>
      </div>

      <Notices notice={notice} />

      <div ref={listContainerRef}>
        <ListBody
          list={list}
          rowHandlers={{ orderLocked, onMove: moveProject, onDelete: askDelete }}
        />
      </div>

      {deleteTarget && (
        <ConfirmDialog
          title={DELETE_CONFIRM_TITLE}
          description={deleteConfirmDescription(deleteTarget)}
          confirmDisabled={deletingIds.has(deleteTarget.id)}
          onConfirm={() => void remove(deleteTarget)}
          onCancel={() => show(null)}
        />
      )}
    </section>
  );
}
