import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ComponentType } from 'react';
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
 * M3-12b3 ① 선작성: 캐시 갱신 실패 배너 RevalidateFailureBanner (지시서 동작 규약 2~7, 필수 검증).
 * - GET /api/admin/revalidate/events?status=FAILED&page=1&size=1 의 totalItems = N. 마운트 때 + 60초마다 조회, 창 포커스 재조회 없음.
 * - N ≥ 1: role="status"(aria-live="polite") 안에 "캐시 갱신 실패 N건"·설명·버튼 "재시도". N = 0·조회 실패·401: 아무것도 그리지 않는다.
 * - [재시도]: FAILED id를 모두 가져와(size=50) 하나씩 차례로 POST .../retry. 진행 중 "재시도 중…"·비활성. 404는 성공. 끝나면 건수를 다시 조회.
 * - 결과: 모두 성공 "재시도를 요청했습니다."(0건이 되어 배너가 사라져도 aria-live 안에서 5초 남는다), 실패(404 밖) role="alert", 401은 안내 없음.
 * 단언은 배너 영역(role="status"·"alert"·버튼 이름)으로 한정한다. 가짜 서버는 FAILED 이벤트 목록을 메모리로 들고 재시도하면 목록에서 뺀다.
 */

const http = installHttpMock();

const EVENTS_PATH = '/api/admin/revalidate/events';
const REFRESH_PATH = '/api/auth/refresh';
const POLL_MS = 60_000;
const SUCCESS_VISIBLE_MS = 5_000;
const SETTLE_MS = 20;
const SUCCESS_MESSAGE = '재시도를 요청했습니다.';
const FAILED_MESSAGE = '재시도하지 못한 이벤트가 있습니다. 잠시 후 다시 시도해 주세요.';
const LAG_NOTICE = '공개 사이트에 바뀐 내용이 늦게 반영될 수 있습니다.';
const RETRYING_TEXT = '재시도 중…';

type Behavior = 'ok' | 'error' | 'gone' | 'signed-out';

/** 서버 메모리 흉내: FAILED id 목록(오름차순), 이벤트별 재시도 결과, 재시도 요청 기록. */
class FakeRevalidateServer {
  failedIds: string[] = [];
  behaviors = new Map<string, Behavior>();
  retried: string[] = [];
  listFails: 'none' | 'server-error' | 'signed-out' = 'none';
  /** 이 id의 재시도 응답을 release()가 불릴 때까지 붙든다(진행 중 상태·차례 확인용). */
  held = new Map<string, () => void>();
  private holdIds = new Set<string>();

  seed(count: number, behaviors: Behavior[] = []) {
    this.failedIds = Array.from({ length: count }, (_, index) => String(index + 1));
    this.behaviors = new Map(this.failedIds.map((id, index) => [id, behaviors[index] ?? 'ok']));
  }

  hold(...ids: string[]) {
    ids.forEach((id) => this.holdIds.add(id));
  }

  release(id: string) {
    this.held.get(id)?.();
    this.held.delete(id);
  }

  listCall = (call: RecordedCall): Response => {
    if (this.listFails === 'server-error') return errorResponse(500, 'INTERNAL_ERROR');
    if (this.listFails === 'signed-out') return errorResponse(401, 'UNAUTHORIZED');
    const query = new URL(call.path, 'http://localhost').searchParams;
    const page = Number(query.get('page') ?? '1');
    const size = Number(query.get('size') ?? '20');
    const slice = this.failedIds.slice((page - 1) * size, page * size);
    return jsonResponse(200, {
      items: slice.map((id) => ({
        id,
        reason: 'post.publish',
        tags: ['posts'],
        status: 'FAILED',
        attempts: 5,
        lastError: 'dummy',
        nextAttemptAt: '2026-12-05T00:00:00.000Z',
        processedAt: null,
        createdAt: '2026-12-05T00:00:00.000Z',
      })),
      page,
      size,
      totalItems: this.failedIds.length,
      totalPages: Math.ceil(this.failedIds.length / size),
    });
  };

  private finishRetry(id: string): Response {
    const behavior = this.behaviors.get(id) ?? 'ok';
    if (behavior === 'error') return errorResponse(500, 'INTERNAL_ERROR');
    if (behavior === 'signed-out') return errorResponse(401, 'UNAUTHORIZED');
    this.failedIds = this.failedIds.filter((candidate) => candidate !== id);
    return behavior === 'gone'
      ? errorResponse(404, 'REVALIDATE_EVENT_NOT_FOUND')
      : emptyResponse(204);
  }

  retryCall = async (id: string): Promise<Response> => {
    this.retried.push(id);
    if (this.holdIds.has(id)) {
      await new Promise<void>((resolve) => this.held.set(id, resolve));
    }
    return this.finishRetry(id);
  };

  handle = (call: RecordedCall): Response | Promise<Response> => {
    const path = call.path.split('?')[0]!;
    if (call.method === 'GET' && path === EVENTS_PATH) return this.listCall(call);
    const retryId = /^\/api\/admin\/revalidate\/events\/([^/]+)\/retry$/.exec(path)?.[1];
    if (call.method === 'POST' && retryId) return this.retryCall(retryId);
    if (path === REFRESH_PATH) return errorResponse(401, 'UNAUTHORIZED');
    return errorResponse(500, 'UNPLANNED');
  };
}

let server: FakeRevalidateServer;
let location: LocationMock;
let client: QueryClient;

async function renderBanner() {
  const path = './RevalidateFailureBanner';
  const { RevalidateFailureBanner } = (await import(/* @vite-ignore */ path)) as {
    RevalidateFailureBanner: ComponentType;
  };
  return render(
    <QueryClientProvider client={client}>
      <RevalidateFailureBanner />
    </QueryClientProvider>,
  );
}

const listCalls = () => http.callsTo(EVENTS_PATH, 'GET');
const countCalls = () =>
  listCalls().filter(
    (call) => new URL(call.path, 'http://localhost').searchParams.get('size') === '1',
  );
const bulkCalls = () =>
  listCalls().filter(
    (call) => new URL(call.path, 'http://localhost').searchParams.get('size') === '50',
  );
const statusEl = () => document.querySelector('[role="status"]') as HTMLElement;
const alertEl = () => document.querySelector('[role="alert"]') as HTMLElement;
/** 실패 안내 영역의 글자. 영역이 없거나 비어 있으면 ''. */
const alertText = () => document.querySelector('[role="alert"]')?.textContent ?? '';
const retryCalls = () =>
  http.calls.filter((call) => call.method === 'POST' && call.path.endsWith('/retry'));
/** 배너(role="status") 안의 [재시도] 버튼. */
const retryButton = () => screen.getByRole('button', { name: '재시도' });
const bannerOf = (count: number) =>
  screen.getByText(`캐시 갱신 실패 ${count}건`).closest('[role="status"]') as HTMLElement;

/** 첫 건수 조회가 끝나 화면에 반영될 때까지 기다린다. */
const waitForFirstCount = () => waitFor(() => expect(countCalls().length).toBeGreaterThan(0));

async function settle(ms = SETTLE_MS) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

beforeEach(() => {
  http.reset();
  installFakeBroadcastChannel();
  Reflect.deleteProperty(navigator, 'locks');
  location = mockLocation('/admin/posts');
  server = new FakeRevalidateServer();
  http.respondWith(server.handle);
  // 창 포커스 재조회를 컴포넌트가 직접 끄는지 보려고 기본값(포커스 재조회 켜짐)을 그대로 둔다. 재시도·캐시 유지만 끈다.
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } },
  });
});

afterEach(() => {
  vi.useRealTimers();
  location.restore();
  client.clear();
});

describe('배너 표시 (규약 2·3)', () => {
  it('실패 3건이면 role="status"(aria-live=polite)에 "캐시 갱신 실패 3건"·설명·[재시도]를 보인다', async () => {
    server.seed(3);
    await renderBanner();

    const banner = await waitFor(() => bannerOf(3));
    expect(banner).toHaveAttribute('aria-live', 'polite');
    expect(banner).toHaveTextContent(LAG_NOTICE);
    expect(retryButton()).toBeInTheDocument();
    expect(banner).toContainElement(retryButton());
  });

  it('건수 조회는 status=FAILED&page=1&size=1이고 쿠키(credentials include)를 싣는다', async () => {
    server.seed(2);
    await renderBanner();

    await waitForFirstCount();
    const [call] = countCalls();
    const query = new URL(call!.path, 'http://localhost').searchParams;
    expect(query.get('status')).toBe('FAILED');
    expect(query.get('page')).toBe('1');
    expect(call!.credentials).toBe('include');
  });

  it('[재시도] 버튼은 배너 문구와 aria-describedby로 연결된다', async () => {
    server.seed(3);
    await renderBanner();

    const banner = await waitFor(() => bannerOf(3));
    const describedBy = retryButton().getAttribute('aria-describedby');
    expect(describedBy).toBeTruthy();
    const described = describedBy!
      .split(' ')
      .map((id) => document.getElementById(id))
      .filter((element): element is HTMLElement => element !== null);
    expect(described.length).toBeGreaterThan(0);
    expect(banner).toContainElement(described[0]!);
    expect(described.map((element) => element.textContent).join(' ')).toContain(
      '캐시 갱신 실패 3건',
    );
  });

  it('실패 0건이면 배너(role="status")·문구·버튼을 그리지 않는다', async () => {
    server.seed(0);
    await renderBanner();

    await waitForFirstCount();
    await act(async () => {});
    expect(screen.queryByText(/캐시 갱신 실패/)).toBeNull();
    expect(screen.queryByRole('button', { name: '재시도' })).toBeNull();
    // 0건 판정은 문구·버튼 부재로 본다. 라이브 영역(status·alert)은 비어 있는 채로 DOM에 있다.
    expect(statusEl(), 'role=status 영역이 DOM에 있어야 한다').not.toBeNull();
    expect(alertEl(), 'role=alert 영역이 DOM에 있어야 한다').not.toBeNull();
    expect(statusEl().textContent).toBe('');
    expect(alertEl().textContent).toBe('');
  });

  it('건수 조회가 500이면 배너도 오류 안내도 그리지 않는다(관리자 화면을 막지 않는다)', async () => {
    server.seed(3);
    server.listFails = 'server-error';
    await renderBanner();

    await waitForFirstCount();
    await act(async () => {});
    expect(screen.queryByText(/캐시 갱신 실패/)).toBeNull();
    expect(screen.queryByRole('button', { name: '재시도' })).toBeNull();
    expect(alertText()).toBe('');
  });

  it('건수 조회가 401이면 배너·안내 없이 로그인으로 이동한다', async () => {
    server.seed(3);
    server.listFails = 'signed-out';
    await renderBanner();

    await waitFor(() =>
      expect(location.visits.some((visit) => visit.startsWith('/admin/login'))).toBe(true),
    );
    expect(screen.queryByText(/캐시 갱신 실패/)).toBeNull();
    expect(alertText()).toBe('');
  });
});

describe('재시도 (규약 4·5)', () => {
  it('모든 FAILED id에 retry를 하나씩 차례로 보낸다(앞 요청이 끝나야 다음을 보낸다) — CSRF 헤더 포함', async () => {
    server.seed(3);
    server.hold('1', '2');
    await renderBanner();
    await waitFor(() => bannerOf(3));

    fireEvent.click(retryButton());

    await waitFor(() => expect(server.retried).toEqual(['1']));
    await act(async () => {});
    expect(server.retried).toEqual(['1']);
    await act(async () => server.release('1'));
    await waitFor(() => expect(server.retried).toEqual(['1', '2']));
    await act(async () => {});
    expect(server.retried).toEqual(['1', '2']);
    await act(async () => server.release('2'));
    await waitFor(() => expect(server.retried).toEqual(['1', '2', '3']));
    expect(retryCalls().every(hasCsrfHeader)).toBe(true);
    expect(retryCalls().map((call) => call.path.split('?')[0])).toEqual([
      `${EVENTS_PATH}/1/retry`,
      `${EVENTS_PATH}/2/retry`,
      `${EVENTS_PATH}/3/retry`,
    ]);
  });

  it('id 목록은 size=50으로 가져오고 totalPages만큼 쪽을 돈다(120건 → 3쪽, 120번 retry)', async () => {
    server.seed(120);
    await renderBanner();
    await waitFor(() => bannerOf(120));

    fireEvent.click(retryButton());

    await waitFor(() => expect(server.retried).toHaveLength(120), { timeout: 5000 });
    expect(
      bulkCalls().map((call) => new URL(call.path, 'http://localhost').searchParams.get('page')),
    ).toEqual(['1', '2', '3']);
    expect(new Set(server.retried).size).toBe(120);
  });

  it('진행 중에는 버튼이 비활성이고 "재시도 중…"을 보인다', async () => {
    server.seed(2);
    server.hold('1');
    await renderBanner();
    await waitFor(() => bannerOf(2));

    fireEvent.click(retryButton());

    const busy = await screen.findByRole('button', { name: RETRYING_TEXT });
    expect(busy).toBeDisabled();
    await act(async () => server.release('1'));
    await waitFor(() => expect(screen.queryByText(RETRYING_TEXT)).toBeNull());
  });

  it('모두 성공하면 건수를 다시 조회하고 "재시도를 요청했습니다."를 알리며, 0건이면 배너는 사라진다', async () => {
    server.seed(2);
    await renderBanner();
    await waitFor(() => bannerOf(2));
    const before = countCalls().length;

    fireEvent.click(retryButton());

    const message = await screen.findByText(SUCCESS_MESSAGE);
    // 사라진 배너 대신에도 스크린리더가 읽도록 aria-live 영역 안에 있다.
    expect(message.closest('[aria-live="polite"]')).not.toBeNull();
    await waitFor(() => expect(countCalls().length).toBeGreaterThan(before));
    await waitFor(() => expect(screen.queryByText(/캐시 갱신 실패/)).toBeNull());
    expect(screen.queryByRole('button', { name: '재시도' })).toBeNull();
    expect(alertText()).toBe('');
  });

  it('404(이미 처리됨)는 성공으로 본다 — 안내는 성공, 실패 alert 없음', async () => {
    server.seed(2, ['gone', 'ok']);
    await renderBanner();
    await waitFor(() => bannerOf(2));

    fireEvent.click(retryButton());

    expect(await screen.findByText(SUCCESS_MESSAGE)).toBeInTheDocument();
    expect(server.retried).toEqual(['1', '2']);
    expect(alertText()).toBe('');
  });

  it('일부가 실패(500)하면 role="alert"로 알리고 성공 안내는 내지 않으며, 건수를 다시 조회한다', async () => {
    server.seed(3, ['ok', 'error', 'ok']);
    await renderBanner();
    await waitFor(() => bannerOf(3));
    const before = countCalls().length;

    fireEvent.click(retryButton());

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(FAILED_MESSAGE);
    expect(screen.queryByText(SUCCESS_MESSAGE)).toBeNull();
    // 실패한 것도 남은 것도 끝까지 시도한다(차례 1·2·3).
    expect(server.retried).toEqual(['1', '2', '3']);
    await waitFor(() => expect(countCalls().length).toBeGreaterThan(before));
    // 실패한 1건은 아직 FAILED라 배너가 남고 버튼은 다시 누를 수 있다.
    await waitFor(() => expect(bannerOf(1)).toBeInTheDocument());
    expect(retryButton()).toBeEnabled();
  });

  it('전부 실패(500)해도 role="alert"로 알리고 버튼은 다시 활성이 된다', async () => {
    server.seed(2, ['error', 'error']);
    await renderBanner();
    await waitFor(() => bannerOf(2));

    fireEvent.click(retryButton());

    expect(await screen.findByRole('alert')).toHaveTextContent(FAILED_MESSAGE);
    await waitFor(() => expect(retryButton()).toBeEnabled());
  });

  it('retry가 401이면(refresh도 실패) 안내를 내지 않고 로그인으로 이동한다', async () => {
    server.seed(2, ['signed-out', 'ok']);
    await renderBanner();
    await waitFor(() => bannerOf(2));

    fireEvent.click(retryButton());

    await waitFor(() =>
      expect(location.visits.some((visit) => visit.startsWith('/admin/login'))).toBe(true),
    );
    await act(async () => {});
    expect(alertText()).toBe('');
    expect(screen.queryByText(SUCCESS_MESSAGE)).toBeNull();
    expect(screen.queryByText(FAILED_MESSAGE)).toBeNull();
  });
});

describe('중복 클릭 (규약 6)', () => {
  it('진행 중 다시 눌러도 요청이 중복되지 않는다(같은 id에 retry 1번, id 목록 조회 1벌)', async () => {
    server.seed(2);
    server.hold('1');
    await renderBanner();
    await waitFor(() => bannerOf(2));
    const button = retryButton();

    // 같은 틱의 연속 클릭 + 진행 표시가 뜬 뒤의 클릭 모두 막혀야 한다.
    act(() => {
      button.click();
      button.click();
    });
    await waitFor(() => expect(server.retried).toEqual(['1']));
    fireEvent.click(screen.getByRole('button', { name: RETRYING_TEXT }));
    await act(async () => {});
    await act(async () => server.release('1'));
    await screen.findByText(SUCCESS_MESSAGE);

    expect(server.retried).toEqual(['1', '2']);
    expect(bulkCalls()).toHaveLength(1);
  });
});

describe('60초 주기 조회·창 포커스 (규약 2)', () => {
  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
    });
  });

  it('마운트 때 한 번 조회하고 60초마다 다시 조회해 건수를 갱신한다', async () => {
    server.seed(1);
    await renderBanner();
    await settle();
    expect(countCalls()).toHaveLength(1);
    expect(bannerOf(1)).toBeInTheDocument();

    server.seed(2);
    await settle(POLL_MS - 1_000);
    expect(countCalls()).toHaveLength(1);

    await settle(1_000 + SETTLE_MS);
    expect(countCalls()).toHaveLength(2);
    expect(bannerOf(2)).toBeInTheDocument();

    server.seed(0);
    await settle(POLL_MS);
    expect(countCalls()).toHaveLength(3);
    expect(screen.queryByText(/캐시 갱신 실패/)).toBeNull();
  });

  it('창 포커스·탭 전환(visibilitychange)으로는 다시 조회하지 않는다', async () => {
    server.seed(1);
    await renderBanner();
    await settle();
    expect(countCalls()).toHaveLength(1);

    await act(async () => {
      window.dispatchEvent(new Event('blur'));
      window.dispatchEvent(new Event('focus'));
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await settle();

    expect(countCalls()).toHaveLength(1);
  });

  it('성공 안내는 5초 뒤에 지워진다(0건으로 배너가 사라진 뒤에도 그때까지는 남는다)', async () => {
    server.seed(1);
    await renderBanner();
    await settle();
    fireEvent.click(retryButton());
    await settle();

    expect(screen.getByText(SUCCESS_MESSAGE)).toBeInTheDocument();
    expect(screen.queryByText(/캐시 갱신 실패/)).toBeNull();

    await settle(SUCCESS_VISIBLE_MS - 1_000);
    expect(screen.getByText(SUCCESS_MESSAGE)).toBeInTheDocument();

    await settle(1_000 + SETTLE_MS);
    expect(screen.queryByText(SUCCESS_MESSAGE)).toBeNull();
  });
});

describe('독립 검증 ③ — 401 중단·언마운트·라이브 영역', () => {
  let consoleErrors: ReturnType<typeof vi.spyOn>;
  let consoleWarns: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
    });
    consoleErrors = vi.spyOn(console, 'error').mockImplementation(() => {});
    consoleWarns = vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    consoleErrors.mockRestore();
    consoleWarns.mockRestore();
  });

  it('재시도 도중 첫 id가 401이면 남은 id는 보내지 않고 성공·실패 안내도 없다', async () => {
    server.seed(3, ['signed-out', 'ok', 'ok']);
    await renderBanner();
    await settle();

    fireEvent.click(retryButton());
    await settle(200);

    expect(server.retried).toEqual(['1']);
    expect(alertText()).toBe('');
    expect(screen.queryByText(SUCCESS_MESSAGE)).toBeNull();
    expect(screen.queryByText(FAILED_MESSAGE)).toBeNull();
  });

  it('재시도 도중 가운데 id가 401이면 그 뒤 id는 보내지 않는다', async () => {
    server.seed(4, ['ok', 'signed-out', 'ok', 'ok']);
    await renderBanner();
    await settle();

    fireEvent.click(retryButton());
    await settle(200);

    expect(server.retried).toEqual(['1', '2']);
    expect(alertText()).toBe('');
    expect(screen.queryByText(SUCCESS_MESSAGE)).toBeNull();
  });

  it('재시도 진행 중 언마운트돼도 경고·오류가 없고 늦은 응답이 화면을 건드리지 않는다', async () => {
    server.seed(2);
    server.hold('1');
    const view = await renderBanner();
    await settle();
    fireEvent.click(retryButton());
    await settle();
    expect(server.retried).toEqual(['1']);

    view.unmount();
    await act(async () => server.release('1'));
    await settle(SUCCESS_VISIBLE_MS + POLL_MS);

    expect(consoleErrors).not.toHaveBeenCalled();
    expect(consoleWarns).not.toHaveBeenCalled();
    expect(screen.queryByText(/캐시 갱신 실패|재시도/)).toBeNull();
  });

  it('성공 안내가 떠 있는 동안 언마운트하면 타이머가 남지 않고 오류도 없다', async () => {
    server.seed(1);
    const view = await renderBanner();
    await settle();
    fireEvent.click(retryButton());
    await settle();
    expect(screen.getByText(SUCCESS_MESSAGE)).toBeInTheDocument();

    view.unmount();
    await settle(SUCCESS_VISIBLE_MS + SETTLE_MS);

    expect(consoleErrors).not.toHaveBeenCalled();
    expect(consoleWarns).not.toHaveBeenCalled();
    // 건수 조회 interval도 쿼리가 옵서버를 잃으면 멈춘다 — 60초가 지나도 조회가 늘지 않는다.
    const before = countCalls().length;
    await settle(POLL_MS * 2);
    expect(countCalls().length).toBe(before);
  });

  it('60초 재조회에서 건수가 같으면 배너 DOM을 건드리지 않아 스크린리더가 다시 읽지 않는다', async () => {
    server.seed(2);
    const view = await renderBanner();
    await settle();
    const status = bannerOf(2);
    const mutations: MutationRecord[] = [];
    const observer = new MutationObserver((records) => mutations.push(...records));
    observer.observe(view.container, { childList: true, subtree: true, characterData: true });

    await settle(POLL_MS + SETTLE_MS);
    await settle(POLL_MS);
    observer.disconnect();

    expect(countCalls().length).toBeGreaterThanOrEqual(3);
    expect(bannerOf(2)).toBe(status);
    expect(mutations).toEqual([]);
  });

  it('건수가 바뀌면 배너 문구만 갱신된다(같은 status 요소 안)', async () => {
    server.seed(3);
    await renderBanner();
    await settle();
    const status = bannerOf(3);

    server.seed(2);
    await settle(POLL_MS + SETTLE_MS);

    expect(bannerOf(2)).toBe(status);
  });

  it('실패 안내(alert)는 문서에 한 번만 있다', async () => {
    server.seed(2, ['error', 'ok']);
    await renderBanner();
    await settle();

    fireEvent.click(retryButton());
    await settle(200);

    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.getAllByText(FAILED_MESSAGE)).toHaveLength(1);
  });
});

describe('자체 검사 1 — 라이브 영역 구조·언마운트 시 재시도 중단', () => {
  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
    });
  });

  const LIVE = '[aria-live], [role="status"], [role="alert"]';

  it('라이브 영역은 중첩되지 않는다(배너·성공 안내·실패 안내 어느 상태에서도)', async () => {
    server.seed(2, ['error', 'ok']);
    const view = await renderBanner();
    await settle();
    const assertNotNested = (state: string) => {
      const nested = [...view.container.querySelectorAll(LIVE)].filter(
        (live) => live.parentElement?.closest(LIVE) != null,
      );
      expect(
        nested.map((live) => live.outerHTML.slice(0, 80)),
        state,
      ).toEqual([]);
    };

    assertNotNested('배너');
    fireEvent.click(retryButton());
    await settle(200);
    expect(alertText()).toBe(FAILED_MESSAGE);
    assertNotNested('실패 안내');

    server.seed(1);
    fireEvent.click(retryButton());
    await settle(200);
    expect(screen.getByText(SUCCESS_MESSAGE)).toBeInTheDocument();
    assertNotNested('성공 안내');
  });

  it('0건일 때도 role="status"와 role="alert"가 DOM에 있고 비어 있으며 보이는 요소가 없다', async () => {
    server.seed(0);
    await renderBanner();
    await settle();

    for (const live of [statusEl(), alertEl()]) {
      expect(live).not.toBeNull();
      expect(live.textContent).toBe('');
      expect(live.children).toHaveLength(0);
    }
    expect(screen.queryByRole('button', { name: '재시도' })).toBeNull();
  });

  it('0건에서 N건이 되어도 같은 status·alert 요소에 글자만 들어간다(요소 동일성)', async () => {
    server.seed(0);
    await renderBanner();
    await settle();
    const status = statusEl();
    const alert = alertEl();
    expect(status).not.toBeNull();
    expect(alert).not.toBeNull();

    server.seed(2);
    await settle(POLL_MS + SETTLE_MS);

    expect(statusEl()).toBe(status);
    expect(alertEl()).toBe(alert);
    expect(status).toHaveTextContent('캐시 갱신 실패 2건');
  });

  it('재시도 진행 중 언마운트하면 남은 id로 retry 요청을 더 보내지 않는다', async () => {
    server.seed(3);
    server.hold('1');
    const view = await renderBanner();
    await settle();
    fireEvent.click(retryButton());
    await settle();
    expect(server.retried).toEqual(['1']);

    view.unmount();
    await act(async () => server.release('1'));
    await settle(200);

    expect(server.retried).toEqual(['1']);
  });
});

describe('Codex r1 — 재조회 실패 시 배너 숨김 (규약 2 보충)', () => {
  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
    });
  });

  const expectBannerHidden = (state: string) => {
    expect(screen.queryByText(/캐시 갱신 실패/), `${state}: 배너 문구`).toBeNull();
    expect(screen.queryByRole('button', { name: /재시도/ }), `${state}: [재시도] 버튼`).toBeNull();
  };

  it.each([
    ['500', 'server-error'],
    ['401', 'signed-out'],
  ] as const)(
    '3건 표시 후 60초 재조회가 %s이면 문구·[재시도]를 숨기고(라이브 영역은 비어 남음), 다음 재조회가 성공하면 다시 보인다',
    async (_label, failure) => {
      server.seed(3);
      await renderBanner();
      await settle();
      expect(bannerOf(3)).toBeInTheDocument();
      const status = statusEl();
      const alert = alertEl();

      server.listFails = failure;
      await settle(POLL_MS + SETTLE_MS);
      expectBannerHidden('재조회 실패 뒤');
      expect(statusEl()).toBe(status);
      expect(alertEl()).toBe(alert);
      expect(status.textContent).toBe('');

      server.listFails = 'none';
      await settle(POLL_MS);
      expect(bannerOf(3)).toBeInTheDocument();
      expect(statusEl()).toBe(status);
      expect(screen.getByRole('button', { name: '재시도' })).toBeEnabled();
    },
  );

  it('재시도 진행 중 재조회가 실패해도 진행 표시("재시도 중…")는 유지된다', async () => {
    server.seed(2);
    server.hold('1');
    await renderBanner();
    await settle();
    fireEvent.click(retryButton());
    await settle();
    expect(server.retried).toEqual(['1']);

    server.listFails = 'server-error';
    await settle(POLL_MS + SETTLE_MS);

    expect(screen.getByRole('button', { name: RETRYING_TEXT })).toBeDisabled();

    await act(async () => server.release('1'));
    await settle(200);
    expect(server.retried).toEqual(['1', '2']);
  });
});

describe('M4-U9b 재시도 버튼 모양과 포커스 (규약 5·10·14)', () => {
  /** 배너를 <main> 안에 그린다(실제 AdminShell처럼). 성공해 배너가 사라지면 main에 포커스가 가야 한다. */
  async function renderBannerInMain() {
    const main = document.createElement('main');
    document.body.appendChild(main);
    const path = './RevalidateFailureBanner';
    const { RevalidateFailureBanner } = (await import(/* @vite-ignore */ path)) as {
      RevalidateFailureBanner: ComponentType;
    };
    render(
      <QueryClientProvider client={client}>
        <RevalidateFailureBanner />
      </QueryClientProvider>,
      { container: main },
    );
    return main;
  }

  afterEach(() => {
    document.querySelectorAll('main').forEach((main) => main.remove());
  });

  it('[재시도]는 secondary AdminButton이다(흰 바탕·border-strong·rounded-admin-control·최소 높이 44)', async () => {
    server.seed(1);
    await renderBanner();
    await waitFor(() => bannerOf(1));

    const className = retryButton().className;
    expect(className).toMatch(/\bbg-surface\b/);
    expect(className).toMatch(/\bborder-border-strong\b/);
    expect(className).toMatch(/\brounded-admin-control\b/);
    expect(className).toMatch(/\bmin-h-11\b/);
  });

  it('재시도가 모두 성공해 배너가 사라지면 main(tabindex=-1)에 포커스를 둔다', async () => {
    server.seed(1);
    const main = await renderBannerInMain();
    await waitFor(() => bannerOf(1));
    retryButton().focus();

    fireEvent.click(retryButton());

    await waitFor(() => expect(screen.queryByText(/캐시 갱신 실패/)).toBeNull());
    await waitFor(() => expect(main).toHaveFocus());
    expect(main).toHaveAttribute('tabindex', '-1');
  });

  it('재시도가 실패해 배너가 남으면 잠긴 동안 사라진 포커스를 [재시도]로 되돌린다', async () => {
    server.seed(1, ['error']);
    server.hold('1');
    await renderBannerInMain();
    await waitFor(() => bannerOf(1));
    retryButton().focus();

    fireEvent.click(retryButton());
    await screen.findByText(RETRYING_TEXT);
    // 브라우저는 잠긴(disabled) 버튼에서 포커스를 body로 보낸다. jsdom은 그러지 않으므로 같은 상태를 만든다.
    act(() => (document.activeElement as HTMLElement | null)?.blur());
    await act(async () => server.release('1'));

    await waitFor(() => expect(alertText()).toBe(FAILED_MESSAGE));
    await waitFor(() => expect(retryButton()).toHaveFocus());
  });

  it('잠긴 동안 사용자가 다른 곳으로 옮겼으면 빼앗지 않는다', async () => {
    server.seed(1, ['error']);
    server.hold('1');
    const main = await renderBannerInMain();
    const elsewhere = document.createElement('button');
    elsewhere.textContent = '다른 곳';
    main.appendChild(elsewhere);
    await waitFor(() => bannerOf(1));

    fireEvent.click(retryButton());
    await screen.findByText(RETRYING_TEXT);
    elsewhere.focus();
    await act(async () => server.release('1'));

    await waitFor(() => expect(alertText()).toBe(FAILED_MESSAGE));
    await act(async () => {});
    await act(async () => {});
    expect(elsewhere).toHaveFocus();
  });
});
