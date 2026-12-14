import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Suspense, type ComponentType, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  bodyJsonOf,
  emptyResponse,
  errorResponse,
  hasCsrfHeader,
  installHttpMock,
  jsonResponse,
  pendingForever,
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
 * M3-11 ① 선작성: 글 목록 /admin/posts (지시서 동작 규약 2·2-a, 프론트 §7.2).
 * - GET /api/admin/posts(status·q·page, 20개씩). 탭 5개·제목 검색(300ms debounce 또는 제출)·페이지 이동.
 *   탭·검색어·페이지는 URL 쿼리(status·q·page)에 담는다(새로고침·뒤로 가기 유지).
 * - 열: 제목(편집 링크), 상태 배지(+ hasDraft면 "편집 중"), 카테고리, 발행일(없으면 -), 수정일(ko-KR·Asia/Seoul).
 * - 행 액션: 편집·미리보기(새 탭)·발행 토글·삭제. 성공·실패 뒤 목록 다시 조회, 실패는 role="alert"(재시도 없음).
 * 쿼리는 useSearchParams와 page props(searchParams, 이미 풀린 Promise) 둘 다로 준다. 라우터 이동(push·replace)과
 * history.pushState·replaceState는 쿼리를 바꾼 뒤 페이지를 다시 그린다.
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
const DEBOUNCE_MS = 300;
const TABS = [
  ['전체', 'all'],
  ['발행', 'published'],
  ['초안', 'draft'],
  ['예약', 'scheduled'],
  ['편집 중', 'editing'],
] as const;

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
const navigatedQueries = () => navigations.map((href) => new URL(href, ORIGIN));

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

describe('목록 조회와 표', () => {
  it('h1이 있고 GET /api/admin/posts 를 adminApi로(쿠키 포함) 부른다', async () => {
    await renderList();

    await rowOf(DRAFT.title);
    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument();
    const [call] = listCalls();
    expect(call?.credentials).toBe('include');
    expect(hasCsrfHeader(call!)).toBe(true);
    const size = queryOf(call!).get('size');
    expect(size === null || size === '20').toBe(true);
  });

  it('API 순서 그대로 행을 그리고 제목은 편집 링크다', async () => {
    await renderList();
    await rowOf(DRAFT.title);

    const titles = ROWS.map((row) => screen.getByRole('link', { name: row.title }));
    titles.forEach((link, index) => {
      expect(link).toHaveAttribute('href', `/admin/posts/${ROWS[index]!.id}`);
      if (index > 0) {
        expect(
          titles[index - 1]!.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy();
      }
    });
  });

  it('상태 배지: 초안·발행·예약, hasDraft면 "편집 중" 배지를 더한다', async () => {
    await renderList();

    expect(within(await rowOf(DRAFT.title)).getByText('초안')).toBeInTheDocument();
    expect(within(await rowOf(PUBLISHED.title)).getByText('발행')).toBeInTheDocument();
    expect(within(await rowOf(PUBLISHED.title)).queryByText('편집 중')).toBeNull();
    const editing = await rowOf(EDITING.title);
    expect(within(editing).getByText('발행')).toBeInTheDocument();
    expect(within(editing).getByText('편집 중')).toBeInTheDocument();
    expect(within(await rowOf(SCHEDULED.title)).getByText('예약')).toBeInTheDocument();
  });

  it('카테고리 이름, 발행일(KST, 없으면 "-"), 수정일을 보인다', async () => {
    await renderList();

    const published = await rowOf(PUBLISHED.title);
    expect(within(published).getByText('프론트엔드')).toBeInTheDocument();
    expect(published.textContent).toMatch(/2026\. 12\. 1\./);
    const draft = await rowOf(DRAFT.title);
    expect(within(draft).getByText('-', { exact: true })).toBeInTheDocument();
    // 수정일 2026-12-01T00:00Z = KST 2026. 12. 1. 09:00
    expect(draft.textContent).toMatch(/2026\. 12\. 1\./);
  });

  it('"새 글" 링크는 /admin/posts/new 다', async () => {
    await renderList();

    expect(await screen.findByRole('link', { name: '새 글' })).toHaveAttribute(
      'href',
      '/admin/posts/new',
    );
  });

  it('결과가 없으면 빈 상태 문구를 보이고 행이 없다', async () => {
    respondWithRows([]);
    await renderList();

    await waitFor(() => expect(listCalls()).toHaveLength(1));
    expect(await screen.findByText(/없습니다|없어요|없음/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: '편집' })).toBeNull();
  });

  it('불러오는 중에는 상태를 알리고(aria-live·role=status·aria-busy) 오류는 없다', async () => {
    respond = () => pendingForever();
    const { container } = await renderList();

    await waitFor(() => expect(listCalls()).toHaveLength(1));
    expect(
      container.querySelector('[aria-live], [role="status"], [aria-busy="true"]'),
    ).not.toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('조회 실패는 role="alert"로 알린다', async () => {
    respond = () => errorResponse(500, 'INTERNAL_ERROR');
    await renderList();

    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });
});

describe('탭·검색·페이지와 URL 쿼리', () => {
  it('탭 5개가 tablist 안에 있고 기본은 "전체"(status 없음 또는 all)다', async () => {
    await renderList();
    await rowOf(DRAFT.title);

    const tablist = screen.getByRole('tablist');
    expect(
      within(tablist)
        .getAllByRole('tab')
        .map((tab) => tab.textContent?.trim()),
    ).toEqual(TABS.map(([name]) => name));
    expect(within(tablist).getByRole('tab', { name: '전체' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect([null, 'all']).toContain(lastListQuery().get('status'));
  });

  it.each(TABS.slice(1))('"%s" 탭 → URL·API status=%s, 페이지는 처음으로', async (name, status) => {
    await renderList('page=2');
    await rowOf(DRAFT.title);

    await userEvent.click(screen.getByRole('tab', { name }));

    await waitFor(() => expect(lastListQuery().get('status')).toBe(status));
    const target = navigatedQueries().at(-1)!;
    expect(target.pathname).toBe('/admin/posts');
    expect(target.searchParams.get('status')).toBe(status);
    expect([null, '1']).toContain(target.searchParams.get('page'));
    expect([null, '1']).toContain(lastListQuery().get('page'));
    await waitFor(() =>
      expect(screen.getByRole('tab', { name })).toHaveAttribute('aria-selected', 'true'),
    );
  });

  it('URL 쿼리(status·q·page)로 처음 열면 같은 조건으로 조회하고 탭·검색어를 맞춘다(새로고침·뒤로 가기)', async () => {
    await renderList('status=editing&q=%EC%BA%90%EC%8B%9C&page=2');

    await waitFor(() => expect(listCalls().length).toBeGreaterThan(0));
    const query = queryOf(listCalls()[0]!);
    expect(query.get('status')).toBe('editing');
    expect(query.get('q')).toBe('캐시');
    expect(query.get('page')).toBe('2');
    expect(await screen.findByRole('tab', { name: '편집 중' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByLabelText('제목 검색')).toHaveValue('캐시');
  });

  it('제목 검색은 제출(Enter)하면 바로 q로 조회하고 URL에 담는다', async () => {
    await renderList();
    await rowOf(DRAFT.title);

    await userEvent.type(screen.getByLabelText('제목 검색'), '캐시{Enter}');

    await waitFor(() => expect(lastListQuery().get('q')).toBe('캐시'));
    expect(navigatedQueries().at(-1)!.searchParams.get('q')).toBe('캐시');
  });

  it('제목 검색은 입력 뒤 300ms debounce로 조회한다(그 전에는 조회하지 않음)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await renderList();
    await rowOf(DRAFT.title);
    const before = listCalls().length;
    const actor = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });

    await actor.type(screen.getByLabelText('제목 검색'), '디바운스');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(DEBOUNCE_MS - 150);
    });
    expect(
      listCalls()
        .slice(before)
        .some((call) => queryOf(call).get('q') === '디바운스'),
    ).toBe(false);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    await waitFor(() => expect(lastListQuery().get('q')).toBe('디바운스'));
    const partial = listCalls()
      .slice(before)
      .map((call) => queryOf(call).get('q'))
      .filter((q) => q !== null && q !== '디바운스');
    expect(partial).toEqual([]);
  });

  it('20개 넘으면 다음 페이지로 이동하고 URL·API에 page=2가 실린다', async () => {
    respondWithRows(ROWS, 45);
    await renderList();
    await rowOf(DRAFT.title);

    const next = screen
      .getAllByRole('link')
      .concat(screen.getAllByRole('button'))
      .find(
        (element) =>
          /^(2|다음.*)$/.test(element.textContent?.trim() ?? '') ||
          /다음/.test(element.getAttribute('aria-label') ?? ''),
      );
    expect(next, '다음 페이지(또는 2페이지) 컨트롤').toBeDefined();
    await userEvent.click(next!);

    await waitFor(() => expect(lastListQuery().get('page')).toBe('2'));
    expect(navigatedQueries().at(-1)!.searchParams.get('page')).toBe('2');
  });
});

describe('행 액션 (규약 2-a)', () => {
  function respondToAction(method: string, path: string, reply: (call: RecordedCall) => Response) {
    const listReply = respond;
    respond = (call) =>
      call.method === method && call.path.split('?')[0] === path ? reply(call) : listReply(call);
  }

  const actionCalls = (method: string, path: string) =>
    http.calls.filter((call) => call.method === method && call.path.split('?')[0] === path);

  async function clickInRow(title: string, name: string) {
    const row = await rowOf(title);
    await userEvent.click(within(row).getByRole('button', { name }));
    return screen.findByRole('dialog');
  }

  async function confirm(dialog: HTMLElement) {
    await userEvent.click(within(dialog).getByRole('button', { name: '확인' }));
  }

  it('편집은 /admin/posts/{id} 링크, 미리보기는 /admin/preview/{id} 새 탭 링크다', async () => {
    await renderList();

    const row = await rowOf(PUBLISHED.title);
    expect(within(row).getByRole('link', { name: '편집' })).toHaveAttribute(
      'href',
      `/admin/posts/${PUBLISHED.id}`,
    );
    const preview = within(row).getByRole('link', { name: '미리보기' });
    expect(preview).toHaveAttribute('href', `/admin/preview/${PUBLISHED.id}`);
    expect(preview).toHaveAttribute('target', '_blank');
  });

  it('초안 "발행" → 확인창 → POST .../publish { expectedVersion } → 목록을 다시 조회한다', async () => {
    respondToAction('POST', `${LIST_PATH}/${DRAFT.id}/publish`, () =>
      jsonResponse(200, { post: adminPost({ id: DRAFT.id, state: 'PUBLISHED' }), draft: null }),
    );
    await renderList();
    await rowOf(DRAFT.title);
    const listsBefore = listCalls().length;

    const dialog = await clickInRow(DRAFT.title, '발행');
    await confirm(dialog);

    await waitFor(() =>
      expect(actionCalls('POST', `${LIST_PATH}/${DRAFT.id}/publish`)).toHaveLength(1),
    );
    const [publish] = actionCalls('POST', `${LIST_PATH}/${DRAFT.id}/publish`);
    expect(bodyJsonOf(publish!)).toEqual({ expectedVersion: DRAFT.version });
    expect(hasCsrfHeader(publish!)).toBe(true);
    await waitFor(() => expect(listCalls().length).toBeGreaterThan(listsBefore));
  });

  it.each([
    ['발행 글', PUBLISHED],
    ['예약 글', SCHEDULED],
  ])(
    '%s(작업본 없음) "비공개" → 확인창 → POST .../unpublish { expectedVersion }',
    async (_name, row) => {
      respondToAction('POST', `${LIST_PATH}/${row.id}/unpublish`, () =>
        jsonResponse(200, { post: adminPost({ id: row.id }), draft: null }),
      );
      await renderList();
      await rowOf(row.title);
      const listsBefore = listCalls().length;

      const dialog = await clickInRow(row.title, '비공개');
      await confirm(dialog);

      await waitFor(() =>
        expect(actionCalls('POST', `${LIST_PATH}/${row.id}/unpublish`)).toHaveLength(1),
      );
      expect(bodyJsonOf(actionCalls('POST', `${LIST_PATH}/${row.id}/unpublish`)[0]!)).toEqual({
        expectedVersion: row.version,
      });
      await waitFor(() => expect(listCalls().length).toBeGreaterThan(listsBefore));
    },
  );

  // M3-12b2에서 규약이 바뀌었다: 작업본이 있는 글에도 "비공개"를 보이고, 누르면 합침·버림 선택 확인창이 열린다
  // (요청·선택 흐름은 components/PostList.unpublish.spec.tsx).
  it('작업본이 있는 발행 글에도 "비공개" 동작이 있다(M3-12b2)', async () => {
    await renderList();

    const row = await rowOf(EDITING.title);
    expect(within(row).getByRole('button', { name: '비공개' })).toBeInTheDocument();
  });

  it('초안에는 "비공개"가, 발행 글에는 "발행"이 없다', async () => {
    await renderList();

    expect(within(await rowOf(DRAFT.title)).queryByRole('button', { name: '비공개' })).toBeNull();
    expect(within(await rowOf(PUBLISHED.title)).queryByRole('button', { name: '발행' })).toBeNull();
  });

  it('"삭제" → "되돌릴 수 없습니다" 확인창 → DELETE .../{id}?expectedVersion= → 목록을 다시 조회한다', async () => {
    respondToAction('DELETE', `${LIST_PATH}/${DRAFT.id}`, () => emptyResponse(204));
    await renderList();
    await rowOf(DRAFT.title);
    const listsBefore = listCalls().length;

    const dialog = await clickInRow(DRAFT.title, '삭제');
    expect(dialog.textContent).toContain('되돌릴 수 없습니다');
    await confirm(dialog);

    await waitFor(() => expect(actionCalls('DELETE', `${LIST_PATH}/${DRAFT.id}`)).toHaveLength(1));
    const [remove] = actionCalls('DELETE', `${LIST_PATH}/${DRAFT.id}`);
    expect(queryOf(remove!).get('expectedVersion')).toBe(String(DRAFT.version));
    expect(hasCsrfHeader(remove!)).toBe(true);
    await waitFor(() => expect(listCalls().length).toBeGreaterThan(listsBefore));
  });

  it('확인창에서 "취소"하면 요청을 보내지 않는다', async () => {
    await renderList();
    await rowOf(DRAFT.title);

    const dialog = await clickInRow(DRAFT.title, '삭제');
    await userEvent.click(within(dialog).getByRole('button', { name: '취소' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(http.calls.filter((call) => call.method !== 'GET')).toEqual([]);
  });

  it.each([
    {
      name: '삭제 409',
      method: 'DELETE',
      path: `${LIST_PATH}/${DRAFT.id}`,
      button: '삭제',
      status: 409,
      code: 'VERSION_CONFLICT',
    },
    {
      name: '발행 404',
      method: 'POST',
      path: `${LIST_PATH}/${DRAFT.id}/publish`,
      button: '발행',
      status: 404,
      code: 'POST_NOT_FOUND',
    },
  ])(
    '$name → role="alert"로 알리고 목록을 다시 조회하며 자동 재시도하지 않는다',
    async ({ method, path, button, status, code }) => {
      respondToAction(method, path, () => errorResponse(status, code));
      await renderList();
      await rowOf(DRAFT.title);
      const listsBefore = listCalls().length;

      const dialog = await clickInRow(DRAFT.title, button);
      await confirm(dialog);

      expect(await screen.findByRole('alert')).toBeInTheDocument();
      await waitFor(() => expect(listCalls().length).toBeGreaterThan(listsBefore));
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(actionCalls(method, path)).toHaveLength(1);
    },
  );
});
