// 관리자 refresh 조정 (지시서 M3-10 규약 7, 프론트 §7.1 "refresh 조정").
// refresh는 서버에서 토큰을 회전시키므로 같은 탭·여러 탭이 동시에 401을 받아도 실제 요청은 한 번만 보낸다.
//  ① 같은 탭: 진행 중인 refresh Promise를 함께 기다린다.
//  ② 여러 탭: Web Locks로 한 탭씩 들어가고, 다른 탭이 "401을 받은 뒤에" 이미 갱신했다고 알렸으면 생략한다.
//  ③ Web Locks가 없으면 ①만 한다(서버의 10초 유예가 남은 중복을 흡수한다).
// refresh 요청 자체는 재시도하지 않는다. 쿠키는 httpOnly라 스크립트는 토큰 값을 보지 않는다.

const REFRESH_PATH = '/api/auth/refresh';
const LOCK_NAME = 'jb-auth-refresh';
const CHANNEL_NAME = 'jb-auth';
const REFRESHED_MESSAGE_TYPE = 'refreshed';
const REFRESH_IN_PROGRESS_CODE = 'REFRESH_IN_PROGRESS';
// 409 REFRESH_IN_PROGRESS: 다른 요청이 이미 회전 중이다. 새 쿠키가 도착할 시간을 준 뒤 성공으로 본다.
export const REFRESH_IN_PROGRESS_WAIT_MS = 1000;

// 갱신을 알린 탭이 잠금을 쥐고 더 기다리는 시간. BroadcastChannel 알림과 잠금 넘김은 서로 다른 경로로
// 다른 탭에 도착해 순서가 보장되지 않는다. 알림이 먼저 도착할 여유를 주지 않으면 기다리던 탭이 알림을 보기 전에
// 잠금을 얻어 refresh를 한 번 더 보낸다(회전 2번). 실제로 갱신한 경우(15분에 한 번 안팎)에만 기다린다.
const BROADCAST_SETTLE_MS = 100;

const HTTP_NO_CONTENT = 204;
const HTTP_CONFLICT = 409;

/** 백엔드 CSRF 방어용 고정 헤더 (백엔드 §5.6). */
export const CSRF_HEADERS = { 'X-Requested-With': 'jblog' } as const;

type RefreshedMessage = { type: typeof REFRESHED_MESSAGE_TYPE; at: number };

let inFlightRefresh: Promise<boolean> | undefined;
let channel: BroadcastChannel | undefined;
// 다른 탭(또는 이 탭)이 마지막으로 갱신을 마친 시각(ms).
let lastRefreshedAt = 0;

function isRefreshedMessage(received: unknown): received is RefreshedMessage {
  if (typeof received !== 'object' || received === null) return false;
  const message = received as Partial<RefreshedMessage>;
  return message.type === REFRESHED_MESSAGE_TYPE && typeof message.at === 'number';
}

// 채널은 잠금을 요청하기 전에 연다. 잠금 안에서 열면 기다리는 동안 온 알림을 놓친다.
function ensureChannel(): BroadcastChannel | undefined {
  if (channel || typeof BroadcastChannel === 'undefined') return channel;
  channel = new BroadcastChannel(CHANNEL_NAME);
  channel.addEventListener('message', (event: MessageEvent) => {
    if (isRefreshedMessage(event.data)) lastRefreshedAt = Math.max(lastRefreshedAt, event.data.at);
  });
  return channel;
}

function announceRefreshed(): void {
  const message: RefreshedMessage = { type: REFRESHED_MESSAGE_TYPE, at: Date.now() };
  lastRefreshedAt = message.at;
  channel?.postMessage(message);
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function isRefreshInProgress(response: Response): Promise<boolean> {
  if (response.status !== HTTP_CONFLICT) return false;
  try {
    const body = (await response.json()) as { code?: unknown };
    return body.code === REFRESH_IN_PROGRESS_CODE;
  } catch {
    return false;
  }
}

type RefreshOutcome = 'rotated' | 'rotated-elsewhere' | 'failed';

// POST /api/auth/refresh 한 번. 재시도하지 않는다.
async function postRefresh(): Promise<RefreshOutcome> {
  let response: Response;
  try {
    response = await fetch(REFRESH_PATH, {
      method: 'POST',
      credentials: 'include',
      headers: CSRF_HEADERS,
    });
  } catch {
    return 'failed';
  }
  if (response.status === HTTP_NO_CONTENT) return 'rotated';
  if (await isRefreshInProgress(response)) return 'rotated-elsewhere';
  return 'failed';
}

/**
 * refresh를 보내고 결과에 맞게 마무리한다.
 * settleAfterAnnounce: 잠금 안에서 부를 때 true. 알림이 다른 탭에 닿을 시간을 준 뒤 잠금을 넘긴다.
 */
async function requestRefresh(settleAfterAnnounce: boolean): Promise<boolean> {
  const outcome = await postRefresh();
  if (outcome === 'rotated') {
    announceRefreshed();
    if (settleAfterAnnounce) await wait(BROADCAST_SETTLE_MS);
    return true;
  }
  if (outcome === 'rotated-elsewhere') {
    // 다른 요청이 이미 회전 중이다. 새 쿠키가 도착할 시간을 준 뒤 성공으로 본다.
    await wait(REFRESH_IN_PROGRESS_WAIT_MS);
    return true;
  }
  return false;
}

// 잠금 안에서 부른다: 401 이후에 다른 탭이 이미 갱신했으면 새 쿠키를 그대로 쓴다.
function refreshUnlessDoneSince(failedAt: number): Promise<boolean> {
  if (lastRefreshedAt > failedAt) return Promise.resolve(true);
  return requestRefresh(true);
}

function hasWebLocks(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.locks?.request === 'function';
}

async function coordinateRefresh(failedAt: number): Promise<boolean> {
  ensureChannel();
  if (!hasWebLocks()) return requestRefresh(false);
  const result: unknown = await navigator.locks.request(LOCK_NAME, () =>
    refreshUnlessDoneSince(failedAt),
  );
  return result === true;
}

/**
 * 401을 받은 뒤 부른다. failedAt은 401을 받은 시각(Date.now() 기준 ms)이다.
 * 새 access 쿠키를 받았거나(또는 다른 탭이 받았거나) 곧 받을 것이면 true, 아니면 false.
 */
export function refreshSession(failedAt: number): Promise<boolean> {
  inFlightRefresh ??= coordinateRefresh(failedAt).finally(() => {
    inFlightRefresh = undefined;
  });
  return inFlightRefresh;
}

/** 테스트용: 모듈 상태(진행 중인 refresh·채널·마지막 갱신 시각)를 비운다. */
export function resetRefreshStateForTest(): void {
  inFlightRefresh = undefined;
  channel?.close();
  channel = undefined;
  lastRefreshedAt = 0;
}
