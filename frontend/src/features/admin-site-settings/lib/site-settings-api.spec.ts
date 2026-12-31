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
 * M4-T3 ① 선작성: 관리자 사이트 설정 API (지시서 "테스트 대상 인터페이스" site-settings-api.ts).
 * - GET /api/admin/site-settings, PATCH /api/admin/site-settings {publicTheme} + CSRF 헤더 + 쿠키(credentials include).
 * - 실패는 SiteSettingsApiError(status·code·isSignedOut).
 */

const http = installHttpMock();

const SETTINGS_PATH = '/api/admin/site-settings';
const REFRESH_PATH = '/api/auth/refresh';

interface SiteSettingsApiModule {
  SITE_SETTINGS_QUERY_KEY: readonly string[];
  fetchAdminSiteSettings(): Promise<unknown>;
  updatePublicTheme(publicTheme: string): Promise<unknown>;
  updateHomeSection(key: string, isShown: boolean): Promise<unknown>;
  SiteSettingsApiError: new (
    status: number,
    code?: string,
  ) => Error & { status: number; code?: string; isSignedOut: boolean };
}

async function loadApi(): Promise<SiteSettingsApiModule> {
  const path = './site-settings-api';
  return (await import(/* @vite-ignore */ path)) as SiteSettingsApiModule;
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

describe('SITE_SETTINGS_QUERY_KEY (규약 11)', () => {
  it('["admin","site-settings"]다', async () => {
    const api = await loadApi();

    expect(api.SITE_SETTINGS_QUERY_KEY).toEqual(['admin', 'site-settings']);
  });
});

describe('fetchAdminSiteSettings: GET /api/admin/site-settings', () => {
  it('설정을 그대로 돌려주고 쿠키를 싣는다', async () => {
    http.respondWith(() => jsonResponse(200, { publicTheme: 'DARK' }));
    const { fetchAdminSiteSettings } = await loadApi();

    await expect(fetchAdminSiteSettings()).resolves.toEqual({ publicTheme: 'DARK' });

    const [call] = http.calls;
    expect(call!.method).toBe('GET');
    expect(call!.path).toBe(SETTINGS_PATH);
    expect(call!.credentials).toBe('include');
  });

  it('실패는 SiteSettingsApiError(status·code)로 던진다', async () => {
    http.respondWith(() => errorResponse(500, 'INTERNAL_ERROR'));
    const { fetchAdminSiteSettings, SiteSettingsApiError } = await loadApi();

    const failure = await fetchAdminSiteSettings().catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(SiteSettingsApiError);
    expect(failure).toMatchObject({ status: 500, code: 'INTERNAL_ERROR', isSignedOut: false });
  });

  it('401 → refresh 실패면 로그인으로 이동하고 isSignedOut인 SiteSettingsApiError를 던진다', async () => {
    http.respondWith(() => errorResponse(401, 'UNAUTHORIZED'));
    const { fetchAdminSiteSettings, SiteSettingsApiError } = await loadApi();

    const failure = await fetchAdminSiteSettings().catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(SiteSettingsApiError);
    expect(failure).toMatchObject({ status: 401, isSignedOut: true });
    expect(http.callsTo(REFRESH_PATH, 'POST')).toHaveLength(1);
    expect(location.visits.some((visit) => visit.startsWith('/admin/login'))).toBe(true);
  });
});

describe('updatePublicTheme: PATCH /api/admin/site-settings', () => {
  it.each(['LIGHT', 'DARK', 'SYSTEM'])(
    '%s로 바꾸는 PATCH를 {publicTheme} 본문·CSRF 헤더·쿠키로 보낸다',
    async (publicTheme) => {
      http.respondWith(() => jsonResponse(200, { publicTheme }));
      const { updatePublicTheme } = await loadApi();

      const updated = await updatePublicTheme(publicTheme);

      expect(updated).toEqual({ publicTheme });
      const [call] = http.calls;
      expect(call!.method).toBe('PATCH');
      expect(call!.path).toBe(SETTINGS_PATH);
      expect(JSON.parse(call!.body ?? '{}')).toEqual({ publicTheme });
      expect(hasCsrfHeader(call!)).toBe(true);
      expect(call!.credentials).toBe('include');
    },
  );

  it.each([
    [400, 'VALIDATION_FAILED'],
    [403, 'FORBIDDEN'],
    [500, 'INTERNAL_ERROR'],
  ])('%s 실패는 SiteSettingsApiError(status·code)로 던진다', async (status, code) => {
    http.respondWith(() => errorResponse(status, code));
    const { updatePublicTheme, SiteSettingsApiError } = await loadApi();

    const failure = await updatePublicTheme('DARK').catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(SiteSettingsApiError);
    expect(failure).toMatchObject({ status, code, isSignedOut: false });
  });

  it('401 → refresh 실패면 로그인으로 이동하고 isSignedOut인 SiteSettingsApiError를 던진다', async () => {
    http.respondWith(() => errorResponse(401, 'UNAUTHORIZED'));
    const { updatePublicTheme, SiteSettingsApiError } = await loadApi();

    const failure = await updatePublicTheme('DARK').catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(SiteSettingsApiError);
    expect(failure).toMatchObject({ status: 401, isSignedOut: true });
    expect(http.callsTo(REFRESH_PATH, 'POST')).toHaveLength(1);
    expect(location.visits.some((visit) => visit.startsWith('/admin/login'))).toBe(true);
  });
});

const HOME_KEYS = ['showHomeProfile', 'showHomeTechStacks', 'showHomeProjects'] as const;

const FULL_SETTINGS = {
  publicTheme: 'SYSTEM',
  showHomeProfile: false,
  showHomeTechStacks: false,
  showHomeProjects: false,
};

describe('updateHomeSection: PATCH /api/admin/site-settings (M4-05b 규약 4)', () => {
  it.each(HOME_KEYS.flatMap((key) => [true, false].map((isShown) => [key, isShown] as const)))(
    '%s=%s이면 그 필드 하나만 본문에 담아 CSRF 헤더·쿠키로 보내고 응답(전체 설정)을 그대로 돌려준다',
    async (key, isShown) => {
      const reply = { ...FULL_SETTINGS, [key]: isShown };
      http.respondWith(() => jsonResponse(200, reply));
      const { updateHomeSection } = await loadApi();

      const updated = await updateHomeSection(key, isShown);

      expect(updated).toEqual(reply);
      expect(http.calls).toHaveLength(1);
      const [call] = http.calls;
      expect(call!.method).toBe('PATCH');
      expect(call!.path).toBe(SETTINGS_PATH);
      expect(JSON.parse(call!.body ?? '{}')).toEqual({ [key]: isShown });
      expect(hasCsrfHeader(call!)).toBe(true);
      expect(call!.credentials).toBe('include');
    },
  );

  it.each([
    [400, 'VALIDATION_FAILED'],
    [403, 'FORBIDDEN'],
    [500, 'INTERNAL_ERROR'],
  ])('%s 실패는 SiteSettingsApiError(status·code)로 던진다', async (status, code) => {
    http.respondWith(() => errorResponse(status, code));
    const { updateHomeSection, SiteSettingsApiError } = await loadApi();

    const failure = await updateHomeSection('showHomeProfile', true).catch(
      (error: unknown) => error,
    );

    expect(failure).toBeInstanceOf(SiteSettingsApiError);
    expect(failure).toMatchObject({ status, code, isSignedOut: false });
  });

  it('401 → refresh 실패면 로그인으로 이동하고 isSignedOut인 SiteSettingsApiError를 던진다', async () => {
    http.respondWith(() => errorResponse(401, 'UNAUTHORIZED'));
    const { updateHomeSection, SiteSettingsApiError } = await loadApi();

    const failure = await updateHomeSection('showHomeProjects', true).catch(
      (error: unknown) => error,
    );

    expect(failure).toBeInstanceOf(SiteSettingsApiError);
    expect(failure).toMatchObject({ status: 401, isSignedOut: true });
    expect(location.visits.some((visit) => visit.startsWith('/admin/login'))).toBe(true);
  });
});

describe('SiteSettingsApiError.isSignedOut', () => {
  it('401일 때만 true다', async () => {
    const { SiteSettingsApiError } = await loadApi();

    expect(new SiteSettingsApiError(401).isSignedOut).toBe(true);
    expect(new SiteSettingsApiError(403).isSignedOut).toBe(false);
    expect(new SiteSettingsApiError(500).isSignedOut).toBe(false);
  });
});
