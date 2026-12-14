import type { SiteMenuKey } from '@/components/layout/menus';
import type { components } from '@/generated/api-types';
import { adminApi } from '@/lib/api/client';
import { CSRF_HEADERS } from '@/lib/auth/refresh-session';

// 관리자 메뉴 설정 API 호출 모음 (지시서 M3-20). adminApi(쿠키·CSRF 헤더·401 refresh 1회 재시도)를 쓴다.

export type SiteMenu = components['schemas']['SiteMenuDto'];

export const SITE_MENU_QUERY_KEY = ['admin', 'site-menus'] as const;

const HTTP_UNAUTHORIZED = 401;

/** 관리자 메뉴 설정 API 실패. 401이면 adminApi가 이미 로그인 페이지로 보내는 중이다. */
export class SiteMenuApiError extends Error {
  constructor(
    readonly status: number,
    readonly code?: string,
  ) {
    super(`관리자 메뉴 설정 API 요청 실패: ${status}${code ? ` ${code}` : ''}`);
    this.name = 'SiteMenuApiError';
  }

  get isSignedOut(): boolean {
    return this.status === HTTP_UNAUTHORIZED;
  }
}

type ApiResult<T> = { data?: T; error?: unknown; response: Response };

function failureOf(response: Response, error: unknown): SiteMenuApiError {
  const code =
    typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
  return new SiteMenuApiError(response.status, typeof code === 'string' ? code : undefined);
}

function dataOrThrow<T>({ data: payload, error, response }: ApiResult<T>): T {
  if (!response.ok || payload === undefined) throw failureOf(response, error);
  return payload;
}

export async function fetchAdminSiteMenus(): Promise<SiteMenu[]> {
  return dataOrThrow(await adminApi.GET('/api/admin/site-menus'));
}

export async function updateSiteMenu(key: SiteMenuKey, isActive: boolean): Promise<SiteMenu> {
  return dataOrThrow(
    await adminApi.PATCH('/api/admin/site-menus/{key}', {
      params: { path: { key }, header: CSRF_HEADERS },
      body: { isActive },
    }),
  );
}
