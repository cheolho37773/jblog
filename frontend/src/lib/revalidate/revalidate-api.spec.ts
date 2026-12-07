import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  emptyResponse,
  errorResponse,
  hasCsrfHeader,
  installFakeBroadcastChannel,
  installHttpMock,
  jsonResponse,
  mockLocation,
  type LocationMock,
  type RecordedCall,
} from '../../../test/admin/browser-mocks';

/**
 * M3-12b3 ① 선작성: 캐시 갱신 실패 이벤트 API 호출 (지시서 동작 규약 2·4, "테스트 대상 인터페이스").
 * - fetchFailedCount: GET /api/admin/revalidate/events?status=FAILED&page=1&size=1 의 totalItems.
 * - listFailedEventIds: size=50, totalPages만큼 페이지를 돌아 모든 FAILED id(문자열)를 모은다.
 * - retryEvent: POST .../{id}/retry (CSRF 헤더) 204 → 'retried', 404 → 'gone', 그 밖은 RevalidateApiError.
 * adminApi는 createClient 시점의 전역 fetch를 잡으므로 모의는 파일 최상단에서 먼저 설치하고, 테스트마다 모듈을 새로 불러온다.
 */

const http = installHttpMock();

const EVENTS_PATH = '/api/admin/revalidate/events';
const REFRESH_PATH = '/api/auth/refresh';
const CURRENT_PAGE = '/admin/posts';
const BULK_SIZE = '50';

interface RevalidateApiModule {
  FAILED_COUNT_QUERY_KEY: readonly string[];
  RevalidateApiError: new (
    status: number,
    code?: string,
  ) => Error & { status: number; code?: string; isSignedOut: boolean };
  fetchFailedCount(): Promise<number>;
  listFailedEventIds(): Promise<string[]>;
  retryEvent(id: string): Promise<'retried' | 'gone'>;
}

async function loadApi(): Promise<RevalidateApiModule> {
  const path = './revalidate-api';
  return (await import(/* @vite-ignore */ path)) as RevalidateApiModule;
}

const queryOf = (call: RecordedCall) => new URL(call.path, 'http://localhost').searchParams;

function eventDto(id: string) {
  return {
    id,
    reason: 'post.publish',
    tags: ['posts'],
    status: 'FAILED',
    attempts: 5,
    lastError: 'dummy error',
    nextAttemptAt: '2026-12-05T00:00:00.000Z',
    processedAt: null,
    createdAt: '2026-12-05T00:00:00.000Z',
  };
}

function listBody(ids: string[], paging: { page: number; size: number; totalItems: number }) {
  return {
    items: ids.map(eventDto),
    ...paging,
    totalPages: Math.ceil(paging.totalItems / paging.size),
  };
}

let location: LocationMock;

beforeEach(() => {
  vi.resetModules();
  http.reset();
  installFakeBroadcastChannel();
  Reflect.deleteProperty(navigator, 'locks');
  location = mockLocation(CURRENT_PAGE);
});

afterEach(() => {
  location.restore();
});

describe('FAILED_COUNT_QUERY_KEY (규약 2)', () => {
  it("쿼리 키는 ['admin', 'revalidate', 'failed-count']다", async () => {
    const { FAILED_COUNT_QUERY_KEY } = await loadApi();

    expect([...FAILED_COUNT_QUERY_KEY]).toEqual(['admin', 'revalidate', 'failed-count']);
  });
});

describe('fetchFailedCount: 실패 건수 조회 (규약 2)', () => {
  it('status=FAILED&page=1&size=1로 조회하고 totalItems를 건수로 돌려준다', async () => {
    http.respondWith(() => jsonResponse(200, listBody(['7'], { page: 1, size: 1, totalItems: 3 })));
    const { fetchFailedCount } = await loadApi();

    const count = await fetchFailedCount();

    expect(count).toBe(3);
    expect(http.calls).toHaveLength(1);
    const [call] = http.calls;
    expect(call!.method).toBe('GET');
    expect(call!.path.split('?')[0]).toBe(EVENTS_PATH);
    expect(call!.credentials).toBe('include');
    expect(queryOf(call!).get('status')).toBe('FAILED');
    expect(queryOf(call!).get('page')).toBe('1');
    expect(queryOf(call!).get('size')).toBe('1');
  });

  it('실패 이벤트가 없으면 0을 돌려준다', async () => {
    http.respondWith(() => jsonResponse(200, listBody([], { page: 1, size: 1, totalItems: 0 })));
    const { fetchFailedCount } = await loadApi();

    expect(await fetchFailedCount()).toBe(0);
  });

  it('500이면 상태를 담은 RevalidateApiError를 던진다(isSignedOut 아님)', async () => {
    http.respondWith(() => errorResponse(500, 'INTERNAL_ERROR'));
    const { fetchFailedCount, RevalidateApiError } = await loadApi();

    const failure = await fetchFailedCount().catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(RevalidateApiError);
    expect(failure).toMatchObject({ status: 500, code: 'INTERNAL_ERROR', isSignedOut: false });
  });

  it('401 → refresh 실패면 로그인으로 이동하고 isSignedOut인 RevalidateApiError를 던진다', async () => {
    http.respondWith(() => errorResponse(401, 'UNAUTHORIZED'));
    const { fetchFailedCount, RevalidateApiError } = await loadApi();

    const failure = await fetchFailedCount().catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(RevalidateApiError);
    expect(failure).toMatchObject({ status: 401, isSignedOut: true });
    expect(http.callsTo(REFRESH_PATH, 'POST')).toHaveLength(1);
    expect(location.visits.some((visit) => visit.startsWith('/admin/login'))).toBe(true);
  });
});

describe('listFailedEventIds: 모든 FAILED id (규약 4)', () => {
  it('한 쪽이면 size=50으로 한 번만 조회하고 id를 문자열로 돌려준다', async () => {
    http.respondWith(() =>
      jsonResponse(200, listBody(['11', '12'], { page: 1, size: 50, totalItems: 2 })),
    );
    const { listFailedEventIds } = await loadApi();

    const ids = await listFailedEventIds();

    expect(ids).toEqual(['11', '12']);
    expect(http.calls).toHaveLength(1);
    const query = queryOf(http.calls[0]!);
    expect(query.get('status')).toBe('FAILED');
    expect(query.get('size')).toBe(BULK_SIZE);
    expect(query.get('page')).toBe('1');
  });

  it('totalPages만큼 page를 올려 가며 모두 모은다(120건 → 3쪽)', async () => {
    const pageIds = (page: number) => {
      const count = page === 3 ? 20 : 50;
      return Array.from({ length: count }, (_, index) => String((page - 1) * 50 + index + 1));
    };
    http.respondWith((call) => {
      const page = Number(queryOf(call).get('page'));
      return jsonResponse(200, listBody(pageIds(page), { page, size: 50, totalItems: 120 }));
    });
    const { listFailedEventIds } = await loadApi();

    const ids = await listFailedEventIds();

    expect(ids).toHaveLength(120);
    expect(ids[0]).toBe('1');
    expect(ids[119]).toBe('120');
    expect(new Set(ids).size).toBe(120);
    expect(http.calls.map((call) => queryOf(call).get('page'))).toEqual(['1', '2', '3']);
  });

  it('실패 이벤트가 없으면 빈 배열이다(쪽 1번만 조회)', async () => {
    http.respondWith(() => jsonResponse(200, listBody([], { page: 1, size: 50, totalItems: 0 })));
    const { listFailedEventIds } = await loadApi();

    expect(await listFailedEventIds()).toEqual([]);
    expect(http.calls).toHaveLength(1);
  });

  it('중간 쪽 조회가 실패하면 RevalidateApiError를 던진다', async () => {
    http.respondWith((call) =>
      queryOf(call).get('page') === '1'
        ? jsonResponse(200, listBody(['1'], { page: 1, size: 50, totalItems: 60 }))
        : errorResponse(500, 'INTERNAL_ERROR'),
    );
    const { listFailedEventIds, RevalidateApiError } = await loadApi();

    const failure = await listFailedEventIds().catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(RevalidateApiError);
    expect(failure).toMatchObject({ status: 500 });
  });
});

describe('retryEvent: POST /api/admin/revalidate/events/{id}/retry (규약 4)', () => {
  it('204면 retried — CSRF 헤더와 쿠키를 싣고 본문 없이 POST한다', async () => {
    http.respondWith(() => emptyResponse(204));
    const { retryEvent } = await loadApi();

    expect(await retryEvent('42')).toBe('retried');

    expect(http.calls).toHaveLength(1);
    const [call] = http.calls;
    expect(call!.method).toBe('POST');
    expect(call!.path.split('?')[0]).toBe(`${EVENTS_PATH}/42/retry`);
    expect(call!.credentials).toBe('include');
    expect(hasCsrfHeader(call!)).toBe(true);
  });

  it('404(없거나 이미 처리됨)는 gone — 던지지 않는다', async () => {
    http.respondWith(() => errorResponse(404, 'REVALIDATE_EVENT_NOT_FOUND'));
    const { retryEvent } = await loadApi();

    expect(await retryEvent('42')).toBe('gone');
  });

  it.each([
    [400, 'VALIDATION_FAILED'],
    [403, 'CSRF_REQUIRED'],
    [500, 'INTERNAL_ERROR'],
  ])('%i은 상태·코드를 담은 RevalidateApiError를 던진다', async (status, code) => {
    http.respondWith(() => errorResponse(status, code));
    const { retryEvent, RevalidateApiError } = await loadApi();

    const failure = await retryEvent('42').catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(RevalidateApiError);
    expect(failure).toMatchObject({ status, code, isSignedOut: false });
  });

  it('401 → refresh 실패면 isSignedOut인 RevalidateApiError를 던진다', async () => {
    http.respondWith(() => errorResponse(401, 'UNAUTHORIZED'));
    const { retryEvent, RevalidateApiError } = await loadApi();

    const failure = await retryEvent('42').catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(RevalidateApiError);
    expect(failure).toMatchObject({ status: 401, isSignedOut: true });
  });
});

describe('RevalidateApiError', () => {
  it('status 401만 isSignedOut이다', async () => {
    const { RevalidateApiError } = await loadApi();

    expect(new RevalidateApiError(401, undefined).isSignedOut).toBe(true);
    expect(new RevalidateApiError(403, 'CSRF_REQUIRED').isSignedOut).toBe(false);
    expect(new RevalidateApiError(500, undefined).isSignedOut).toBe(false);
  });
});
