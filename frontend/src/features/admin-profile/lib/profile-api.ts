import type { components } from '@/generated/api-types';
import { adminApi } from '@/lib/api/client';
import { CSRF_HEADERS } from '@/lib/auth/refresh-session';

// 관리자 프로필 API 호출 모음 (지시서 M4-08b "계약 기준"). 모두 adminApi(쿠키·CSRF 헤더·401 refresh 1회 재시도)를 쓴다.
// 실패는 AdminProfileApiError(상태·코드)로 던진다.

type Schemas = components['schemas'];
export type AdminProfile = Schemas['AdminProfileDto'];
/** PUT 본문. 전체 교체라 모든 필드가 필수이고, 비운 아바타·이력서는 null이다. */
export type ProfileInput = Schemas['UpdateProfileDto'];

export const ADMIN_PROFILE_QUERY_KEY = ['admin', 'profile'] as const;

const HTTP_UNAUTHORIZED = 401;
const HTTP_NOT_FOUND = 404;
// 프로필을 한 번도 저장하지 않은 상태. 다른 404(경로 오류·프록시)와 구분해 오류로 다루지 않는다.
const PROFILE_NOT_FOUND_CODE = 'PROFILE_NOT_FOUND';

/** 관리자 프로필 API 실패. 401이면 adminApi가 이미 로그인 페이지로 보내는 중이다. */
export class AdminProfileApiError extends Error {
  constructor(
    readonly status: number,
    readonly code?: string,
  ) {
    super(`관리자 프로필 API 요청 실패: ${status}${code ? ` ${code}` : ''}`);
    this.name = 'AdminProfileApiError';
  }

  get isSignedOut(): boolean {
    return this.status === HTTP_UNAUTHORIZED;
  }
}

type ApiResult<T> = { data?: T; error?: unknown; response: Response };

function codeOf(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const { code } = error as { code?: unknown };
  return typeof code === 'string' ? code : undefined;
}

function failureOf({ error, response }: ApiResult<unknown>): AdminProfileApiError {
  return new AdminProfileApiError(response.status, codeOf(error));
}

function dataOrThrow<T>(result: ApiResult<T>): T {
  if (!result.response.ok || result.data === undefined) throw failureOf(result);
  return result.data;
}

/** 저장된 프로필. 아직 입력 전이면(404 PROFILE_NOT_FOUND) null이다. */
export async function fetchAdminProfile(): Promise<AdminProfile | null> {
  const result = await adminApi.GET('/api/admin/profile');
  const notEntered =
    result.response.status === HTTP_NOT_FOUND && codeOf(result.error) === PROFILE_NOT_FOUND_CODE;
  if (notEntered) return null;
  return dataOrThrow(result);
}

/** 프로필을 통째로 바꾼다(PUT). */
export async function saveAdminProfile(input: ProfileInput): Promise<AdminProfile> {
  return dataOrThrow(
    await adminApi.PUT('/api/admin/profile', { params: { header: CSRF_HEADERS }, body: input }),
  );
}
