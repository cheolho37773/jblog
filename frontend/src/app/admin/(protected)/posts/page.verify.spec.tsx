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
import {
  chooseRowMenuItem,
  openRowMenu,
  rowMenuLabel,
} from '../../../../../test/admin/post-list-row-menu';
import { createQueryWrapper } from '../../../../../test/admin/render-admin';

/**
 * M4-U4 ③ 독립 검증: 메뉴를 연 채 목록이 바뀔 때, 삭제로 행이 사라진 뒤 화면, Tab 순서, 상태 글자.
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

type PageProps = { searchParams: Promise<Record<string, string>> };

async function loadListPage(): Promise<ComponentType<PageProps>> {
  const path = './page';
  const loaded = (await import(/* @vite-ignore */ path)) as { default?: ComponentType<PageProps> };
  if (!loaded.default) throw new Error('글 목록 페이지(default export)가 없다');
  return loaded.default;
}

// 행 데이터. 발행일 2026-11-30T16:30Z = KST 2026. 12. 1. 01:30
const DRAFT = summaryOf(adminPost({ id: 1, title: '초안 글', version: 2 }));
const PUBLISHED = summaryOf(
  adminPost({
    id: 2,
    title: '발행 글',
    state: 'PUBLISHED',
    version: 5,
    categoryId: 2,
    publishedAt: '2026-11-30T16:30:00.000Z',
  }),
);
const EDITING = summaryOf(
  adminPost({
    id: 3,
    title: '편집 중인 발행 글',
    state: 'PUBLISHED',
    version: 7,
    publishedAt: '2026-11-29T01:00:00.000Z',
  }),
  { hasDraft: true },
);
const SCHEDULED = summaryOf(
  adminPost({
    id: 4,
    title: '예약 글',
    state: 'SCHEDULED',
    version: 1,
    publishedAt: '2026-12-24T00:00:00.000Z',
  }),
);
const ROWS: AdminPostSummary[] = [DRAFT, PUBLISHED, EDITING, SCHEDULED];

const listCalls = () =>
  http.calls.filter((call) => call.method === 'GET' && call.path.split('?')[0] === LIST_PATH);
const queryOf = (call: RecordedCall) => new URL(call.path, ORIGIN).searchParams;
const lastListQuery = () => queryOf(listCalls().at(-1)!);

let rerenderPage: () => void = () => {};

/** 라우터 이동을 흉내 낸다: 쿼리를 바꾸고 페이지를 다시 그린다. */
function followRouter(href: unknown) {
  const url = new URL(String(href), ORIGIN);
  nav.pathname = url.pathname;
  nav.searchParams = new URLSearchParams(url.search);
  queueMicrotask(() => act(() => rerenderPage()));
}

let respond: (call: RecordedCall) => Response | Promise<Response>;

function respondWithRows(rows: AdminPostSummary[] = ROWS, totalItems = rows.length) {
  respond = (call) => {
    const path = call.path.split('?')[0];
    if (call.method === 'GET' && path === LIST_PATH) {
      return jsonResponse(200, listOf(rows, Number(queryOf(call).get('page') ?? 1), totalItems));
    }
    return errorResponse(500, 'UNPLANNED');
  };
}

async function renderList(query = '') {
  nav.searchParams = new URLSearchParams(query);
  const [ListPage, wrap] = await Promise.all([loadListPage(), createQueryWrapper()]);
  const element = (): ReactElement =>
    wrap(
      <Suspense fallback={null}>
        <ListPage searchParams={settledPromise(Object.fromEntries(nav.searchParams))} />
      </Suspense>,
    ) as ReactElement;
  // use(searchParams)로 읽는 구현도 그려지도록 async act로 그린다(renderSuspended).
  const view = await renderSuspended(element());
  rerenderPage = () => view.rerender(element());
  return view;
}

/** 제목 링크가 있는 표의 행. */
async function rowOf(title: string) {
  const link = await screen.findByRole('link', { name: title });
  const row = link.closest('tr') ?? link.closest('[role="row"]');
  if (!row) throw new Error(`${title} 행을 찾지 못했다`);
  return row as HTMLElement;
}

// Next 라우터(push·replace) 또는 브라우저 history(pushState·replaceState) 어느 쪽으로 URL을 바꿔도 같은 기록으로 모은다.
// 기록은 일어난 순서대로 한 목록에 쌓는다. 판정 13(범위 밖 page 보정, router.replace)이 먼저 일어나도 .at(-1)은 마지막 이동이다.
const navigations: string[] = [];

function recordAndFollow(href: unknown) {
  navigations.push(String(href));
  followRouter(href);
}

beforeEach(() => {
  http.reset();
  polyfillDialog();
  nav.pathname = '/admin/posts';
  nav.router.push.mockImplementation(recordAndFollow);
  nav.router.replace.mockImplementation(recordAndFollow);
  navigations.length = 0;
  for (const method of ['pushState', 'replaceState'] as const) {
    vi.spyOn(window.history, method).mockImplementation((_state, _title, url) => {
      if (url === undefined || url === null) return;
      recordAndFollow(url);
    });
  }
  respondWithRows();
  http.respondWith((call) => respond(call));
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('글 목록 틈 (M4-U4 ③)', () => {
  it('Tab 순서는 제목 링크 → "<제목> 편집" → "<제목> 작업 더 보기" 다음에 다음 행의 제목 링크다', async () => {
    await renderList();
    const first = await screen.findByRole('link', { name: DRAFT.title });
    first.focus();

    await userEvent.tab();
    expect(screen.getByRole('link', { name: `${DRAFT.title} 편집` })).toHaveFocus();
    await userEvent.tab();
    expect(screen.getByRole('button', { name: rowMenuLabel(DRAFT.title) })).toHaveFocus();
    await userEvent.tab();
    expect(screen.getByRole('link', { name: PUBLISHED.title })).toHaveFocus();
  });

  it('메뉴를 연 채 탭을 누르면 메뉴는 닫히고 그 탭의 조건으로 다시 조회한다', async () => {
    await renderList();
    const { menu } = await openRowMenu(DRAFT.title);

    await userEvent.click(screen.getByRole('tab', { name: '발행' }));

    await waitFor(() => expect(menu).not.toBeInTheDocument());
    await waitFor(() => expect(lastListQuery().get('status')).toBe('published'));
    expect(screen.queryByRole('menu')).toBeNull();
    expect(http.calls.filter((call) => call.method !== 'GET')).toEqual([]);
  });

  it('메뉴를 연 채 검색을 제출하면 메뉴는 닫히고 q로 조회한다', async () => {
    await renderList();
    await openRowMenu(DRAFT.title);

    const search = screen.getByRole('searchbox', { name: '제목 검색' });
    await userEvent.click(search);
    await userEvent.type(search, '초안{Enter}');

    await waitFor(() => expect(lastListQuery().get('q')).toBe('초안'));
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('삭제 성공으로 행이 사라지면 확인창·메뉴·오류 안내 없이 남은 행만 보인다', async () => {
    const remaining = ROWS.filter((row) => row.id !== DRAFT.id);
    let deleted = false;
    respond = (call) => {
      const path = call.path.split('?')[0];
      if (call.method === 'DELETE' && path === `${LIST_PATH}/${DRAFT.id}`) {
        deleted = true;
        return emptyResponse(204);
      }
      if (call.method === 'GET' && path === LIST_PATH) {
        const rows = deleted ? remaining : ROWS;
        return jsonResponse(200, listOf(rows, 1, rows.length));
      }
      return errorResponse(500, 'UNPLANNED');
    };
    await renderList();
    await rowOf(DRAFT.title);

    await chooseRowMenuItem(DRAFT.title, '삭제');
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: '확인' }));

    await waitFor(() => expect(screen.queryByRole('link', { name: DRAFT.title })).toBeNull());
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    for (const row of remaining) {
      expect(screen.getByRole('link', { name: row.title })).toBeInTheDocument();
    }
  });

  it('모든 행의 상태는 색이 아니라 글자로도 나온다(초안·발행·예약, 작업본이 있으면 "편집 중"도)', async () => {
    await renderList();
    const expected: Array<[AdminPostSummary, string[]]> = [
      [DRAFT, ['초안']],
      [PUBLISHED, ['발행']],
      [EDITING, ['발행', '편집 중']],
      [SCHEDULED, ['예약']],
    ];
    for (const [post, labels] of expected) {
      const row = await rowOf(post.title);
      const statusCell = within(row).getAllByRole('cell')[1]!;
      for (const label of labels) expect(within(statusCell).getByText(label)).toBeInTheDocument();
    }
  });
});
