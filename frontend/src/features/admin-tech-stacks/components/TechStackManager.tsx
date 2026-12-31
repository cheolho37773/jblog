'use client';

import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { Notices, type Notice } from '@/components/admin/Notices';
import { AdminButton } from '@/components/admin/ui/AdminButton';
import {
  TechStackApiError,
  fetchAdminTechStacks,
  techStackQueryKey,
  type AdminTechStack,
  type TechStackScope,
} from '../lib/tech-stack-api';
import {
  DELETE_CONFIRM_TITLE,
  MESSAGES,
  deleteConfirmDescription,
} from '../lib/tech-stack-messages';
import { useRowRemovedFocus } from '@/components/admin/use-row-removed-focus';
import { useDialogSession } from '@/components/admin/use-dialog-session';
import { TECH_STACK_SCOPE_VIEWS } from '../lib/tech-stack-scope-view';
import { useTechIconLookup } from '@/lib/tech-icons/use-tech-icon-lookup';
import { useTechStackCommands } from '../lib/use-tech-stack-commands';
import { useTechStackOrder } from '../lib/use-tech-stack-order';
import { TechStackFormDialog, type TechStackSaveRequest } from './TechStackFormDialog';
import { TechStackTable } from './TechStackTable';

const MENU_SETTINGS_PATH = '/admin/settings/menus';

/** 지금 열려 있는 창. 한 번에 하나만 연다. */
type OpenDialog = { type: 'create' } | { type: 'edit' | 'delete'; techStack: AdminTechStack };

type TableProps = Omit<Parameters<typeof TechStackTable>[0], 'techStacks'>;

function ListBody({
  list,
  tableProps,
}: {
  list: UseQueryResult<AdminTechStack[]>;
  tableProps: TableProps;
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
    if (list.error instanceof TechStackApiError && list.error.isSignedOut) return null;
    return (
      <p role="alert" className="text-b4 text-danger">
        {MESSAGES.loadFailed}
      </p>
    );
  }
  if (list.data.length === 0) return <p className="text-b4 text-muted">{MESSAGES.empty}</p>;
  return <TechStackTable techStacks={list.data} {...tableProps} />;
}

/**
 * 관리자 기술스택 화면 (지시서 M4-08a·M4-09c, 프론트 §7.2). scope(About용·프로젝트용)의 목록만 다룬다. 목록은 전체를 한 번에 보이고, 생성·편집·Home 노출·순서·삭제를 맡는다.
 * 요청 결과는 표 위 안내(`Notices`) 하나로 알리며, 다음 동작을 시작할 때 지운다(규약 17).
 */
export function TechStackManager({ scope }: { scope: TechStackScope }) {
  const view = TECH_STACK_SCOPE_VIEWS[scope];
  const [notice, setNotice] = useState<Notice | null>(null);
  const notify = useMemo(
    () => ({
      status: (text: string) => setNotice({ kind: 'status', text }),
      alert: (text: string) => setNotice({ kind: 'alert', text }),
      clear: () => setNotice(null),
    }),
    [],
  );
  const { dialog, show, trackOpen } = useDialogSession<OpenDialog>();

  const list = useQuery({
    queryKey: techStackQueryKey(scope),
    queryFn: () => fetchAdminTechStacks(scope),
  });
  const logos = useTechIconLookup(
    useMemo(() => list.data?.map((item) => item.iconKey) ?? [], [list.data]),
  );
  const {
    containerRef: tableContainerRef,
    locked: orderLocked,
    move: moveTechStack,
  } = useTechStackOrder(scope, list.data, notify);
  const commands = useTechStackCommands(scope, notify, { trackOpen, close: () => show(null) });

  const rowFocus = useRowRemovedFocus(list.data);

  function open(next: OpenDialog) {
    notify.clear();
    show(next);
  }

  function save(request: TechStackSaveRequest) {
    if (request.type === 'create') return commands.create(request.input);
    if (dialog?.type !== 'edit') throw new Error('편집 중인 기술이 없습니다');
    return commands.update(dialog.techStack, request.change);
  }

  return (
    <section className="flex flex-col gap-6">
      {/* 줄을 바꾸지 않는다: 안내가 길어도 주 버튼은 좁은 화면에서 오른쪽에 남고, 안내 글자가 줄을 바꾼다. */}
      <div className="flex items-center justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 tabIndex={-1} className="text-admin-title text-strong">
            {view.title}
          </h1>
          <p className="text-b5 text-muted">
            {view.showsHome ? (
              <>
                Home의 기술 로고 섹션은{' '}
                <Link href={MENU_SETTINGS_PATH} className="text-primary-text underline">
                  메뉴 설정
                </Link>
                에서 켜야 보입니다.
              </>
            ) : (
              view.guide
            )}
          </p>
        </div>
        <AdminButton
          variant="primary"
          icon={Plus}
          className="shrink-0"
          onClick={() => open({ type: 'create' })}
        >
          새 기술
        </AdminButton>
      </div>

      <Notices notice={notice} />

      <div ref={tableContainerRef}>
        <ListBody
          list={list}
          tableProps={{
            view,
            logos,
            orderLocked,
            isToggling: (techStack) => commands.togglingIds.has(techStack.id),
            onMove: moveTechStack,
            onToggleHome: (techStack) => void commands.setShowOnHome(techStack),
            onEdit: (techStack) => open({ type: 'edit', techStack }),
            onDelete: (techStack) => {
              rowFocus.remember('delete', techStack.id);
              open({ type: 'delete', techStack });
            },
          }}
        />
      </div>

      {(dialog?.type === 'create' || dialog?.type === 'edit') && (
        <TechStackFormDialog
          view={view}
          techStack={dialog.type === 'edit' ? dialog.techStack : undefined}
          onSave={save}
          onClose={() => show(null)}
        />
      )}
      {dialog?.type === 'delete' && (
        <ConfirmDialog
          title={DELETE_CONFIRM_TITLE}
          description={deleteConfirmDescription(
            dialog.techStack.name,
            view.showsProjectCount ? dialog.techStack.projectCount : 0,
          )}
          confirmDisabled={commands.deletingIds.has(dialog.techStack.id)}
          onConfirm={() => void commands.remove(dialog.techStack)}
          onCancel={() => show(null)}
        />
      )}
    </section>
  );
}
