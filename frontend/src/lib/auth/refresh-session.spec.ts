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

/**
 * Codex r1 지적 1 회귀 (규약 7 개정, 프론트 v0.6.1 §7.1 G2).
 * 알림(BroadcastChannel)이 잠금 넘김보다 늦으면, 기다린 탭은 이미 바뀐 새 refresh 쿠키로 refresh를 보내 회전이 두 번 일어난다.
 * 개정: 알림이 없고 잠금을 바로 얻지 못해 기다렸다면(ifAvailable로 판별) refresh 전에 GET /api/auth/me 로 확인한다.
 * 이 가짜는 다른 모듈 인스턴스에 알림을 전하지 않는다 — "알림이 끝내 늦는" 가장 나쁜 경우다.
 */
describe('refreshSession: 잠금을 기다린 뒤 me 확인 (Codex r1 회귀)', () => {
  const ME_PATH = '/api/auth/me';
  const meCalls = () => http.callsTo(ME_PATH, 'GET');

  function respondMeAndRefresh(meStatus: number) {
    http.respondWith((call) => {
      if (call.path === ME_PATH) {
        return meStatus === 200
          ? new Response(JSON.stringify({ id: 'x', githubLogin: 'x', avatarUrl: null }), {
              status: 200,
            })
          : errorResponse(meStatus, 'UNAUTHORIZED');
      }
      if (call.path === REFRESH_PATH) return emptyResponse(204);
      return errorResponse(500, 'UNPLANNED');
    });
  }

  async function refreshAfterWaitingWithoutNotice(): Promise<boolean> {
    locks = installFakeLocks();
    const refreshSession = await loadRefresh();
    const release = locks.holdAsOtherTab(LOCK_NAME);

    const result = refreshSession(Date.now());
    await vi.waitFor(() => expect(locks?.requestedNames).toContain(LOCK_NAME));
    await new Promise((resolve) => setTimeout(resolve, 10));
    release();
    return result;
  }

  it('(a) 잠금을 기다렸고 알림이 없을 때 me가 200이면 refresh 없이 true다', async () => {
    respondMeAndRefresh(200);

    await expect(refreshAfterWaitingWithoutNotice()).resolves.toBe(true);

    expect(refreshCalls()).toHaveLength(0);
    expect(meCalls()).toHaveLength(1);
  });

  it('(a) me 확인 요청은 credentials include·CSRF 헤더를 보내고 refresh 조정을 다시 타지 않는다', async () => {
    respondMeAndRefresh(200);

    await refreshAfterWaitingWithoutNotice();

    const [me] = meCalls();
    expect(me?.credentials).toBe('include');
    expect(hasCsrfHeader(me!)).toBe(true);
    expect(http.calls).toHaveLength(1);
  });

  it('(b) 잠금을 기다렸고 me가 401이면 refresh를 1번 보내고 204면 true다', async () => {
    respondMeAndRefresh(401);

    await expect(refreshAfterWaitingWithoutNotice()).resolves.toBe(true);

    expect(meCalls()).toHaveLength(1);
    const refreshes = refreshCalls();
    expect(refreshes).toHaveLength(1);
    expect(refreshes[0]?.credentials).toBe('include');
    expect(hasCsrfHeader(refreshes[0]!)).toBe(true);
    expect(http.calls.map((call) => call.path)).toEqual([ME_PATH, REFRESH_PATH]);
  });

  it('(c) 잠금을 바로 얻으면 me 없이 바로 refresh 한다(요청 추가 없음)', async () => {
    locks = installFakeLocks();
    respondMeAndRefresh(200);
    const refreshSession = await loadRefresh();

    await expect(refreshSession(Date.now())).resolves.toBe(true);

    expect(meCalls()).toHaveLength(0);
    expect(http.calls.map((call) => call.path)).toEqual([REFRESH_PATH]);
  });

  it('(d) 기다리는 동안 401 이후의 갱신 알림이 오면 me·refresh 모두 보내지 않는다', async () => {
    locks = installFakeLocks();
    respondMeAndRefresh(200);
    const refreshSession = await loadRefresh();
    const release = locks.holdAsOtherTab(LOCK_NAME);
    const failedAt = Date.now();

    const result = refreshSession(failedAt);
    await vi.waitFor(() => expect(locks?.requestedNames).toContain(LOCK_NAME));
    FakeBroadcastChannel.deliver(CHANNEL_NAME, { type: 'refreshed', at: failedAt + 5 });
    release();

    await expect(result).resolves.toBe(true);
    expect(http.calls).toHaveLength(0);
  });

  it('(e) 두 탭(독립 모듈 2개)이 잠금·쿠키를 공유하고 알림이 늦으면, 동시에 불러도 실제 회전(refresh 204)은 1번이다', async () => {
    locks = installFakeLocks();
    // 브라우저 컨텍스트의 공유 쿠키 저장소 흉내. refresh 204는 쿠키를 새 값으로 바꾸고(새 refresh 쿠키로 보내면 서버는 다시 회전한다),
    // me는 현재 access 쿠키가 최신이면 200이다.
    const cookies = { refreshVersion: 0, accessFresh: false };
    let rotations = 0;
    http.respondWith(async (call) => {
      if (call.path === ME_PATH) {
        return cookies.accessFresh
          ? new Response('{}', { status: 200 })
          : errorResponse(401, 'UNAUTHORIZED');
      }
      if (call.path !== REFRESH_PATH) return errorResponse(500, 'UNPLANNED');
      // 응답이 잠깐 늦게 와야 다른 탭이 그동안 잠금을 요청한다.
      await new Promise((resolve) => setTimeout(resolve, 20));
      rotations += 1;
      cookies.refreshVersion += 1;
      cookies.accessFresh = true;
      return emptyResponse(204);
    });
    const tabA = await loadRefresh();
    vi.resetModules();
    const tabB = await loadRefresh();
    expect(tabB).not.toBe(tabA);
    const failedAt = Date.now();

    const results = await Promise.all([tabA(failedAt), tabB(failedAt)]);

    expect(results).toEqual([true, true]);
    expect(rotations, '실제 회전(refresh 204) 수').toBe(1);
    expect(refreshCalls()).toHaveLength(1);
    expect(meCalls()).toHaveLength(1);
    expect(locks.unavailableCount()).toBeGreaterThanOrEqual(1);
  });
});
