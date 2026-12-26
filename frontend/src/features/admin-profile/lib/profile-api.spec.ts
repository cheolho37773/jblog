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
 * M4-08b ① 선작성: 관리자 프로필 API (지시서 "계약 기준"·"테스트 대상 인터페이스" profile-api.ts).
 * - GET /api/admin/profile: 200 → 프로필, 404 PROFILE_NOT_FOUND만 null(아직 입력 전), 다른 404·그 밖 실패는 AdminProfileApiError.
 * - PUT /api/admin/profile: 전체 교체, CSRF 헤더·쿠키. 실패는 AdminProfileApiError(status·code·isSignedOut).
 */

const http = installHttpMock();

const PROFILE_PATH = '/api/admin/profile';

const profile = {
  name: 'Example Kim',
  title: 'Backend Developer',
  headline: '**Example** headline',
  intro: '소개문',
  bio: 'Bio',
  email: 'dev@example.com',
  avatarUrl: null,
  resumeUrl: 'https://example.com/resume.pdf',
  socialLinks: [{ type: 'github', url: 'https://github.com/example' }],
  updatedAt: '2026-12-26T00:00:00.000Z',
};
const input = {
  name: profile.name,
  title: profile.title,
  headline: profile.headline,
  intro: profile.intro,
  bio: profile.bio,
  email: profile.email,
  avatarUrl: profile.avatarUrl,
  resumeUrl: profile.resumeUrl,
  socialLinks: profile.socialLinks,
};

interface ProfileApiModule {
  ADMIN_PROFILE_QUERY_KEY: readonly string[];
  AdminProfileApiError: new (
    status: number,
    code?: string,
  ) => Error & { status: number; code?: string; isSignedOut: boolean };
  fetchAdminProfile(): Promise<unknown>;
  saveAdminProfile(input: unknown): Promise<unknown>;
}

async function loadApi(): Promise<ProfileApiModule> {
  const path = './profile-api';
  return (await import(/* @vite-ignore */ path)) as ProfileApiModule;
}

let location: LocationMock;

beforeEach(() => {
  vi.resetModules();
  http.reset();
  installFakeBroadcastChannel();
  Reflect.deleteProperty(navigator, 'locks');
  location = mockLocation('/admin/profile');
});

afterEach(() => location.restore());

describe('ADMIN_PROFILE_QUERY_KEY (규약 2)', () => {
  it('["admin","profile"]이다', async () => {
    const api = await loadApi();

    expect(api.ADMIN_PROFILE_QUERY_KEY).toEqual(['admin', 'profile']);
  });
});

describe('fetchAdminProfile: GET /api/admin/profile', () => {
  it('200이면 프로필을 그대로 돌려주고 쿠키를 싣는다', async () => {
    http.respondWith(() => jsonResponse(200, profile));
    const { fetchAdminProfile } = await loadApi();

    await expect(fetchAdminProfile()).resolves.toEqual(profile);

    const [call] = http.calls;
    expect(http.calls).toHaveLength(1);
    expect(call!.method).toBe('GET');
    expect(call!.path).toBe(PROFILE_PATH);
    expect(call!.credentials).toBe('include');
  });

  it('404 PROFILE_NOT_FOUND는 오류가 아니라 null이다(아직 입력 전)', async () => {
    http.respondWith(() => errorResponse(404, 'PROFILE_NOT_FOUND'));
    const { fetchAdminProfile } = await loadApi();

    await expect(fetchAdminProfile()).resolves.toBeNull();
  });

  it('다른 코드의 404는 오류다', async () => {
    http.respondWith(() => errorResponse(404, 'NOT_FOUND'));
    const { fetchAdminProfile, AdminProfileApiError } = await loadApi();

    const failure = await fetchAdminProfile().catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AdminProfileApiError);
    expect(failure).toMatchObject({ status: 404, code: 'NOT_FOUND' });
  });

  it('본문이 없는 404(프록시 등)도 오류다', async () => {
    http.respondWith(() => new Response('Not Found', { status: 404 }));
    const { fetchAdminProfile } = await loadApi();

    const failure = await fetchAdminProfile().catch((error: unknown) => error);

    expect(failure).toMatchObject({ status: 404, code: undefined });
  });

  it('500은 AdminProfileApiError(status·code)다', async () => {
    http.respondWith(() => errorResponse(500, 'INTERNAL_ERROR'));
    const { fetchAdminProfile, AdminProfileApiError } = await loadApi();

    const failure = await fetchAdminProfile().catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AdminProfileApiError);
    expect(failure).toMatchObject({ status: 500, code: 'INTERNAL_ERROR', isSignedOut: false });
  });

  it('401이면 isSignedOut이 true다', async () => {
    http.respondWith(() => errorResponse(401, 'UNAUTHORIZED'));
    const { fetchAdminProfile } = await loadApi();

    const failure = await fetchAdminProfile().catch((error: unknown) => error);

    expect(failure).toMatchObject({ status: 401, isSignedOut: true });
  });
});

describe('saveAdminProfile: PUT /api/admin/profile', () => {
  it('받은 입력 전체를 본문으로 PUT하고 CSRF 헤더·쿠키를 싣고 응답 프로필을 돌려준다', async () => {
    http.respondWith(() => jsonResponse(200, profile));
    const { saveAdminProfile } = await loadApi();

    await expect(saveAdminProfile(input)).resolves.toEqual(profile);

    const [call] = http.calls;
    expect(http.calls).toHaveLength(1);
    expect(call!.method).toBe('PUT');
    expect(call!.path).toBe(PROFILE_PATH);
    expect(hasCsrfHeader(call!)).toBe(true);
    expect(call!.credentials).toBe('include');
    expect(JSON.parse(call!.body!)).toEqual(input);
  });

  it('비운 아바타·이력서(null)와 빈 소셜 링크 목록도 그대로 보낸다', async () => {
    http.respondWith(() => jsonResponse(200, profile));
    const { saveAdminProfile } = await loadApi();

    await saveAdminProfile({ ...input, avatarUrl: null, resumeUrl: null, socialLinks: [] });

    expect(JSON.parse(http.calls[0]!.body!)).toMatchObject({
      avatarUrl: null,
      resumeUrl: null,
      socialLinks: [],
    });
  });

  it('400 VALIDATION_FAILED는 상태·코드를 담은 오류다', async () => {
    http.respondWith(() => errorResponse(400, 'VALIDATION_FAILED'));
    const { saveAdminProfile, AdminProfileApiError } = await loadApi();

    const failure = await saveAdminProfile(input).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AdminProfileApiError);
    expect(failure).toMatchObject({ status: 400, code: 'VALIDATION_FAILED', isSignedOut: false });
  });

  it('403 CSRF_REQUIRED·500도 오류로 던진다', async () => {
    const { saveAdminProfile } = await loadApi();

    http.respondWith(() => errorResponse(403, 'CSRF_REQUIRED'));
    expect(await saveAdminProfile(input).catch((error: unknown) => error)).toMatchObject({
      status: 403,
      code: 'CSRF_REQUIRED',
    });
    http.respondWith(() => errorResponse(500, 'INTERNAL_ERROR'));
    expect(await saveAdminProfile(input).catch((error: unknown) => error)).toMatchObject({
      status: 500,
    });
  });

  it('401 → refresh 실패면 로그인으로 이동하고 isSignedOut인 오류를 던진다', async () => {
    http.respondWith(() => errorResponse(401, 'UNAUTHORIZED'));
    const { saveAdminProfile } = await loadApi();

    const failure = await saveAdminProfile(input).catch((error: unknown) => error);

    expect(failure).toMatchObject({ status: 401, isSignedOut: true });
    expect(location.visits.some((visit) => visit.startsWith('/admin/login'))).toBe(true);
  });
});
