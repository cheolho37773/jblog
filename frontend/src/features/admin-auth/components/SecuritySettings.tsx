'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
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

function isSignedOutError(error: unknown): boolean {
  return error instanceof AdminRequestError && error.isSignedOut;
}

/** 보안 설정 화면 (지시서 M3-10 규약 11): 최근 로그인 기록, 활성 세션 폐기, 모든 기기 로그아웃. */
export function SecuritySettings() {
  const queryClient = useQueryClient();
  const overview = useQuery({
    queryKey: adminQueryKeys.securityOverview,
    queryFn: fetchSecurityOverview,
  });
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const refreshOverview = () =>
    queryClient.invalidateQueries({ queryKey: adminQueryKeys.securityOverview });

  const revoke = useMutation({
    mutationFn: revokeSession,
    onMutate: () => setActionError(null),
    // 실패(이미 폐기됨 404 등)여도 목록을 새로 불러와 화면을 서버 상태에 맞춘다.
    onError: (error) => {
      if (!isSignedOutError(error)) setActionError(MESSAGES.revokeFailed);
    },
    onSettled: refreshOverview,
  });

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
    <div className="flex flex-col gap-10">
      <div className="flex flex-col gap-2">
        <h1 className="text-h1 text-strong">보안 설정</h1>
        <p className="text-b4 text-muted">최근 로그인 기록과 로그인된 기기를 확인합니다.</p>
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
          <section aria-labelledby="login-audits-title" className="flex flex-col gap-4">
            <h2 id="login-audits-title" className="text-h3 text-strong">
              최근 로그인 기록
            </h2>
            <LoginAuditTable audits={overview.data.loginAudits} />
          </section>

          <section aria-labelledby="sessions-title" className="flex flex-col gap-4">
            <h2 id="sessions-title" className="text-h3 text-strong">
              활성 세션
            </h2>
            <SessionList
              sessions={overview.data.sessions}
              onRevoke={(sessionId) => setPendingConfirm({ kind: 'revoke', sessionId })}
            />
          </section>
        </>
      )}

      <section aria-labelledby="logout-all-title" className="flex flex-col items-start gap-4">
        <h2 id="logout-all-title" className="text-h3 text-strong">
          모든 기기
        </h2>
        <p className="text-b5 text-body">이 기기를 포함한 모든 세션을 끝냅니다.</p>
        <Button variant="outline" onClick={() => setPendingConfirm({ kind: 'logout-all' })}>
          모든 기기에서 로그아웃
        </Button>
      </section>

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
