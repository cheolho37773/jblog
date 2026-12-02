import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  emptyResponse,
  errorResponse,
  FakeBroadcastChannel,
  hasCsrfHeader,
  installFakeBroadcastChannel,
  installFakeLocks,
  installHttpMock,
  type FakeLocks,
} from '../../../test/admin/browser-mocks';

/**
 * M3-10 ① 선작성: refresh 조정 (지시서 동작 규약 7, 프론트 §7.1 "refresh 조정").
 * fetch·navigator.locks·BroadcastChannel을 모의한다. 모듈 상태(진행 중인 refresh)가 테스트끼리 섞이지 않게
 * 매번 모듈을 새로 불러오고 resetRefreshStateForTest()도 부른다.
 */

const REFRESH_PATH = '/api/auth/refresh';
const LOCK_NAME = 'jb-auth-refresh';
const CHANNEL_NAME = 'jb-auth';
const IN_PROGRESS_WAIT_MS = 1000;

const http = installHttpMock();

type RefreshModule = {
  refreshSession?: (failedAt: number) => Promise<boolean>;
  resetRefreshStateForTest?: () => void;
};

async function loadRefresh(): Promise<(failedAt: number) => Promise<boolean>> {
  const path = './refresh-session';
  const loaded = (await import(/* @vite-ignore */ path)) as RefreshModule;
  if (!loaded.refreshSession) throw new Error('refreshSession이 없다');
  loaded.resetRefreshStateForTest?.();
  return loaded.refreshSession;
}

function deferredResponse() {
  let resolve: (response: Response) => void = () => {};
  const promise = new Promise<Response>((settle) => (resolve = settle));
  return { promise, resolve };
}

const refreshCalls = () => http.callsTo(REFRESH_PATH);

let locks: FakeLocks | undefined;

beforeEach(() => {
  vi.resetModules();
  http.reset();
  installFakeBroadcastChannel();
  Reflect.deleteProperty(navigator, 'locks');
});

afterEach(() => {
  locks?.uninstall();
  locks = undefined;
  vi.useRealTimers();
});

describe('refreshSession: 요청 모양', () => {
  it('POST /api/auth/refresh 를 쿠키 포함(credentials include)·CSRF 헤더로 1번 보내고 204면 true다', async () => {
    http.respondWith(() => emptyResponse(204));
    const refreshSession = await loadRefresh();

    await expect(refreshSession(Date.now())).resolves.toBe(true);

    const calls = refreshCalls();
    expect(calls).toHaveLength(1);
    expect(calls[0]?.method).toBe('POST');
    expect(calls[0]?.credentials).toBe('include');
    expect(hasCsrfHeader(calls[0]!)).toBe(true);
  });
});

describe('refreshSession: 실패는 false이고 refresh 요청 자체는 재시도하지 않는다', () => {
  it.each([
    ['401', () => errorResponse(401, 'UNAUTHORIZED')],
    ['403', () => errorResponse(403, 'CSRF_REQUIRED')],
    ['500', () => errorResponse(500, 'INTERNAL_ERROR')],
    ['409지만 다른 코드', () => errorResponse(409, 'SOMETHING_ELSE')],
  ])('%s → false, 요청 1번', async (_case, respond) => {
    http.respondWith(respond);
    const refreshSession = await loadRefresh();

    await expect(refreshSession(Date.now())).resolves.toBe(false);
    expect(refreshCalls()).toHaveLength(1);
  });

  it('네트워크 오류면 예외 없이 false다', async () => {
    http.respondWith(() => Promise.reject(new TypeError('Failed to fetch')));
    const refreshSession = await loadRefresh();

    await expect(refreshSession(Date.now())).resolves.toBe(false);
    expect(refreshCalls()).toHaveLength(1);
  });

  it('실패한 뒤에는 다른 탭에 갱신 완료를 알리지 않는다', async () => {
    http.respondWith(() => errorResponse(401, 'UNAUTHORIZED'));
    const refreshSession = await loadRefresh();

    await refreshSession(Date.now());

    expect(FakeBroadcastChannel.postedOn(CHANNEL_NAME)).toEqual([]);
  });
});

describe('refreshSession: 같은 탭의 동시 401은 refresh 1번 (①)', () => {
  it('Web Locks가 없어도 동시에 3번 부르면 요청은 1번이고 모두 같은 결과다 (③)', async () => {
    const pending = deferredResponse();
    http.respondWith(() => pending.promise);
    const refreshSession = await loadRefresh();
    const failedAt = Date.now();

    const results = Promise.all([
      refreshSession(failedAt),
      refreshSession(failedAt),
      refreshSession(failedAt),
    ]);
    await vi.waitFor(() => expect(refreshCalls()).toHaveLength(1));
    pending.resolve(emptyResponse(204));

    await expect(results).resolves.toEqual([true, true, true]);
    expect(refreshCalls()).toHaveLength(1);
  });

  it('Web Locks가 있어도 동시에 3번 부르면 요청은 1번이다', async () => {
    locks = installFakeLocks();
    const pending = deferredResponse();
    http.respondWith(() => pending.promise);
    const refreshSession = await loadRefresh();
    const failedAt = Date.now();

    const results = Promise.all([
      refreshSession(failedAt),
      refreshSession(failedAt),
      refreshSession(failedAt),
    ]);
    await vi.waitFor(() => expect(refreshCalls()).toHaveLength(1));
    pending.resolve(emptyResponse(204));

    await expect(results).resolves.toEqual([true, true, true]);
    expect(refreshCalls()).toHaveLength(1);
  });

  it('동시 호출이 실패로 끝나면 모두 false다', async () => {
    const pending = deferredResponse();
    http.respondWith(() => pending.promise);
    const refreshSession = await loadRefresh();

    const results = Promise.all([refreshSession(Date.now()), refreshSession(Date.now())]);
    await vi.waitFor(() => expect(refreshCalls()).toHaveLength(1));
    pending.resolve(errorResponse(401, 'UNAUTHORIZED'));

    await expect(results).resolves.toEqual([false, false]);
  });

  it('끝난 refresh는 다시 쓰지 않는다: 나중에 온 401은 새로 refresh 한다', async () => {
    http.respondWith(() => emptyResponse(204));
    const refreshSession = await loadRefresh();

    await refreshSession(Date.now());
    await refreshSession(Date.now() + 1);

    expect(refreshCalls()).toHaveLength(2);
  });
});

describe('refreshSession: 여러 탭 조정 (②)', () => {
  it(`navigator.locks.request('${LOCK_NAME}')로 잠근다`, async () => {
    locks = installFakeLocks();
    http.respondWith(() => emptyResponse(204));
    const refreshSession = await loadRefresh();

    await refreshSession(Date.now());

    expect(locks.requestedNames).toContain(LOCK_NAME);
  });

  it(`204면 BroadcastChannel('${CHANNEL_NAME}')로 { type: 'refreshed', at } 을 알린다`, async () => {
    locks = installFakeLocks();
    http.respondWith(() => emptyResponse(204));
    const refreshSession = await loadRefresh();
    const failedAt = Date.now();

    await refreshSession(failedAt);

    const posted = FakeBroadcastChannel.postedOn(CHANNEL_NAME);
    expect(posted).toHaveLength(1);
    expect(posted[0]).toEqual({ type: 'refreshed', at: expect.any(Number) });
    expect((posted[0] as { at: number }).at).toBeGreaterThanOrEqual(failedAt);
  });

  it('잠금을 기다리는 동안 다른 탭이 401 이후에 갱신했다고 알리면 refresh를 생략하고 true다', async () => {
    locks = installFakeLocks();
    http.respondWith(() => emptyResponse(204));
    const refreshSession = await loadRefresh();
    const release = locks.holdAsOtherTab(LOCK_NAME);
    const failedAt = Date.now();

    const result = refreshSession(failedAt);
    await vi.waitFor(() => expect(locks?.requestedNames).toContain(LOCK_NAME));
    FakeBroadcastChannel.deliver(CHANNEL_NAME, { type: 'refreshed', at: failedAt + 5 });
    release();

    await expect(result).resolves.toBe(true);
    expect(refreshCalls()).toHaveLength(0);
  });

  it('다른 탭의 갱신이 401을 받기 전이면 생략하지 않고 refresh 한다', async () => {
    locks = installFakeLocks();
    http.respondWith(() => emptyResponse(204));
    const refreshSession = await loadRefresh();
    const failedAt = Date.now();

    FakeBroadcastChannel.deliver(CHANNEL_NAME, { type: 'refreshed', at: failedAt - 1000 });

    await expect(refreshSession(failedAt)).resolves.toBe(true);
    expect(refreshCalls()).toHaveLength(1);
  });

  it('type이 refreshed가 아닌 메시지는 무시한다', async () => {
    locks = installFakeLocks();
    http.respondWith(() => emptyResponse(204));
    const refreshSession = await loadRefresh();
    const failedAt = Date.now();

    FakeBroadcastChannel.deliver(CHANNEL_NAME, { type: 'logged-out', at: failedAt + 1000 });

    await refreshSession(failedAt);
    expect(refreshCalls()).toHaveLength(1);
  });
});

describe('refreshSession: 409 REFRESH_IN_PROGRESS', () => {
  it('1초 기다린 뒤 true다(다른 탭·요청이 이미 회전함). 그 사이 다시 refresh 하지 않는다', async () => {
    vi.useFakeTimers();
    http.respondWith(() => errorResponse(409, 'REFRESH_IN_PROGRESS'));
    const refreshSession = await loadRefresh();
    let settled: boolean | undefined;

    void refreshSession(Date.now()).then((ok) => (settled = ok));
    await vi.advanceTimersByTimeAsync(IN_PROGRESS_WAIT_MS - 1);
    expect(settled).toBeUndefined();

    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toBe(true);
    expect(refreshCalls()).toHaveLength(1);
  });

  it('Web Locks가 있어도 같다', async () => {
    vi.useFakeTimers();
    locks = installFakeLocks();
    http.respondWith(() => errorResponse(409, 'REFRESH_IN_PROGRESS'));
    const refreshSession = await loadRefresh();
    let settled: boolean | undefined;

    void refreshSession(Date.now()).then((ok) => (settled = ok));
    await vi.advanceTimersByTimeAsync(IN_PROGRESS_WAIT_MS - 1);
    expect(settled).toBeUndefined();

    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toBe(true);
    expect(refreshCalls()).toHaveLength(1);
  });
});
