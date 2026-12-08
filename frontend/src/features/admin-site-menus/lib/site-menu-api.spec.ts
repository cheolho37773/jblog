import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  errorResponse,
  hasCsrfHeader,
  installFakeBroadcastChannel,
  installHttpMock,
  jsonResponse,
  mockLocation,
  type LocationMock,
} from '../../../../test/admin/browser-mocks';

/**
 * M3-20 ① 선작성: 관리자 메뉴 설정 API (지시서 "테스트 대상 인터페이스" site-menu-api.ts).
 * - GET /api/admin/site-menus, PATCH /api/admin/site-menus/{key} {isActive} + CSRF 헤더 + 쿠키(credentials include).
 * - 실패는 SiteMenuApiError(status·code·isSignedOut).
 */

const http = installHttpMock();

const LIST_PATH = '/api/admin/site-menus';
const REFRESH_PATH = '/api/auth/refresh';

const menuState = (key: string, isActive = true) => ({ key, isActive });

interface SiteMenuApiModule {
  SITE_MENU_QUERY_KEY: readonly string[];
  fetchAdminSiteMenus(): Promise<unknown[]>;
  updateSiteMenu(key: string, isActive: boolean): Promise<unknown>;
  SiteMenuApiError: new (
    status: number,
    code?: string,
  ) => Error & { status: number; code?: string; isSignedOut: boolean };
}

async function loadApi(): Promise<SiteMenuApiModule> {
  const path = './site-menu-api';
  return (await import(/* @vite-ignore */ path)) as SiteMenuApiModule;
}

let location: LocationMock;

beforeEach(() => {
  vi.resetModules();
  http.reset();
  installFakeBroadcastChannel();
  Reflect.deleteProperty(navigator, 'locks');
  location = mockLocation('/admin/settings/menus');
});

afterEach(() => location.restore());

describe('SITE_MENU_QUERY_KEY (규약 8)', () => {
  it('["admin","site-menus"]다', async () => {
    const api = await loadApi();

    expect(api.SITE_MENU_QUERY_KEY).toEqual(['admin', 'site-menus']);
  });
});

describe('fetchAdminSiteMenus: GET /api/admin/site-menus', () => {
  it('목록을 서버 순서 그대로 돌려주고 쿠키를 싣는다', async () => {
    const body = [menuState('HOME'), menuState('BLOG'), menuState('PROJECTS', false)];
    http.respondWith(() => jsonResponse(200, body));
    const { fetchAdminSiteMenus } = await loadApi();

    await expect(fetchAdminSiteMenus()).resolves.toEqual(body);

    const [call] = http.calls;
    expect(call!.method).toBe('GET');
    expect(call!.path).toBe(LIST_PATH);
    expect(call!.credentials).toBe('include');
  });

  it('실패는 SiteMenuApiError(status·code)로 던진다', async () => {
    http.respondWith(() => errorResponse(500, 'INTERNAL_ERROR'));
    const { fetchAdminSiteMenus, SiteMenuApiError } = await loadApi();

    const failure = await fetchAdminSiteMenus().catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(SiteMenuApiError);
    expect(failure).toMatchObject({ status: 500, code: 'INTERNAL_ERROR', isSignedOut: false });
  });

  it('401 → refresh 실패면 로그인으로 이동하고 isSignedOut인 SiteMenuApiError를 던진다', async () => {
    http.respondWith(() => errorResponse(401, 'UNAUTHORIZED'));
    const { fetchAdminSiteMenus, SiteMenuApiError } = await loadApi();

    const failure = await fetchAdminSiteMenus().catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(SiteMenuApiError);
    expect(failure).toMatchObject({ status: 401, isSignedOut: true });
    expect(http.callsTo(REFRESH_PATH, 'POST')).toHaveLength(1);
    expect(location.visits.some((visit) => visit.startsWith('/admin/login'))).toBe(true);
  });
});

describe('updateSiteMenu: PATCH /api/admin/site-menus/{key}', () => {
  it.each([
    ['HOME', false],
    ['BLOG', false],
    ['PROJECTS', true],
    ['ABOUT', false],
    ['CONTACT', true],
    ['HOME', true],
  ])(
    '%s를 isActive=%s로 바꾸는 PATCH를 키 경로·{isActive} 본문·CSRF 헤더로 보낸다',
    async (key, isActive) => {
      http.respondWith(() => jsonResponse(200, menuState(key, isActive)));
      const { updateSiteMenu } = await loadApi();

      const updated = await updateSiteMenu(key, isActive);

      expect(updated).toEqual(menuState(key, isActive));
      const [call] = http.calls;
      expect(call!.method).toBe('PATCH');
      expect(call!.path).toBe(`${LIST_PATH}/${key}`);
      expect(JSON.parse(call!.body ?? '{}')).toEqual({ isActive });
      expect(hasCsrfHeader(call!)).toBe(true);
      expect(call!.credentials).toBe('include');
    },
  );

  it.each([
    [404, 'SITE_MENU_NOT_FOUND'],
    [400, 'VALIDATION_FAILED'],
    [500, 'INTERNAL_ERROR'],
  ])('%s 실패는 SiteMenuApiError(status·code)로 던진다', async (status, code) => {
    http.respondWith(() => errorResponse(status, code));
    const { updateSiteMenu, SiteMenuApiError } = await loadApi();

    const failure = await updateSiteMenu('BLOG', false).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(SiteMenuApiError);
    expect(failure).toMatchObject({ status, code, isSignedOut: false });
  });

  it('401 → refresh 실패면 로그인으로 이동하고 isSignedOut인 SiteMenuApiError를 던진다', async () => {
    http.respondWith(() => errorResponse(401, 'UNAUTHORIZED'));
    const { updateSiteMenu, SiteMenuApiError } = await loadApi();

    const failure = await updateSiteMenu('BLOG', false).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(SiteMenuApiError);
    expect(failure).toMatchObject({ status: 401, isSignedOut: true });
    expect(http.callsTo(REFRESH_PATH, 'POST')).toHaveLength(1);
    expect(location.visits.some((visit) => visit.startsWith('/admin/login'))).toBe(true);
  });
});

describe('SiteMenuApiError.isSignedOut', () => {
  it('401일 때만 true다', async () => {
    const { SiteMenuApiError } = await loadApi();

    expect(new SiteMenuApiError(401).isSignedOut).toBe(true);
    expect(new SiteMenuApiError(403).isSignedOut).toBe(false);
    expect(new SiteMenuApiError(500).isSignedOut).toBe(false);
  });
});
