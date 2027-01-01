import { act, render, screen, waitFor, within } from '@testing-library/react';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RevalidateFailureBanner } from '@/components/admin/RevalidateFailureBanner';
import {
  errorResponse,
  emptyResponse,
  installHttpMock,
  jsonResponse,
  mockLocation,
  pendingForever,
  type HttpMock,
  type LocationMock,
  type RecordedCall,
} from '../../../../test/admin/browser-mocks';
import {
  adminPost,
  listOf,
  summaryOf,
  type AdminPostSummary,
} from '../../../../test/admin/post-editor-harness';
import { createQueryWrapper } from '../../../../test/admin/render-admin';

/**
 * M5-04: 관리자 첫 화면 /admin = 대시보드 (지시서 규약 3~8).
 * 글은 GET /api/admin/posts(status별), 반영 상태는 GET /api/admin/revalidate/events(status별)를 흉내 낸다.
 */

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/admin',
  useSearchParams: () => new URLSearchParams(),
  redirect: vi.fn(),
}));

const POSTS = '/api/admin/posts';
const EVENTS = '/api/admin/revalidate/events';
const ORIGIN = 'http://localhost:3000';
// 2027-01-01 12:00 (한국)
const NOW = new Date('2027-01-01T03:00:00.000Z');

type Status = 'all' | 'published' | 'draft' | 'scheduled' | 'editing';
type EventStatus = 'PENDING' | 'DONE' | 'FAILED';
type Reply = (page: number) => Response | Promise<Response>;

const draft = (id: number, updatedAt: string) =>
  summaryOf(adminPost({ id, title: `초안 ${id}`, updatedAt }));
const editing = (id: number, updatedAt: string, draftUpdatedAt: string) =>
  summaryOf(adminPost({ id, title: `편집 ${id}`, state: 'PUBLISHED', updatedAt }), {
    hasDraft: true,
    draftUpdatedAt,
  });
const scheduled = (id: number, publishedAt: string) =>
  summaryOf(adminPost({ id, title: `예약 ${id}`, state: 'SCHEDULED', publishedAt }));

const http: HttpMock = installHttpMock();
let location: LocationMock;
let posts: Record<Status, Reply>;
let events: Record<EventStatus, Reply>;

const rows = (items: AdminPostSummary[], total = items.length): Reply => {
  return () => jsonResponse(200, listOf(items, 1, total));
};
const eventPage = (total: number, processedAt: string | null = null): Reply => {
  const items = total
    ? [
        {
          id: '1',
          tags: [],
          reason: 'post.publish',
          status: 'DONE',
          attempts: 1,
          lastError: null,
          nextAttemptAt: '2026-12-30T00:00:00.000Z',
          createdAt: '2026-12-30T00:00:00.000Z',
          processedAt,
        },
      ]
    : [];
  return () => jsonResponse(200, { items, page: 1, size: 1, totalItems: total, totalPages: total });
};
/** 여러 쪽으로 나뉜 응답. pages[0]이 첫 쪽이다. */
const paged = (pages: unknown[][]): Reply => {
  return (page) =>
    jsonResponse(200, {
      items: pages[page - 1] ?? [],
      page,
      size: 50,
      totalItems: pages.flat().length,
      totalPages: pages.length,
    });
};
const doneEvent = (id: string, processedAt: string) => ({
  id,
  tags: [],
  reason: 'post.publish',
  status: 'DONE',
  attempts: 1,
  lastError: null,
  nextAttemptAt: processedAt,
  createdAt: '2026-12-25T00:00:00.000Z',
  processedAt,
});
const fail: Reply = () => errorResponse(500, 'INTERNAL_ERROR');

const queryOf = (call: RecordedCall) => new URL(call.path, ORIGIN).searchParams;
const pathOf = (call: RecordedCall) => call.path.split('?')[0];

function respond(call: RecordedCall): Response | Promise<Response> {
  const status = queryOf(call).get('status') ?? 'all';
  const page = Number(queryOf(call).get('page') ?? 1);
  if (call.method === 'GET' && pathOf(call) === POSTS) return posts[status as Status](page);
  if (call.method === 'GET' && pathOf(call) === EVENTS) return events[status as EventStatus](page);
  if (call.method === 'POST' && call.path.endsWith('/retry')) return emptyResponse(204);
  return errorResponse(500, 'UNPLANNED');
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  vi.setSystemTime(NOW);
  http.reset();
  http.respondWith(respond);
  location = mockLocation('/admin');
  posts = {
    all: rows([], 24),
    published: rows([], 17),
    draft: rows([draft(1, '2026-12-30T14:40:00.000Z')], 5),
    scheduled: rows([scheduled(20, '2027-01-04T00:00:00.000Z')], 2),
    editing: rows([editing(10, '2026-09-01T00:00:00.000Z', '2026-12-31T14:40:00.000Z')], 1),
  };
  events = { PENDING: eventPage(0), FAILED: eventPage(0), DONE: eventPage(0) };
});

afterEach(() => {
  vi.useRealTimers();
  location.restore();
});

async function renderDashboard({ withBanner = false } = {}) {
  const path = './page';
  const { default: Page } = (await import(/* @vite-ignore */ path)) as { default: ComponentType };
  const wrap = await createQueryWrapper();
  return render(
    <>
      {wrap(
        <>
          {withBanner && <RevalidateFailureBanner />}
          <Page />
        </>,
      )}
    </>,
  );
}

const card = async (name: string) =>
  (await screen.findByRole('heading', { level: 2, name })).closest('section') as HTMLElement;
const editHref = (id: number) => `/admin/posts/${id}`;

describe('제목 줄과 글 수', () => {
  it('h1 "대시보드"와 [새 글] 링크가 있다', async () => {
    await renderDashboard();

    expect(screen.getByRole('heading', { level: 1, name: '대시보드' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '새 글' })).toHaveAttribute('href', '/admin/posts/new');
  });

  it('다섯 가지 수를 순서대로 보이고 글 목록의 그 탭으로 이동한다', async () => {
    await renderDashboard();
    const list = screen.getByRole('list', { name: '글 수' });
    await within(list).findByRole('link', { name: '전체 24' });
    await within(list).findByRole('link', { name: '편집 중 1' });

    const links = within(list).getAllByRole('link');
    expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      ['전체 24', '/admin/posts'],
      ['발행 17', '/admin/posts?status=published'],
      ['초안 5', '/admin/posts?status=draft'],
      ['예약 2', '/admin/posts?status=scheduled'],
      ['편집 중 1', '/admin/posts?status=editing'],
    ]);
  });

  it('한 가지만 실패하면 그 칸만 비우고 나머지 수와 이동은 그대로다', async () => {
    posts.published = fail;
    await renderDashboard();

    expect(await screen.findByText('일부 글 수를 불러오지 못했습니다.')).toHaveAttribute(
      'role',
      'alert',
    );
    const list = screen.getByRole('list', { name: '글 수' });
    expect(within(list).getByRole('link', { name: '전체 24' })).toBeInTheDocument();
    expect(within(list).getByRole('link', { name: /^발행/ })).toHaveTextContent('–');
  });
});

describe('이어 쓸 글', () => {
  it('초안과 편집 중인 글을 마지막 저장 순서로 섞어 최대 5개 보인다', async () => {
    posts.draft = rows(
      [5, 4, 3, 2, 1].map((day) => draft(day, `2026-12-0${day}T00:00:00.000Z`)),
      9,
    );
    // 글의 수정일은 오래됐지만 작업본을 나중에 저장한 글이 위로 온다(목록 API의 순서와 다르다).
    posts.editing = rows([
      editing(11, '2026-11-02T00:00:00.000Z', '2026-12-03T12:00:00.000Z'),
      editing(10, '2026-11-01T00:00:00.000Z', '2026-12-31T14:40:00.000Z'),
    ]);
    await renderDashboard();

    const section = await card('이어 쓸 글');
    await within(section).findByRole('link', { name: /편집 10/ });
    const list = within(section).getByRole('list');
    expect(
      within(list)
        .getAllByRole('link')
        .map((link) => link.getAttribute('href')),
    ).toEqual([10, 5, 4, 11, 3].map(editHref));
  });

  it('카테고리·저장 시각·상태를 보이고, 편집 중인 글은 작업본의 저장 시각이다', async () => {
    await renderDashboard();

    const section = await card('이어 쓸 글');
    const editingRow = await within(section).findByRole('link', { name: /편집 10/ });
    expect(editingRow).toHaveTextContent('2026. 12. 31. 오후 11:40');
    expect(within(editingRow).getByText('편집 중')).toBeInTheDocument();
    const draftRow = within(section).getByRole('link', { name: /초안 1/ });
    expect(draftRow).toHaveTextContent('2026. 12. 30. 오후 11:40');
    expect(within(draftRow).getByText('초안')).toBeInTheDocument();
    expect(within(section).getByRole('link', { name: '초안 모두 보기' })).toHaveAttribute(
      'href',
      '/admin/posts?status=draft',
    );
  });

  it('편집 중인 글은 빠지지 않게 API 최대 크기(50)로 받는다', async () => {
    await renderDashboard();
    await within(await card('이어 쓸 글')).findByRole('link', { name: /편집 10/ });

    const call = http.calls.find((item) => queryOf(item).get('status') === 'editing')!;
    expect(queryOf(call).get('size')).toBe('50');
  });

  it('편집 중인 글이 한 쪽을 넘어도 뒤쪽에 있는 가장 최근 글을 맨 위에 보인다', async () => {
    const old = editing(10, '2026-12-01T00:00:00.000Z', '2026-12-02T00:00:00.000Z');
    const latest = editing(11, '2026-09-01T00:00:00.000Z', '2026-12-31T20:00:00.000Z');
    // 받는 사이 순서가 밀려 앞쪽의 글이 다음 쪽에 또 와도 한 번만 보인다.
    posts.editing = paged([[old], [old, latest]]);
    await renderDashboard();

    const section = await card('이어 쓸 글');
    await within(section).findByRole('link', { name: /편집 11/ });
    const hrefs = within(within(section).getByRole('list'))
      .getAllByRole('link')
      .map((link) => link.getAttribute('href'));
    expect(hrefs).toEqual([11, 1, 10].map(editHref));
  });

  it('없으면 안내만 보이고 [초안 모두 보기]는 없다', async () => {
    posts.draft = rows([]);
    posts.editing = rows([]);
    await renderDashboard();

    const section = await card('이어 쓸 글');
    expect(await within(section).findByText('쓰던 글이 없습니다.')).toBeInTheDocument();
    expect(within(section).queryByRole('link')).toBeNull();
  });

  it('둘 중 하나라도 실패하면 일부만 보이지 않고 실패를 알린다. 다른 카드는 그대로다', async () => {
    posts.editing = fail;
    await renderDashboard();

    const section = await card('이어 쓸 글');
    expect(await within(section).findByRole('alert')).toHaveTextContent(
      '불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
    );
    expect(within(section).queryByRole('list')).toBeNull();
    expect(
      await within(await card('예약 글')).findByRole('link', { name: /예약 20/ }),
    ).toBeInTheDocument();
  });

  it('불러오는 동안 안내를 보인다', async () => {
    posts.draft = pendingForever;
    await renderDashboard();

    expect(within(await card('이어 쓸 글')).getByRole('status')).toHaveTextContent(
      '불러오고 있습니다',
    );
  });
});

describe('예약 글', () => {
  it('공개가 빠른 순서로 최대 5개, 공개 시각과 남은 날짜를 보인다', async () => {
    posts.scheduled = rows([
      scheduled(26, '2027-03-01T00:00:00.000Z'),
      scheduled(25, '2027-02-01T00:00:00.000Z'),
      scheduled(24, '2027-01-11T00:00:00.000Z'),
      scheduled(23, '2027-01-04T00:00:00.000Z'),
      scheduled(22, '2027-01-01T15:30:00.000Z'),
      scheduled(21, '2027-01-01T10:00:00.000Z'),
    ]);
    await renderDashboard();

    const section = await card('예약 글');
    await within(section).findByRole('link', { name: /예약 21/ });
    const links = within(section).getAllByRole('link');
    expect(links.map((link) => link.getAttribute('href'))).toEqual(
      [21, 22, 23, 24, 25].map(editHref),
    );
    expect(links[0]).toHaveTextContent('2027. 1. 1. 오후 7:00');
    expect(links[0]).toHaveTextContent('오늘');
    expect(links[1]).toHaveTextContent('내일');
    expect(links[2]).toHaveTextContent('3일 뒤');
  });

  it('예약 글이 한 쪽을 넘어도 뒤쪽에 있는 가장 빠른 글을 맨 위에 보인다', async () => {
    posts.scheduled = paged([
      [scheduled(21, '2027-03-01T00:00:00.000Z')],
      [scheduled(22, '2027-01-02T00:00:00.000Z')],
    ]);
    await renderDashboard();

    const section = await card('예약 글');
    await within(section).findByRole('link', { name: /예약 22/ });
    expect(
      within(section)
        .getAllByRole('link')
        .map((link) => link.getAttribute('href')),
    ).toEqual([22, 21].map(editHref));
  });

  it('없으면 예약하는 방법을 알려 준다', async () => {
    posts.scheduled = rows([]);
    await renderDashboard();

    expect(
      await within(await card('예약 글')).findByText(
        '예약한 글이 없습니다. 발행할 때 날짜를 정하면 여기에 나옵니다.',
      ),
    ).toBeInTheDocument();
  });
});

describe('공개 사이트 반영', () => {
  it('실패·대기가 없으면 "모두 반영됨"과 마지막 반영 시각', async () => {
    events.DONE = eventPage(8, '2026-12-30T14:41:00.000Z');
    await renderDashboard();

    const section = await card('공개 사이트 반영');
    expect(await within(section).findByText('모두 반영됨')).toBeInTheDocument();
    expect(section).toHaveTextContent('마지막 반영 2026. 12. 30. 오후 11:41');
  });

  it('먼저 만든 이벤트를 나중에 재시도해 끝냈으면 그 시각이 마지막 반영이다', async () => {
    events.DONE = paged([
      [doneEvent('9', '2026-12-28T00:00:00.000Z'), doneEvent('8', '2026-12-27T00:00:00.000Z')],
      [doneEvent('2', '2026-12-30T14:41:00.000Z')],
    ]);
    await renderDashboard();

    const section = await card('공개 사이트 반영');
    await within(section).findByText('모두 반영됨');
    expect(section).toHaveTextContent('마지막 반영 2026. 12. 30. 오후 11:41');
  });

  it('완료 기록도 없으면 최근 반영이 없다고 알린다', async () => {
    await renderDashboard();

    expect(
      await within(await card('공개 사이트 반영')).findByText(
        '최근 7일 동안 반영한 내용이 없습니다.',
      ),
    ).toBeInTheDocument();
  });

  it('대기가 있으면 "N건 반영 중"이고 끝날 때까지 10초마다 다시 본다', async () => {
    events.PENDING = eventPage(2);
    await renderDashboard();
    const section = await card('공개 사이트 반영');
    expect(await within(section).findByText('2건 반영 중')).toBeInTheDocument();

    events.PENDING = eventPage(0);
    events.DONE = eventPage(1, '2026-12-30T14:41:00.000Z');
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(await within(section).findByText('모두 반영됨')).toBeInTheDocument();

    const before = http.calls.length;
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    expect(http.calls).toHaveLength(before);
  });

  it('실패는 대기보다 먼저 알리고 카드에는 버튼이 없다. 배너도 같은 건수를 바로 보인다', async () => {
    events.PENDING = eventPage(1);
    await renderDashboard({ withBanner: true });
    const section = await card('공개 사이트 반영');
    await within(section).findByText('1건 반영 중');
    expect(screen.queryByRole('button', { name: '재시도' })).toBeNull();

    // 대기하던 것이 실패로 바뀐다. 배너의 다음 조회(60초)를 기다리지 않고 함께 바뀌어야 한다.
    events.PENDING = eventPage(0);
    events.FAILED = eventPage(2);
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(await within(section).findByText('2건 반영 실패')).toBeInTheDocument();
    expect(await screen.findByText('캐시 갱신 실패 2건')).toBeInTheDocument();
    expect(within(section).queryByRole('button')).toBeNull();
  });

  it('배너에서 재시도하면 카드도 다시 조회한다', async () => {
    events.FAILED = eventPage(1);
    await renderDashboard({ withBanner: true });
    const section = await card('공개 사이트 반영');
    await within(section).findByText('1건 반영 실패');

    const retry = await screen.findByRole('button', { name: '재시도' });
    events.FAILED = eventPage(0);
    events.PENDING = eventPage(1);
    act(() => retry.click());
    expect(await within(section).findByText('1건 반영 중')).toBeInTheDocument();
  });

  it('대기가 없어도 배너의 주기 조회로 실패가 생기거나 사라지면 카드도 함께 바뀐다', async () => {
    const BANNER_POLL_MS = 60_000;
    events.DONE = eventPage(1, '2026-12-30T14:41:00.000Z');
    await renderDashboard({ withBanner: true });
    const section = await card('공개 사이트 반영');
    await within(section).findByText('모두 반영됨');

    // 다른 탭·서버에서 바뀐 경우다. 이 화면에서는 아무것도 누르지 않는다.
    events.FAILED = eventPage(1);
    await act(() => vi.advanceTimersByTimeAsync(BANNER_POLL_MS));
    expect(await screen.findByText('캐시 갱신 실패 1건')).toBeInTheDocument();
    expect(await within(section).findByText('1건 반영 실패')).toBeInTheDocument();

    events.FAILED = eventPage(0);
    await act(() => vi.advanceTimersByTimeAsync(BANNER_POLL_MS));
    await waitFor(() => expect(screen.queryByText('캐시 갱신 실패 1건')).toBeNull());
    expect(await within(section).findByText('모두 반영됨')).toBeInTheDocument();
  });

  it('조회에 실패하면 상태를 지어내지 않고 실패를 알린다', async () => {
    events.PENDING = fail;
    await renderDashboard();

    const section = await card('공개 사이트 반영');
    expect(await within(section).findByRole('alert')).toBeInTheDocument();
    expect(within(section).queryByText('모두 반영됨')).toBeNull();
  });
});

it('로그인이 끊기면(401) 실패 안내를 보이지 않는다', async () => {
  http.respondWith(() => errorResponse(401, 'UNAUTHORIZED'));
  await renderDashboard();

  await waitFor(() => expect(http.calls.length).toBeGreaterThan(5));
  await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
  expect(screen.queryByRole('alert')).toBeNull();
});
