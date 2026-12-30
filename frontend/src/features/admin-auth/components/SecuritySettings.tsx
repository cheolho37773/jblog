'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LogOut } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { AdminButton } from '@/components/admin/ui/AdminButton';
import { AdminCard } from '@/components/admin/ui/AdminCard';
import { adminApi } from '@/lib/api/client';
import { logoutAndLeave } from '@/lib/auth/logout';
import { CSRF_HEADERS } from '@/lib/auth/refresh-session';
import { AdminRequestError, adminQueryKeys, fetchSecurityOverview } from '../lib/admin-queries';
import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { LoginAuditTable } from './LoginAuditTable';
import { SessionList } from './SessionList';

const HTTP_NO_CONTENT = 204;

const MESSAGES = {
  loading: '보안 정보를 불러오고 있습니다…',
  loadFailed: '보안 정보를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
  revokeFailed: '세션을 폐기하지 못했습니다. 목록을 새로 불러왔습니다.',
  logoutAllFailed: '모든 기기에서 로그아웃하지 못했습니다. 다시 시도해 주세요.',
} as const;

// 확인창은 한 번에 하나만 연다. 무엇을 확인 중인지를 상태 하나로 둔다.
type PendingConfirm = { kind: 'revoke'; sessionId: string } | { kind: 'logout-all' };

const CONFIRM_TEXTS: Record<PendingConfirm['kind'], { title: string; description: string }> = {
  revoke: {
    title: '세션을 폐기할까요?',
    description: '그 기기는 다음 요청부터 다시 로그인해야 합니다.',
  },
  'logout-all': {
    title: '모든 기기에서 로그아웃할까요?',
    description: '이 기기를 포함한 모든 세션이 끝나고 로그인 페이지로 이동합니다.',
  },
};

async function revokeSession(sessionId: string): Promise<void> {
  const { response } = await adminApi.DELETE('/api/admin/security/sessions/{id}', {
    params: { path: { id: sessionId }, header: CSRF_HEADERS },
  });
  if (response.status !== HTTP_NO_CONTENT) throw new AdminRequestError(response.status);
}

/** 포커스를 가진 요소가 없거나 body뿐이면 포커스가 갈 곳을 잃은 것이다(누른 버튼이 사라진 뒤). */
function isFocusLost(): boolean {
  const active = document.activeElement;
  return active === null || active === document.body;
}

function isSignedOutError(error: unknown): boolean {
  return error instanceof AdminRequestError && error.isSignedOut;
}

/**
 * 보안 설정 화면 (지시서 M3-10 규약 11, M4-U9a 규약 8~13): 활성 세션 폐기, 최근 로그인 기록, 모든 기기 로그아웃.
 * 폐기를 확인해 목록이 다시 그려졌을 때 누른 버튼이 사라지고 포커스가 갈 곳을 잃었으면 제목 "활성 세션"으로 옮긴다.
 */
export function SecuritySettings() {
  const queryClient = useQueryClient();
  const overview = useQuery({
    queryKey: adminQueryKeys.securityOverview,
    queryFn: fetchSecurityOverview,
  });
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const sessionsTitleRef = useRef<HTMLHeadingElement>(null);
  // 폐기가 끝나 목록을 다시 불러오는 중인지. 다시 그려진 뒤에 포커스를 확인하려고 표시해 둔다.
  const checkFocusAfterRefresh = useRef(false);

  const refreshOverview = () =>
    queryClient.invalidateQueries({ queryKey: adminQueryKeys.securityOverview });

  const revoke = useMutation({
    mutationFn: revokeSession,
    onMutate: () => setActionError(null),
    // 실패(이미 폐기됨 404 등)여도 목록을 새로 불러와 화면을 서버 상태에 맞춘다.
    onError: (error) => {
      if (!isSignedOutError(error)) setActionError(MESSAGES.revokeFailed);
    },
    onSettled: () => {
      checkFocusAfterRefresh.current = true;
      return refreshOverview();
    },
  });

  // 다시 불러오기가 끝나 목록이 그려진 뒤에만 본다. 확인창이 닫히며 포커스를 돌려주는 일은 그보다 먼저 끝난다.
  // 사용자가 그사이 다른 곳으로 옮겼거나 버튼이 남아 포커스가 거기 있으면(실패 등) 손대지 않는다.
  useEffect(() => {
    if (!checkFocusAfterRefresh.current || overview.isFetching) return;
    checkFocusAfterRefresh.current = false;
    if (isFocusLost()) sessionsTitleRef.current?.focus();
  }, [overview.data, overview.isFetching]);

  async function logoutAllDevices() {
    setActionError(null);
    const left = await logoutAndLeave({ allDevices: true });
    if (!left) setActionError(MESSAGES.logoutAllFailed);
  }

  function confirmPending() {
    const confirmed = pendingConfirm;
    setPendingConfirm(null);
    if (confirmed?.kind === 'revoke') revoke.mutate(confirmed.sessionId);
    if (confirmed?.kind === 'logout-all') void logoutAllDevices();
  }

  const loadFailed = overview.isError && !isSignedOutError(overview.error);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-admin-title text-strong">보안 설정</h1>
        <p className="text-b5 text-muted">최근 로그인 기록과 로그인된 기기를 확인합니다.</p>
      </div>

      {actionError && (
        <p role="alert" className="text-b5 text-danger">
          {actionError}
        </p>
      )}
      {loadFailed && (
        <p role="alert" className="text-b5 text-danger">
          {MESSAGES.loadFailed}
        </p>
      )}
      {overview.isPending && (
        <p aria-live="polite" className="text-b5 text-muted">
          {MESSAGES.loading}
        </p>
      )}

      {overview.data && (
        <>
          <AdminCard aria-labelledby="sessions-title" className="flex flex-col gap-3">
            <h2
              id="sessions-title"
              ref={sessionsTitleRef}
              tabIndex={-1}
              className="text-b4-medium text-strong"
            >
              활성 세션
            </h2>
            <SessionList
              sessions={overview.data.sessions}
              onRevoke={(sessionId) => setPendingConfirm({ kind: 'revoke', sessionId })}
            />
          </AdminCard>

          <section aria-labelledby="login-audits-title" className="flex flex-col gap-3">
            <h2 id="login-audits-title" className="text-b4-medium text-strong">
              최근 로그인 기록
            </h2>
            <LoginAuditTable audits={overview.data.loginAudits} />
          </section>
        </>
      )}

      <AdminCard
        aria-labelledby="logout-all-title"
        className="flex flex-wrap items-center justify-between gap-4"
      >
        <div className="flex flex-col gap-1">
          <h2 id="logout-all-title" className="text-b4-medium text-strong">
            모든 기기에서 로그아웃
          </h2>
          <p className="text-b5 text-muted">이 기기를 포함한 모든 세션을 끝냅니다.</p>
        </div>
        <AdminButton
          variant="danger"
          icon={LogOut}
          className="shrink-0"
          onClick={() => setPendingConfirm({ kind: 'logout-all' })}
        >
          모두 로그아웃
        </AdminButton>
      </AdminCard>

      {pendingConfirm && (
        <ConfirmDialog
          {...CONFIRM_TEXTS[pendingConfirm.kind]}
          onConfirm={confirmPending}
          onCancel={() => setPendingConfirm(null)}
        />
      )}
    </div>
  );
}
