// 세션 테스트(M3-03) 공용 도구: 테스트 로그인, refresh·logout 호출, 인증 쿠키 삭제 확인.
// 로그인은 TestAuthModule(POST /api/test-auth/session, M3-02)로 만든다. GitHub 흐름을 거치지 않는다.
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import {
  ACCESS_COOKIE,
  cookieHeader,
  CSRF_HEADER,
  CSRF_VALUE,
  decodeJwt,
  findCookie,
  isClearingCookie,
  REFRESH_COOKIE,
  requireCookie,
} from './auth-http';

export const TEST_AUTH_SESSION_PATH = '/api/test-auth/session';
export const REFRESH_PATH = '/api/auth/refresh';
export const LOGOUT_PATH = '/api/auth/logout';
export const ME_PATH = '/api/auth/me';
export const SECURITY_PATH = '/api/admin/security';
export const SESSIONS_PATH = '/api/admin/security/sessions';

const NO_CONTENT = 204;
const ACCESS_COOKIE_PATH = '/';
const REFRESH_COOKIE_PATH = '/api/auth';

export interface IssuedSession {
  access: string;
  refresh: string;
}

/** 응답의 jb_at·jb_rt 를 꺼낸다(둘 다 있어야 한다). */
export function sessionFrom(response: { headers: Record<string, unknown> }): IssuedSession {
  return {
    access: requireCookie(response, ACCESS_COOKIE).value,
    refresh: requireCookie(response, REFRESH_COOKIE).value,
  };
}

/** TestAuthModule 로 새 세션(RefreshToken 행 1개)을 만든다. githubId 를 빼면 허용 목록의 관리자다. */
export async function createTestSession(
  app: INestApplication,
  githubId?: string,
): Promise<IssuedSession> {
  const response = await request(app.getHttpServer())
    .post(TEST_AUTH_SESSION_PATH)
    .set(CSRF_HEADER, CSRF_VALUE)
    .send(githubId === undefined ? {} : { githubId });
  if (response.status !== NO_CONTENT) {
    throw new Error(`테스트 로그인 실패: ${response.status}`);
  }
  return sessionFrom(response);
}

/** jb_at 의 sid 클레임(M3-03 규약 1). */
export function sidOf(access: string): unknown {
  return decodeJwt(access).payload.sid;
}

/** POST /api/auth/refresh. refresh 를 빼면 jb_rt 쿠키 없이 보낸다. CSRF 헤더는 붙인다. */
export function refreshCall(app: INestApplication, refresh?: string): request.Test {
  const call = request(app.getHttpServer()).post(REFRESH_PATH).set(CSRF_HEADER, CSRF_VALUE);
  return refresh === undefined
    ? call
    : call.set('Cookie', cookieHeader({ [REFRESH_COOKIE]: refresh }));
}

/** POST /api/auth/logout(?all=true). refresh 를 빼면 jb_rt 쿠키 없이 보낸다. */
export function logoutCall(
  app: INestApplication,
  refresh?: string,
  options: { all?: boolean } = {},
): request.Test {
  const url = options.all ? `${LOGOUT_PATH}?all=true` : LOGOUT_PATH;
  const call = request(app.getHttpServer()).post(url).set(CSRF_HEADER, CSRF_VALUE);
  return refresh === undefined
    ? call
    : call.set('Cookie', cookieHeader({ [REFRESH_COOKIE]: refresh }));
}

/** jb_at 쿠키를 붙인 관리자 JWT 요청. */
export function withAccess(call: request.Test, access: string): request.Test {
  return call.set('Cookie', cookieHeader({ [ACCESS_COOKIE]: access }));
}

/**
 * jb_at·jb_rt 를 모두 지우는 Set-Cookie 가 있는지(M3-03 규약 3·4).
 * 브라우저는 발급 때와 같은 Path 여야 지우므로 Path 도 확인한다.
 */
export function expectAuthCookiesCleared(response: { headers: Record<string, unknown> }): void {
  const access = findCookie(response, ACCESS_COOKIE);
  const refresh = findCookie(response, REFRESH_COOKIE);
  expect({ access: access !== undefined, refresh: refresh !== undefined }).toEqual({
    access: true,
    refresh: true,
  });
  if (!access || !refresh) return;
  expect(isClearingCookie(access)).toBe(true);
  expect(access.attributes.get('path')).toBe(ACCESS_COOKIE_PATH);
  expect(isClearingCookie(refresh)).toBe(true);
  expect(refresh.attributes.get('path')).toBe(REFRESH_COOKIE_PATH);
}

/** jb_at·jb_rt Set-Cookie 가 전혀 없는지(409: 새 토큰 발급도, 삭제도 하지 않는다). */
export function expectNoAuthCookies(response: { headers: Record<string, unknown> }): void {
  expect(findCookie(response, ACCESS_COOKIE)).toBeUndefined();
  expect(findCookie(response, REFRESH_COOKIE)).toBeUndefined();
}
