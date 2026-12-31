import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  errorResponse,
  installFakeBroadcastChannel,
  installHttpMock,
  jsonResponse,
  mockLocation,
  type LocationMock,
} from '../../../test/admin/browser-mocks';

/**
 * M4-U8f ① 선작성: 사용처 조회 fetchMediaUsages (지시서 "테스트 대상 인터페이스", 백엔드 §5.5 "사용처 보기").
 * - GET /api/admin/media/{id}/usages → `{ items: [{ ownerType, ownerId, title, postId }] }`. 값은 `items` 배열 그대로(순서 유지).
 * - 실패(404 MEDIA_NOT_FOUND·500·401)는 MediaApiError(상태·코드). 401은 adminApi가 refresh를 시도하고 로그인으로 보낸다.
 */

const http = installHttpMock();

const REFRESH_PATH = '/api/auth/refresh';
const MEDIA_ID = '00000000-0000-4000-8000-0000000000bb';
const USAGES_PATH = `/api/admin/media/${MEDIA_ID}/usages`;

interface UsageItem {
  ownerType: string;
  ownerId: string;
  title: string | null;
  postId: number | null;
}

interface MediaApiModule {
  MediaApiError: new (
    status: number,
    code?: string,
  ) => Error & {
    status: number;
    code?: string;
    isSignedOut: boolean;
  };
  fetchMediaUsages(id: string): Promise<UsageItem[]>;
}

async function loadMediaApi(): Promise<MediaApiModule> {
  const path = './media-api';
  return (await import(/* @vite-ignore */ path)) as MediaApiModule;
}

let location: LocationMock;

beforeEach(() => {
  vi.resetModules();
  http.reset();
  installFakeBroadcastChannel();
  Reflect.deleteProperty(navigator, 'locks');
  location = mockLocation('/admin/media');
});

afterEach(() => {
  location.restore();
});

describe('fetchMediaUsages', () => {
  it('GET 사용처 주소를 쿠키와 함께 부르고 응답의 items를 순서 그대로 돌려준다', async () => {
    const items: UsageItem[] = [
      { ownerType: 'project', ownerId: '3', title: '포트폴리오', postId: null },
      { ownerType: 'post', ownerId: '9', title: '첫 글', postId: 12 },
      { ownerType: 'profile', ownerId: '1', title: null, postId: null },
    ];
    http.respondWith(() => jsonResponse(200, { items }));
    const { fetchMediaUsages } = await loadMediaApi();

    await expect(fetchMediaUsages(MEDIA_ID)).resolves.toEqual(items);

    expect(http.calls).toHaveLength(1);
    expect(http.calls[0]!.method).toBe('GET');
    expect(http.calls[0]!.path).toBe(USAGES_PATH);
    expect(http.calls[0]!.credentials).toBe('include');
  });

  it('사용처가 없으면 빈 배열이다', async () => {
    http.respondWith(() => jsonResponse(200, { items: [] }));
    const { fetchMediaUsages } = await loadMediaApi();

    await expect(fetchMediaUsages(MEDIA_ID)).resolves.toEqual([]);
  });

  it('404 MEDIA_NOT_FOUND는 상태·코드를 담은 MediaApiError로 던진다', async () => {
    http.respondWith(() => errorResponse(404, 'MEDIA_NOT_FOUND'));
    const { fetchMediaUsages, MediaApiError } = await loadMediaApi();

    const failure = await fetchMediaUsages(MEDIA_ID).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(MediaApiError);
    expect(failure).toMatchObject({ status: 404, code: 'MEDIA_NOT_FOUND' });
  });

  it('500도 MediaApiError로 던진다', async () => {
    http.respondWith(() => errorResponse(500, 'INTERNAL_ERROR'));
    const { fetchMediaUsages, MediaApiError } = await loadMediaApi();

    const failure = await fetchMediaUsages(MEDIA_ID).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(MediaApiError);
    expect(failure).toMatchObject({ status: 500 });
  });

  it('401 → refresh 실패면 로그인으로 이동하고 isSignedOut인 MediaApiError를 던진다', async () => {
    http.respondWith(() => errorResponse(401, 'UNAUTHORIZED'));
    const { fetchMediaUsages, MediaApiError } = await loadMediaApi();

    const failure = await fetchMediaUsages(MEDIA_ID).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(MediaApiError);
    expect(failure).toMatchObject({ status: 401, isSignedOut: true });
    expect(http.callsTo(REFRESH_PATH, 'POST')).toHaveLength(1);
    expect(location.visits.some((visit) => visit.startsWith('/admin/login'))).toBe(true);
  });
});
