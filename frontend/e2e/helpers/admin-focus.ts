import { expect, type Locator, type Page } from '@playwright/test';

// M4-U9b: 관리자 포커스·대화상자 시험이 같이 쓰는 도구.
// 응답을 늦춰 "요청 때문에 잠긴 순간"을 지나게 하고(고정 시간 대기로 판정하지 않는다), 목록·미디어 API를 흉내 낸다.

/** 잠긴 순간이 눈에 보이도록 응답을 늦추는 시간(지시서: 약 300~400ms). */
export const RESPONSE_DELAY_MS = 350;

type UrlMatcher = string | RegExp | ((url: URL) => boolean);

/**
 * 맞는 요청의 응답을 늦춘 뒤 앞서 붙은 흉내(page.route)나 네트워크로 넘긴다.
 * Playwright는 나중에 붙은 route를 먼저 실행하므로 반드시 흉내를 붙인 뒤에 부른다.
 */
export async function delayRequests(page: Page, matcher: UrlMatcher, methods: string[]) {
  await page.route(matcher, async (route) => {
    if (methods.includes(route.request().method())) {
      await new Promise((resolve) => setTimeout(resolve, RESPONSE_DELAY_MS));
    }
    await route.fallback();
  });
}

/** 맞는 요청을 늦춘 뒤 실패로 답한다(앞서 붙은 흉내로 넘기지 않는다). 흉내를 붙인 뒤에 부른다. */
export async function failRequests(
  page: Page,
  matcher: UrlMatcher,
  {
    methods,
    status = 500,
    code = 'INTERNAL_ERROR',
  }: { methods: string[]; status?: number; code?: string },
) {
  await page.route(matcher, async (route) => {
    if (!methods.includes(route.request().method())) {
      await route.fallback();
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, RESPONSE_DELAY_MS));
    await route.fulfill({
      status,
      contentType: 'application/json',
      body: JSON.stringify({
        statusCode: status,
        code,
        message: code,
        path: new URL(route.request().url()).pathname,
        timestamp: '1970-01-01T00:00:00.000Z',
      }),
    });
  });
}

/** 지금 포커스가 문서 맨 위(body)로 빠졌는가. */
export const focusIsLost = (page: Page): Promise<boolean> =>
  page.evaluate(() => !document.activeElement || document.activeElement === document.body);

/** 두 번 그린 뒤까지 기다린다(고정 시간이 아니라 화면 갱신 기준). 늦게 도는 포커스 이동 효과를 지나게 한다. */
export const afterPaint = (page: Page): Promise<void> =>
  page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );

/** 키보드로 누른다: 대상에 포커스를 둔 뒤 키를 보낸다. */
export async function pressOn(target: Locator, key = 'Enter') {
  await target.focus();
  await expect(target).toBeFocused();
  await target.page().keyboard.press(key);
}

/** h1이 키보드 포커스를 받을 수 있는 화면 머리(tabIndex=-1)인가. */
export async function expectHeadingFocused(page: Page, name: string) {
  const heading = page.getByRole('heading', { level: 1, name, exact: true });
  await expect(heading).toBeFocused();
  await expect(heading).toHaveAttribute('tabindex', '-1');
}

// ---------- 미디어 API 흉내 ----------

export const MEDIA_API = '/api/admin/media';

export interface MockMediaItem {
  id: string;
  kind: 'IMAGE' | 'DOCUMENT';
  mimeType: string;
  originalName: string;
  sizeBytes: number;
  url: string;
  usageCount: number;
  width: number | null;
  height: number | null;
  createdAt: string;
}

export interface MediaApiMock {
  items(): MockMediaItem[];
  deletes(): string[];
}

const mediaId = (index: number) =>
  `00000000-0000-4000-8000-${String(1000 + index).padStart(12, '0')}`;

/** 이미지 n개(`<prefix>-1.png`…)를 가진 가짜 목록. 같은 이름 규칙으로 서버처럼 쪽을 나눈다. */
export function makeMediaItems(count: number, prefix = 'focus'): MockMediaItem[] {
  return Array.from({ length: count }, (_, index) => ({
    id: mediaId(index),
    kind: 'IMAGE' as const,
    mimeType: 'image/png',
    originalName: `${prefix}-${index + 1}.png`,
    sizeBytes: 2048,
    url: '/uploads/fixtures/cover-indigo.png',
    usageCount: 0,
    width: 1200,
    height: 630,
    createdAt: '2026-11-30T16:30:00.000Z',
  }));
}

/**
 * 관리자 미디어 목록(GET)과 삭제(DELETE .../{id} 204)를 흉내 낸다. 삭제하면 목록에서 빠지고 totalPages도 다시 계산한다.
 * `kind`(image·document)와 `page`·`size`를 서버처럼 처리한다. 사용처 조회 등 다른 요청은 건드리지 않는다.
 */
export async function mockMediaApi(page: Page, initial: MockMediaItem[]): Promise<MediaApiMock> {
  let items = initial.map((item) => ({ ...item }));
  const deletes: string[] = [];
  await page.route(
    (url) => url.pathname === MEDIA_API || url.pathname.startsWith(`${MEDIA_API}/`),
    async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (request.method() === 'DELETE') {
        const id = url.pathname.slice(MEDIA_API.length + 1);
        deletes.push(id);
        items = items.filter((item) => item.id !== id);
        await route.fulfill({ status: 204 });
        return;
      }
      if (request.method() !== 'GET' || url.pathname !== MEDIA_API) {
        await route.fallback();
        return;
      }
      const kind = url.searchParams.get('kind')?.toUpperCase();
      const size = Number(url.searchParams.get('size') ?? '20');
      const current = Number(url.searchParams.get('page') ?? '1');
      const shown = items.filter((item) => !kind || item.kind === kind);
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          items: shown.slice((current - 1) * size, current * size),
          page: current,
          size,
          totalItems: shown.length,
          totalPages: Math.ceil(shown.length / size),
        }),
      });
    },
  );
  return { items: () => items.map((item) => ({ ...item })), deletes: () => [...deletes] };
}

// ---------- 글 목록 API 흉내 ----------

export const POSTS_API = '/api/admin/posts';

export interface MockPostRow {
  id: number;
  title: string;
  state: 'DRAFT' | 'PUBLISHED' | 'SCHEDULED';
  hasDraft: boolean;
  version: number;
}

export interface PostListApiMock {
  rows(): MockPostRow[];
}

const summaryOf = (row: MockPostRow) => ({
  id: row.id,
  slug: `focus-post-${row.id}`,
  title: row.title,
  state: row.state,
  hasDraft: row.hasDraft,
  draftUpdatedAt: row.hasDraft ? '2026-11-30T16:30:00.000Z' : null,
  isFeatured: false,
  publishedAt: row.state === 'DRAFT' ? null : '2026-11-30T16:30:00.000Z',
  updatedAt: '2026-11-30T16:30:00.000Z',
  version: row.version,
  category: null,
});

/** 글 n개(`포커스 글 1`…, 모두 발행)로 시작하는 가짜 목록. */
export function makePostRows(count: number): MockPostRow[] {
  return Array.from({ length: count }, (_, index) => ({
    id: 9000 + index,
    title: `포커스 글 ${index + 1}`,
    state: 'PUBLISHED' as const,
    hasDraft: false,
    version: 1,
  }));
}

/**
 * 글 목록(GET, status·q·page·size), 삭제(DELETE), 비공개 전환(POST .../unpublish)을 흉내 낸다.
 * 삭제하면 줄이 빠지고, 비공개로 바꾸면 상태가 DRAFT가 되어 "발행" 탭에서 빠진다. 그 밖의 요청은 넘긴다.
 */
export async function mockPostListApi(
  page: Page,
  initial: MockPostRow[],
): Promise<PostListApiMock> {
  let rows = initial.map((row) => ({ ...row }));
  await page.route(
    (url) =>
      url.pathname === POSTS_API || /^\/api\/admin\/posts\/\d+(\/unpublish)?$/.test(url.pathname),
    async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const id = Number(/\/(\d+)/.exec(url.pathname)?.[1]);
      if (request.method() === 'DELETE') {
        rows = rows.filter((row) => row.id !== id);
        await route.fulfill({ status: 204 });
        return;
      }
      if (request.method() === 'POST' && url.pathname.endsWith('/unpublish')) {
        rows = rows.map((row) =>
          row.id === id ? { ...row, state: 'DRAFT', version: row.version + 1 } : row,
        );
        await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
        return;
      }
      if (request.method() !== 'GET' || url.pathname !== POSTS_API) {
        await route.fallback();
        return;
      }
      const status = url.searchParams.get('status') ?? 'all';
      const size = Number(url.searchParams.get('size') ?? '20');
      const current = Number(url.searchParams.get('page') ?? '1');
      const shown = rows.filter((row) => status === 'all' || row.state.toLowerCase() === status);
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          items: shown.slice((current - 1) * size, current * size).map(summaryOf),
          page: current,
          size,
          totalItems: shown.length,
          totalPages: Math.ceil(shown.length / size),
        }),
      });
    },
  );
  return { rows: () => rows.map((row) => ({ ...row })) };
}
