import type { Page, Route } from '@playwright/test';

// M4-08a: 관리자 기술스택 API 흉내. 카테고리 흉내(categories-mock.ts)와 같은 방식이다.
// 기술스택 화면 E2E·axe·시각 회귀는 테스트마다 page.route로 이 흉내를 붙여 병렬 테스트가 서로 영향을 주지 않게 한다.
// 상태(목록)는 호출 한 번(mockTechStackApi)마다 따로 가지며 다른 페이지·테스트와 공유하지 않는다.
// 로고 검색·조회는 서버 액션(페이지 주소로 가는 POST)이라 이 흉내가 가로채지 않는다. 실제 서버 액션을 쓴다.

export interface MockTechStack {
  id: number;
  name: string;
  slug: string;
  iconKey: string;
  category: string | null;
  showOnHome: boolean;
  sortOrder: number;
  projectCount: number;
}

export interface TechStackCall {
  method: string;
  /** 쿼리를 뺀 경로(예: /api/admin/tech-stacks/3). */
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
export type TechStackResponder = (call: TechStackCall) => MockReply | undefined;

export interface TechStackApiMock {
  calls: TechStackCall[];
  /** 지금 서버 쪽 목록(복사본). */
  items(): MockTechStack[];
  /** 서버 쪽 목록을 바로 바꾼다(다른 탭에서 바뀐 것처럼). */
  replaceItems(next: MockTechStack[]): void;
  /** 변경 요청만 센다(GET 제외). */
  changes(): TechStackCall[];
}

export const TECH_STACKS_API = '/api/admin/tech-stacks';
const PATTERN = `**${TECH_STACKS_API}**`;
const ORDER_API = `${TECH_STACKS_API}/order`;

export const makeTechStack = (
  id: number,
  [name, slug, iconKey]: [string, string, string],
  extra: Partial<MockTechStack> = {},
): MockTechStack => ({
  id,
  name,
  slug,
  iconKey,
  category: null,
  showOnHome: true,
  sortOrder: id - 1,
  projectCount: 0,
  ...extra,
});

/**
 * 시각 회귀·axe·가로 넘침용 고정 목록: 로고 있음(typescript·react), 로고 없음(java는 라이브러리에 없다),
 * Home 숨김 1개, 긴 이름 1개, 프로젝트 0개와 여러 개.
 */
export const FIXED_TECH_STACKS: readonly MockTechStack[] = [
  makeTechStack(1, ['TypeScript', 'typescript', 'typescript'], { projectCount: 5 }),
  makeTechStack(2, ['React', 'react', 'react'], { projectCount: 3 }),
  makeTechStack(3, ['Java', 'java', 'java'], { projectCount: 1 }),
  makeTechStack(4, ['Docker', 'docker', 'docker'], { showOnHome: false }),
  makeTechStack(
    5,
    [
      '아주 긴 이름의 기술을 좁은 화면에서도 보여 주는지 확인합니다',
      'long-name-tech-stack',
      'nodedotjs',
    ],
    { projectCount: 12 },
  ),
];

function readBody(route: Route): Record<string, unknown> | undefined {
  const raw = route.request().postData();
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : undefined;
}

type Applied = { next: MockTechStack[]; reply: MockReply };

const idOf = (call: TechStackCall) => Number(/\/(\d+)$/.exec(call.path)?.[1]);

function applyCreate(items: MockTechStack[], call: TechStackCall): Applied {
  const created = makeTechStack(
    Math.max(0, ...items.map((item) => item.id)) + 1,
    [
      String(call.body?.name),
      String(call.body?.slug ?? `auto-${items.length + 1}`),
      String(call.body?.iconKey),
    ],
    { showOnHome: call.body?.showOnHome !== false, sortOrder: items.length },
  );
  return { next: [...items, created], reply: { status: 201, body: created } };
}

function applyReorder(items: MockTechStack[], call: TechStackCall): Applied {
  const ids = call.body?.ids as number[];
  const next = ids.map((orderedId, index) => ({
    ...items.find((item) => item.id === orderedId)!,
    sortOrder: index,
  }));
  return { next, reply: { status: 200, body: next } };
}

function applyUpdate(items: MockTechStack[], call: TechStackCall): Applied {
  const id = idOf(call);
  const next = items.map((item) => (item.id === id ? { ...item, ...call.body } : item));
  return { next, reply: { status: 200, body: next.find((item) => item.id === id) } };
}

function applyDefault(items: MockTechStack[], call: TechStackCall): Applied {
  if (call.method === 'GET') return { next: items, reply: { status: 200, body: items } };
  if (call.method === 'POST') return applyCreate(items, call);
  if (call.method === 'PATCH' && call.path === ORDER_API) return applyReorder(items, call);
  if (call.method === 'PATCH') return applyUpdate(items, call);
  const id = idOf(call);
  return { next: items.filter((item) => item.id !== id), reply: { status: 204 } };
}

/** 이 페이지에서 /api/admin/tech-stacks** 요청을 가로채 가짜 서버로 답한다. 페이지를 열기 전에 부른다. */
export async function mockTechStackApi(
  page: Page,
  initial: readonly MockTechStack[],
  responder: TechStackResponder = () => undefined,
): Promise<TechStackApiMock> {
  let items = initial.map((item) => ({ ...item }));
  const calls: TechStackCall[] = [];
  await page.route(PATTERN, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const call: TechStackCall = {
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
  path: TECH_STACKS_API,
  timestamp: '1970-01-01T00:00:00.000Z',
  ...extra,
});

export const errorBody = (status: number, code: string) => ({
  statusCode: status,
  code,
  message: code,
  path: TECH_STACKS_API,
  timestamp: '1970-01-01T00:00:00.000Z',
});
