import type { Page, Route } from '@playwright/test';

// M3-18: 관리자 카테고리 API 흉내. 픽스처 서버의 GET /api/admin/categories(ADMIN_CATEGORIES)는 에디터·시각 회귀가 쓰므로 바꾸지 않고,
// 카테고리 화면 E2E·axe·시각 회귀는 테스트마다 page.route로 이 흉내를 붙여 병렬 테스트가 서로 영향을 주지 않게 한다.
// 상태(목록)는 호출 한 번(mockCategoryApi)마다 따로 가지며, 다른 페이지·테스트와 공유하지 않는다.

export interface MockCategory {
  id: number;
  name: string;
  slug: string;
  sortOrder: number;
  isActive: boolean;
  postCount: number;
  draftOnlyCount: number;
}

export interface CategoryCall {
  method: string;
  /** 쿼리를 뺀 경로(예: /api/admin/categories/3). */
  path: string;
  query: URLSearchParams;
  body: Record<string, unknown> | undefined;
  headers: Record<string, string>;
}

export interface MockReply {
  status: number;
  body?: unknown;
}

/** 값을 돌려주면 그 응답을 쓰고, undefined면 기본 흉내(목록을 바꾸고 정상 응답)를 쓴다. */
export type CategoryResponder = (call: CategoryCall) => MockReply | undefined;

export interface CategoryApiMock {
  calls: CategoryCall[];
  /** 지금 서버 쪽 목록(복사본). */
  items(): MockCategory[];
  /** 서버 쪽 목록을 바로 바꾼다(다른 탭에서 바뀐 것처럼). */
  replaceItems(next: MockCategory[]): void;
  /** 이 메서드의 변경 요청만 센다(GET 제외). */
  changes(): CategoryCall[];
}

export const CATEGORIES_API = '/api/admin/categories';
const PATTERN = `**${CATEGORIES_API}**`;
const ORDER_API = `${CATEGORIES_API}/order`;

export const makeCategory = (
  id: number,
  [name, slug]: [string, string],
  extra: Partial<MockCategory> = {},
): MockCategory => ({
  id,
  name,
  slug,
  sortOrder: id - 1,
  isActive: true,
  postCount: 0,
  draftOnlyCount: 0,
  ...extra,
});

/** 시각 회귀·axe·가로 넘침용 고정 목록: 비활성 1개, 작업본만 있는 1개, 글이 많은 1개, 긴 이름 1개. */
export const FIXED_CATEGORIES: readonly MockCategory[] = [
  makeCategory(1, ['백엔드', 'backend'], { postCount: 12 }),
  makeCategory(2, ['프론트엔드', 'frontend'], { postCount: 7, draftOnlyCount: 2 }),
  makeCategory(3, ['일상', 'daily'], { isActive: false, postCount: 3 }),
  makeCategory(4, ['빈 분류', 'empty-category']),
  makeCategory(
    5,
    ['아주 긴 이름의 카테고리를 좁은 화면에서도 보여 주는지 확인합니다', 'long-name-category'],
    {
      postCount: 1,
    },
  ),
];

function readBody(route: Route): Record<string, unknown> | undefined {
  const raw = route.request().postData();
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : undefined;
}

type Applied = { next: MockCategory[]; reply: MockReply };

const idOf = (call: CategoryCall) => Number(/\/(\d+)$/.exec(call.path)?.[1]);

function applyCreate(items: MockCategory[], call: CategoryCall): Applied {
  const created = makeCategory(
    Math.max(0, ...items.map((item) => item.id)) + 1,
    [String(call.body?.name), String(call.body?.slug ?? `auto-${items.length + 1}`)],
    { isActive: call.body?.isActive !== false, sortOrder: items.length },
  );
  return { next: [...items, created], reply: { status: 201, body: created } };
}

function applyReorder(items: MockCategory[], call: CategoryCall): Applied {
  const ids = call.body?.ids as number[];
  const next = ids.map((orderedId, index) => ({
    ...items.find((item) => item.id === orderedId)!,
    sortOrder: index,
  }));
  return { next, reply: { status: 200, body: next } };
}

function applyUpdate(items: MockCategory[], call: CategoryCall): Applied {
  const id = idOf(call);
  const next = items.map((item) => (item.id === id ? { ...item, ...call.body } : item));
  return { next, reply: { status: 200, body: next.find((item) => item.id === id) } };
}

function applyDefault(items: MockCategory[], call: CategoryCall): Applied {
  if (call.method === 'GET') return { next: items, reply: { status: 200, body: items } };
  if (call.method === 'POST') return applyCreate(items, call);
  if (call.method === 'PATCH' && call.path === ORDER_API) return applyReorder(items, call);
  if (call.method === 'PATCH') return applyUpdate(items, call);
  const id = idOf(call);
  return { next: items.filter((item) => item.id !== id), reply: { status: 204 } };
}

/** 이 페이지에서 /api/admin/categories** 요청을 가로채 가짜 서버로 답한다. 페이지를 열기 전에 부른다. */
export async function mockCategoryApi(
  page: Page,
  initial: readonly MockCategory[],
  responder: CategoryResponder = () => undefined,
): Promise<CategoryApiMock> {
  let items = initial.map((item) => ({ ...item }));
  const calls: CategoryCall[] = [];
  await page.route(PATTERN, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const call: CategoryCall = {
      method: request.method(),
      path: url.pathname,
      query: url.searchParams,
      body: readBody(route),
      headers: request.headers(),
    };
    calls.push(call);
    const custom = responder(call);
    const { next, reply } = custom ? { next: items, reply: custom } : applyDefault(items, call);
    items = next;
    await route.fulfill({
      status: reply.status,
      contentType: 'application/json',
      body: reply.body === undefined ? undefined : JSON.stringify(reply.body),
    });
  });
  return {
    calls,
    items: () => items.map((item) => ({ ...item })),
    replaceItems: (next) => {
      items = next.map((item) => ({ ...item }));
    },
    changes: () => calls.filter((call) => call.method !== 'GET'),
  };
}

export const conflictBody = (code: string, extra: Record<string, unknown> = {}) => ({
  statusCode: 409,
  code,
  message: code,
  path: CATEGORIES_API,
  timestamp: '1970-01-01T00:00:00.000Z',
  ...extra,
});

export const errorBody = (status: number, code: string) => ({
  statusCode: status,
  code,
  message: code,
  path: CATEGORIES_API,
  timestamp: '1970-01-01T00:00:00.000Z',
});
