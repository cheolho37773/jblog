'use client';

import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { AdminShell } from '@/components/admin/AdminShell';
import {
  AdminRequestError,
  adminQueryKeys,
  fetchMe,
} from '@/features/admin-auth/lib/admin-queries';

const ME_FAILED_MESSAGE = '관리자 정보를 불러오지 못했습니다. 새로고침해 주세요.';

/**
 * 보호 레이아웃 (지시서 M3-10 규약 8, 프론트 §7.1). proxy가 서명·만료를 본 뒤에도
 * GET /api/auth/me로 세션이 살아 있는지(tokenVersion 폐기 포함) 확인한 다음에만 화면을 그린다.
 * 401은 adminApi가 refresh → 재시도하고, 그래도 안 되면 로그인 페이지로 보낸다(그동안 아무것도 그리지 않는다).
 */
export default function ProtectedAdminLayout({ children }: { children: ReactNode }) {
  const me = useQuery({ queryKey: adminQueryKeys.me, queryFn: fetchMe });

  if (me.data) {
    return (
      <AdminShell githubLogin={me.data.githubLogin} avatarUrl={me.data.avatarUrl}>
        {children}
      </AdminShell>
    );
  }

  if (me.isError) {
    const signedOut = me.error instanceof AdminRequestError && me.error.isSignedOut;
    if (signedOut) return null;
    return (
      <p role="alert" className="text-b4 text-danger p-8">
        {ME_FAILED_MESSAGE}
      </p>
    );
  }

  return (
    <p aria-live="polite" className="text-b4 text-muted p-8">
      관리자 정보를 확인하고 있습니다…
    </p>
  );
}
