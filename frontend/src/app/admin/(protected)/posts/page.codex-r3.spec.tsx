import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Suspense, type ComponentType, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  emptyResponse,
  errorResponse,
  installHttpMock,
  jsonResponse,
  polyfillDialog,
  type RecordedCall,
} from '../../../../../test/admin/browser-mocks';
import {
  adminPost,
  listOf,
  renderSuspended,
  settledPromise,
  summaryOf,
  type AdminPostSummary,
} from '../../../../../test/admin/post-editor-harness';
import { createQueryWrapper } from '../../../../../test/admin/render-admin';

/**
 * M3-11 Codex r3 회귀 테스트 (docs/reviews/M3-11/r3.codex.md 지적 2, 지시서 오케스트레이터 판정 13).
 * 목록 응답의 page가 totalPages보다 크고 totalPages ≥ 1이면 URL page를 totalPages로 바꾸고(router.replace, 다른 쿼리 유지)
 * 다시 조회한다. 이때 "글이 없습니다"를 보이지 않는다. totalItems = 0이면 지금처럼 빈 상태로 둔다.
 * 행 삭제·발행·비공개로 마지막 행이 빠진 경우와 처음부터 큰 page로 들어온 경우 모두 같다.
 * 목록은 상태를 가진 가짜 API(20개씩, 상태 탭 필터, 행 액션이 실제로 목록을 바꿈)로 흉내 낸다.
 * URL 쿼리·라우터 흉내는 page.spec.tsx와 같다. page=1은 주소에 쓰지 않을 수 있어 "없음 또는 1"을 인정한다.
 */

const http = installHttpMock();

const nav = vi.hoisted(() => ({
  router: {
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
    prefetch: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
  },
  pathname: '/admin/posts',
  searchParams: new URLSearchParams(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => nav.router,
  usePathname: () => nav.pathname,
  useSearchParams: () => nav.searchParams,
  redirect: vi.fn(),
}));

const LIST_PATH = '/api/admin/posts';
const ORIGIN = 'http://localhost:3000';
const PAGE_SIZE = 20;
const EMPTY_TEXT = /글이 없습니다/;

type PageProps = { searchParams: Promise<Record<string, string>> };

async function loadListPage(): Promise<ComponentType<PageProps>> {
  const loaded = (await import('./page')) as { default: ComponentType<PageProps> };
  return loaded.default;
}

type State = 'DRAFT' | 'PUBLISHED';

/** 상태를 가진 가짜 목록: 행 액션이 실제로 행을 지우거나 상태를 바꾼다. */
class FakeList {
  rows: AdminPostSummary[];

  constructor(count: number, state: State) {
    this.rows = Array.from({ length: count }, (_, index) => rowOf(index + 1, state));
  }

  private filtered(status: string) {
    if (status === 'draft') return this.rows.filter((row) => row.state === 'DRAFT');
    if (status === 'published') return this.rows.filter((row) => row.state === 'PUBLISHED');
    return this.rows;
  }

  handle(call: RecordedCall): Response {
    const url = new URL(call.path, ORIGIN);
    if (call.method === 'GET' && url.pathname === LIST_PATH) {
      const page = Number(url.searchParams.get('page') ?? 1);
      const matching = this.filtered(url.searchParams.get('status') ?? 'all');
      const items = matching.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
      return jsonResponse(200, listOf(items, page, matching.length));
    }
    const match = /^\/api\/admin\/posts\/(\d+)(\/publish|\/unpublish)?$/.exec(url.pathname);
    if (!match) return errorResponse(500, 'UNPLANNED');
    const id = Number(match[1]);
    if (call.method === 'DELETE') {
      this.rows = this.rows.filter((row) => row.id !== id);
      return emptyResponse(204);
    }
    const nextState: State = match[2] === '/publish' ? 'PUBLISHED' : 'DRAFT';
    this.rows = this.rows.map((row) => (row.id === id ? rowOf(id, nextState) : row));
    return jsonResponse(200, { post: adminPost({ id, state: nextState }), draft: null });
  }
}

function rowOf(id: number, state: State): AdminPostSummary {
  return summaryOf(
    adminPost({
      id,
      title: `글 ${id}`,
      state,
      version: 1,
      publishedAt: state === 'PUBLISHED' ? '2026-11-30T16:30:00.000Z' : null,
    }),
  );
}

let fake: FakeList;
let rerenderPage: () => void = () => {};

function followRouter(href: unknown) {
  const url = new URL(String(href), ORIGIN);
  nav.pathname = url.pathname;
  nav.searchParams = new URLSearchParams(url.search);
  queueMicrotask(() => act(() => rerenderPage()));
}

const historyReplaced: string[] = [];
/** 주소를 "교체"한 기록(router.replace·history.replaceState). 판정 13은 replace다. */
const replacedUrls = () =>
  [...nav.router.replace.mock.calls.map(([href]) => String(href)), ...historyReplaced].map(
    (href) => new URL(href, ORIGIN),
  );

const listCalls = () =>
  http.calls.filter((call) => call.method === 'GET' && call.path.split('?')[0] === LIST_PATH);
const lastListQuery = () => new URL(listCalls().at(-1)!.path, ORIGIN).searchParams;
const isFirstPage = (params: URLSearchParams) => [null, '1'].includes(params.get('page'));

/** "글이 없습니다"가 한 번이라도 화면에 나왔는지 기록한다(잠깐 나왔다 사라져도 잡는다). */
function watchEmptyState(): () => boolean {
  let seen = false;
  const check = () => {
    if (EMPTY_TEXT.test(document.body.textContent ?? '')) seen = true;
  };
  const observer = new MutationObserver(check);
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  return () => {
    check();
    observer.disconnect();
    return seen;
  };
}

async function renderList(query: string) {
  nav.searchParams = new URLSearchParams(query);
  const [ListPage, wrap] = await Promise.all([loadListPage(), createQueryWrapper()]);
  const element = (): ReactElement =>
    wrap(
      <Suspense fallback={null}>
        <ListPage searchParams={settledPromise(Object.fromEntries(nav.searchParams))} />
      </Suspense>,
    ) as ReactElement;
  const view = await renderSuspended(element());
  rerenderPage = () => view.rerender(element());
  return view;
}

async function actOnRow(title: string, action: string) {
  const link = await screen.findByRole('link', { name: title });
  const row = (link.closest('tr') ?? link.closest('[role="row"]')) as HTMLElement;
  await userEvent.click(within(row).getByRole('button', { name: action }));
  const dialog = await screen.findByRole('dialog');
  const listsBefore = listCalls().length;
  await userEvent.click(within(dialog).getByRole('button', { name: '확인' }));
  // 행 액션이 실제로 나갔고 목록을 다시 조회했다(여기까지는 지금 구현도 통과한다).
  await waitFor(() => expect(http.calls.some((call) => call.method !== 'GET')).toBe(true));
  await waitFor(() => expect(listCalls().length).toBeGreaterThan(listsBefore));
}

beforeEach(() => {
  http.reset();
  polyfillDialog();
  nav.pathname = '/admin/posts';
  nav.router.push.mockReset();
  nav.router.replace.mockReset();
  nav.router.push.mockImplementation(followRouter);
  nav.router.replace.mockImplementation(followRouter);
  historyReplaced.length = 0;
  vi.spyOn(window.history, 'replaceState').mockImplementation((_state, _title, url) => {
    if (url === undefined || url === null) return;
    historyReplaced.push(String(url));
    followRouter(url);
  });
  vi.spyOn(window.history, 'pushState').mockImplementation((_state, _title, url) => {
    if (url === undefined || url === null) return;
    followRouter(url);
  });
  http.respondWith((call) => fake.handle(call));
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('판정 13: 마지막 행이 빠져 현재 page가 범위를 벗어나면 마지막 페이지로 바꾼다', () => {
  it('2페이지의 유일한 행 삭제 → page=2·items=[]·totalPages=1 → URL page=1(다른 쿼리 유지)로 바꿔 다시 조회하고 행을 보인다', async () => {
    fake = new FakeList(21, 'DRAFT');
    await renderList('status=draft&q=%EA%B8%80&page=2');
    await screen.findByRole('link', { name: '글 21' });
    const emptySeen = watchEmptyState();

    await actOnRow('글 21', '삭제');

    await waitFor(() => expect(replacedUrls()).not.toEqual([]));
    const replaced = replacedUrls().at(-1)!.searchParams;
    expect(isFirstPage(replaced)).toBe(true);
    expect(replaced.get('status')).toBe('draft');
    expect(replaced.get('q')).toBe('글');
    await waitFor(() => expect(isFirstPage(lastListQuery())).toBe(true));
    expect(await screen.findByRole('link', { name: '글 1' })).toBeInTheDocument();
    expect(emptySeen()).toBe(false);
  });

  it.each([
    { tab: 'draft', state: 'DRAFT' as const, action: '발행' },
    { tab: 'published', state: 'PUBLISHED' as const, action: '비공개' },
  ])(
    '상태 탭 $tab 2페이지의 유일한 행을 "$action" → 탭에서 빠짐 → page=1로 바꿔 다시 조회한다',
    async ({ tab, state, action }) => {
      fake = new FakeList(21, state);
      await renderList(`status=${tab}&page=2`);
      await screen.findByRole('link', { name: '글 21' });
      const emptySeen = watchEmptyState();

      await actOnRow('글 21', action);

      await waitFor(() => expect(replacedUrls()).not.toEqual([]));
      const replaced = replacedUrls().at(-1)!.searchParams;
      expect(isFirstPage(replaced)).toBe(true);
      expect(replaced.get('status')).toBe(tab);
      expect(await screen.findByRole('link', { name: '글 1' })).toBeInTheDocument();
      expect(emptySeen()).toBe(false);
    },
  );

  it('처음부터 큰 page(5)로 들어오면 마지막 페이지(2)로 바꿔 다시 조회한다', async () => {
    fake = new FakeList(25, 'DRAFT');
    const emptySeen = watchEmptyState();
    await renderList('status=all&page=5');

    await waitFor(() => expect(replacedUrls()).not.toEqual([]));
    const replaced = replacedUrls().at(-1)!.searchParams;
    expect(replaced.get('page')).toBe('2');
    expect(replaced.get('status') ?? 'all').toBe('all');
    await waitFor(() => expect(lastListQuery().get('page')).toBe('2'));
    expect(await screen.findByRole('link', { name: '글 21' })).toBeInTheDocument();
    expect(emptySeen()).toBe(false);
  });

  it('totalItems = 0이면 page를 바꾸지 않고 빈 상태를 보인다', async () => {
    fake = new FakeList(0, 'DRAFT');
    await renderList('status=draft&page=3');

    expect(await screen.findByText(EMPTY_TEXT)).toBeInTheDocument();
    expect(replacedUrls()).toEqual([]);
    expect(nav.router.push).not.toHaveBeenCalled();
  });
});
