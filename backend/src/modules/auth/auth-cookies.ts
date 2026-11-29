import type { CookieOptions, Response } from 'express';
import { ACCESS_COOKIE_NAME } from '../../common/http/admin-api.decorators';
import { GLOBAL_PREFIX } from '../../common/http/global-prefix';

// 쿠키 이름·수명·속성 (백엔드 §5.6, M3-02 규약 5·7). 발급(로그인·테스트 세션)과 이후 회전(M3-03)이 같은 값을 쓴다.
export const REFRESH_COOKIE_NAME = 'jb_rt';
export const OAUTH_STATE_COOKIE_NAME = 'jb_oauth_state';

const MS_PER_MINUTE = 60 * 1000;
const MS_PER_DAY = 24 * 60 * MS_PER_MINUTE;
export const ACCESS_LIFETIME_MS = 15 * MS_PER_MINUTE;
export const REFRESH_LIFETIME_MS = 7 * MS_PER_DAY;
const OAUTH_STATE_LIFETIME_MS = 5 * MS_PER_MINUTE;

// refresh·state 쿠키는 인증 API에만 보낸다. 다른 요청에 실려 다니지 않게 경로를 좁힌다.
const AUTH_COOKIE_PATH = `/${GLOBAL_PREFIX}/auth`;

// 모든 인증 쿠키는 스크립트가 읽지 못하고(httpOnly) HTTPS로만 오간다(Secure).
const BASE_COOKIE_OPTIONS: CookieOptions = { httpOnly: true, secure: true };

// access는 페이지 이동에도 실려야 하므로 Lax, refresh는 다른 사이트에서 시작한 요청에 절대 실리지 않게 Strict다.
const ACCESS_COOKIE_OPTIONS: CookieOptions = {
  ...BASE_COOKIE_OPTIONS,
  sameSite: 'lax',
  path: '/',
  maxAge: ACCESS_LIFETIME_MS,
};
const REFRESH_COOKIE_OPTIONS: CookieOptions = {
  ...BASE_COOKIE_OPTIONS,
  sameSite: 'strict',
  path: AUTH_COOKIE_PATH,
  maxAge: REFRESH_LIFETIME_MS,
};
// GitHub에서 돌아오는 콜백은 다른 사이트에서 시작한 최상위 이동이라 Strict면 쿠키가 실리지 않는다. 그래서 Lax다.
const OAUTH_STATE_COOKIE_OPTIONS: CookieOptions = {
  ...BASE_COOKIE_OPTIONS,
  sameSite: 'lax',
  path: AUTH_COOKIE_PATH,
};

export interface SessionTokens {
  access: string;
  refresh: string;
}

export function setSessionCookies(response: Response, tokens: SessionTokens): void {
  response.cookie(ACCESS_COOKIE_NAME, tokens.access, ACCESS_COOKIE_OPTIONS);
  response.cookie(REFRESH_COOKIE_NAME, tokens.refresh, REFRESH_COOKIE_OPTIONS);
}

export function setOAuthStateCookie(response: Response, state: string): void {
  response.cookie(OAUTH_STATE_COOKIE_NAME, state, {
    ...OAUTH_STATE_COOKIE_OPTIONS,
    maxAge: OAUTH_STATE_LIFETIME_MS,
  });
}

// state는 한 번만 쓴다. 콜백 결과와 관계없이 지워 재사용을 막는다.
export function clearOAuthStateCookie(response: Response): void {
  response.clearCookie(OAUTH_STATE_COOKIE_NAME, OAUTH_STATE_COOKIE_OPTIONS);
}
