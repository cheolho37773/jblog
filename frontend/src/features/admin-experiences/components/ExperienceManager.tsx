'use client';

import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { Notices } from '@/components/admin/Notices';
import { useRowRemovedFocus } from '@/components/admin/use-row-removed-focus';
import { useDialogSession } from '@/components/admin/use-dialog-session';
import { useNotice } from '@/components/admin/use-notice';
import { AdminButton } from '@/components/admin/ui/AdminButton';
import {
  EXPERIENCE_QUERY_KEY,
  ExperienceApiError,
  fetchAdminExperiences,
  type AdminExperience,
} from '../lib/experience-api';
import {
  DELETE_CONFIRM_TITLE,
  MESSAGES,
  deleteConfirmDescription,
  rowName,
} from '../lib/experience-messages';
import { useExperienceCommands } from '../lib/use-experience-commands';
import { useExperienceOrder } from '../lib/use-experience-order';
import { ExperienceFormDialog, type ExperienceSaveRequest } from './ExperienceFormDialog';
import { ExperienceTable, type ExperienceRowHandlers } from './ExperienceTable';

/** 지금 열려 있는 창. 한 번에 하나만 연다. */
type OpenDialog = { type: 'create' } | { type: 'edit' | 'delete'; experience: AdminExperience };

function ListBody({
  list,
  rowHandlers,
}: {
  list: UseQueryResult<AdminExperience[]>;
  rowHandlers: ExperienceRowHandlers;
}) {
  if (list.isPending) {
    return (
      <p role="status" aria-live="polite" className="text-b4 text-muted">
        {MESSAGES.loading}
      </p>
    );
  }
  if (list.isError) {
    // 401이면 adminApi가 로그인으로 보내는 중이라 안내하지 않는다.
    if (list.error instanceof ExperienceApiError && list.error.isSignedOut) return null;
    return (
      <p role="alert" className="text-b4 text-danger">
        {MESSAGES.loadFailed}
      </p>
    );
  }
  if (list.data.length === 0) return <p className="text-b4 text-muted">{MESSAGES.empty}</p>;
  return <ExperienceTable experiences={list.data} {...rowHandlers} />;
}

/**
 * 관리자 경력 화면 (지시서 M4-09, 프론트 §7.2). 목록은 전체를 한 번에 보이고, 생성·편집·순서·삭제를 맡는다.
 * 요청 결과는 표 위 안내(`Notices`) 하나로 알리며, 다음 동작을 시작할 때 지운다(규약 15).
 * 순서·명령·폼은 각각의 훅과 컴포넌트가 맡고 여기서는 조립만 한다.
 */
export function ExperienceManager() {
  const { notice, notify } = useNotice();
  const { dialog, show, trackOpen } = useDialogSession<OpenDialog>();
  const list = useQuery({ queryKey: EXPERIENCE_QUERY_KEY, queryFn: fetchAdminExperiences });
  const {
    containerRef: tableContainerRef,
    locked: orderLocked,
    move: moveExperience,
  } = useExperienceOrder(list.data, notify);
  const commands = useExperienceCommands(notify, { trackOpen, close: () => show(null) });

  const rowFocus = useRowRemovedFocus(list.data);

  function open(next: OpenDialog) {
    notify.clear();
    show(next);
  }

  function save(request: ExperienceSaveRequest) {
    if (request.type === 'create') return commands.create(request.input);
    if (dialog?.type !== 'edit') throw new Error('편집 중인 경력이 없습니다');
    return commands.update(dialog.experience, request.change);
  }

  return (
    <section className="flex flex-col gap-6">
      {/* 줄을 바꾸지 않는다: 안내가 길어도 주 버튼은 좁은 화면에서 오른쪽에 남고, 안내 글자가 줄을 바꾼다. */}
      <div className="flex items-center justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 tabIndex={-1} className="text-admin-title text-strong">
            경력
          </h1>
          <p className="text-b5 text-muted">{MESSAGES.pageGuide}</p>
        </div>
        <AdminButton
          variant="primary"
          icon={Plus}
          className="shrink-0"
          onClick={() => open({ type: 'create' })}
        >
          새 경력
        </AdminButton>
      </div>

      <Notices notice={notice} />

      <div ref={tableContainerRef}>
        <ListBody
          list={list}
          rowHandlers={{
            orderLocked,
            onMove: moveExperience,
            onEdit: (experience) => open({ type: 'edit', experience }),
            onDelete: (experience) => {
              rowFocus.remember('delete', experience.id);
              open({ type: 'delete', experience });
            },
          }}
        />
      </div>

      {(dialog?.type === 'create' || dialog?.type === 'edit') && (
        <ExperienceFormDialog
          experience={dialog.type === 'edit' ? dialog.experience : undefined}
          onSave={save}
          onClose={() => show(null)}
        />
      )}
      {dialog?.type === 'delete' && (
        <ConfirmDialog
          title={DELETE_CONFIRM_TITLE}
          description={deleteConfirmDescription(rowName(dialog.experience))}
          confirmDisabled={commands.deletingIds.has(dialog.experience.id)}
          onConfirm={() => void commands.remove(dialog.experience)}
          onCancel={() => show(null)}
        />
      )}
    </section>
  );
}
