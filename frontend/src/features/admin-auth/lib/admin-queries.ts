import { adminApi } from '@/lib/api/client';
import type { components } from '@/generated/api-types';

export type Me = components['schemas']['MeDto'];
export type SecurityOverview = components['schemas']['SecurityOverviewDto'];

const HTTP_UNAUTHORIZED = 401;

/** 관리자 API 실패. 401이면 adminApi가 이미 로그인 페이지로 보내는 중이다. */
export class AdminRequestError extends Error {
  constructor(readonly status: number) {
    super(`관리자 API 요청 실패: ${status}`);
    this.name = 'AdminRequestError';
  }

  /** 세션을 되살리지 못해 로그인 페이지로 이동 중인가. 이때는 화면에 오류를 보이지 않는다. */
  get isSignedOut(): boolean {
    return this.status === HTTP_UNAUTHORIZED;
  }
}

export const adminQueryKeys = {
  me: ['admin', 'me'] as const,
  securityOverview: ['admin', 'security'] as const,
};

export async function fetchMe(): Promise<Me> {
  const { data: me, response } = await adminApi.GET('/api/auth/me');
  if (!me) throw new AdminRequestError(response.status);
  return me;
}

export async function fetchSecurityOverview(): Promise<SecurityOverview> {
  const { data: overview, response } = await adminApi.GET('/api/admin/security');
  if (!overview) throw new AdminRequestError(response.status);
  return overview;
}
