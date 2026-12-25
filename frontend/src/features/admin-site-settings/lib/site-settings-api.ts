import type { components } from '@/generated/api-types';
import { adminApi } from '@/lib/api/client';
import { CSRF_HEADERS } from '@/lib/auth/refresh-session';

// 관리자 사이트 설정 API 호출 모음 (지시서 M4-T3). adminApi(쿠키·CSRF 헤더·401 refresh 1회 재시도)를 쓴다.

export type SiteSettings = components['schemas']['SiteSettingsDto'];

export type PublicTheme = SiteSettings['publicTheme'];

export const SITE_SETTINGS_QUERY_KEY = ['admin', 'site-settings'] as const;

const HTTP_UNAUTHORIZED = 401;

/** 관리자 사이트 설정 API 실패. 401이면 adminApi가 이미 로그인 페이지로 보내는 중이다. */
export class SiteSettingsApiError extends Error {
  constructor(
    readonly status: number,
    readonly code?: string,
  ) {
    super(`관리자 사이트 설정 API 요청 실패: ${status}${code ? ` ${code}` : ''}`);
    this.name = 'SiteSettingsApiError';
  }

  get isSignedOut(): boolean {
    return this.status === HTTP_UNAUTHORIZED;
  }
}

type ApiResult<T> = { data?: T; error?: unknown; response: Response };

function failureOf(response: Response, error: unknown): SiteSettingsApiError {
  const code =
    typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
  return new SiteSettingsApiError(response.status, typeof code === 'string' ? code : undefined);
}

function dataOrThrow<T>({ data: payload, error, response }: ApiResult<T>): T {
  if (!response.ok || payload === undefined) throw failureOf(response, error);
  return payload;
}

export async function fetchAdminSiteSettings(): Promise<SiteSettings> {
  return dataOrThrow(await adminApi.GET('/api/admin/site-settings'));
}

export async function updatePublicTheme(publicTheme: PublicTheme): Promise<SiteSettings> {
  return dataOrThrow(
    await adminApi.PATCH('/api/admin/site-settings', {
      params: { header: CSRF_HEADERS },
      body: { publicTheme },
    }),
  );
}

export type HomeSectionKey = 'showHomeProfile' | 'showHomeTechStacks' | 'showHomeProjects';

/** 한 번에 스위치 하나만 보낸다. 다른 필드를 같이 보내면 겹친 저장이 서로의 값을 덮어쓴다. */
export async function updateHomeSection(
  key: HomeSectionKey,
  isShown: boolean,
): Promise<SiteSettings> {
  return dataOrThrow(
    await adminApi.PATCH('/api/admin/site-settings', {
      params: { header: CSRF_HEADERS },
      body: { [key]: isShown },
    }),
  );
}
