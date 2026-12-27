import type { Page, Route } from '@playwright/test';

// M4-09c: 기술스택은 About용(ABOUT)·프로젝트용(PROJECT) 두 목록이다. 이 흉내도 두 목록을 따로 가진다.
// - GET은 ?scope=, POST·순서 PATCH는 본문 scope로 목록을 고른다. scope가 없거나 모르는 값이면 400(VALIDATION_FAILED)이라 빠뜨리면 바로 드러난다.
// - 요청마다 받은 scope를 기록한다(call.scope). id별 PATCH·DELETE는 두 목록에서 id로 찾는다(두 목록의 id는 겹치지 않게 쓴다).
// - hold(scope)로 그 목록에 대한 요청 응답을 붙잡아 "늦은 응답"을 만든다(규약 8).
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

export type TechStackScope = 'ABOUT' | 'PROJECT';

export interface TechStackCall {
  method: string;
  /** 요청이 겨냥한 목록: GET은 쿼리 scope, POST·순서 PATCH는 본문 scope, id별 요청은 그 id가 속한 목록. 알 수 없으면 undefined. */
  scope: TechStackScope | undefined;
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
  /** 지금 서버 쪽 목록(복사본). scope를 생략하면 About 목록이다. */
  items(scope?: TechStackScope): MockTechStack[];
  /** 서버 쪽 목록을 바로 바꾼다(다른 탭에서 바뀐 것처럼). scope를 생략하면 About 목록이다. */
  replaceItems(next: MockTechStack[], scope?: TechStackScope): void;
  /** 변경 요청만 센다(GET 제외). */
  changes(): TechStackCall[];
  /** 그 scope의 요청이 응답을 받기 전에 멈춰 선다. release()를 부르면 한꺼번에 처리한다. */
  hold(scope: TechStackScope): () => void;
}

/** 목록 하나(배열)면 About 목록으로 쓰고, 둘이면 { ABOUT, PROJECT }로 준다. */
export type InitialTechStacks =
  readonly MockTechStack[] | Partial<Record<TechStackScope, readonly MockTechStack[]>>;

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

/**
 * M4-09c 프로젝트 기술스택 화면의 시각 회귀·axe·가로 넘침용 고정 목록(id는 About 목록과 겹치지 않는다):
 * 로고 있음(java 아님: spring·docker·postgresql), 로고 없음 1개(라이브러리에 없는 키), 긴 이름 1개, 프로젝트 0개와 여러 개.
 */
export const FIXED_PROJECT_TECH_STACKS: readonly MockTechStack[] = [
  makeTechStack(101, ['Spring Boot', 'spring-boot', 'springboot'], { projectCount: 4 }),
  makeTechStack(102, ['PostgreSQL', 'postgresql', 'postgresql'], { projectCount: 6 }),
  makeTechStack(103, ['Docker', 'docker-project', 'docker'], { projectCount: 0 }),
  makeTechStack(104, ['Java', 'java-project', 'java'], { projectCount: 2 }),
  makeTechStack(
    105,
    [
      '프로젝트 카드에 붙는 아주 긴 이름의 기술을 좁은 화면에서도 보여 주는지 확인합니다',
      'long-name-project-tech',
      'nodedotjs',
    ],
    { projectCount: 12 },
  ),
];

function readBody(route: Route): Record<string, unknown> | undefined {
  const raw = route.request().postData();
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : undefined;
}

type Lists = Record<TechStackScope, MockTechStack[]>;
type Applied = { next: MockTechStack[]; reply: MockReply };

const idOf = (call: TechStackCall) => Number(/\/(\d+)$/.exec(call.path)?.[1]);
const SCOPES: readonly TechStackScope[] = ['ABOUT', 'PROJECT'];
const asScope = (value: unknown): TechStackScope | undefined =>
  value === 'ABOUT' || value === 'PROJECT' ? value : undefined;

function applyCreate(items: MockTechStack[], call: TechStackCall, all: MockTechStack[]): Applied {
  const created = makeTechStack(
    Math.max(0, ...all.map((item) => item.id)) + 1,
    [
      String(call.body?.name),
      String(call.body?.slug ?? `auto-${all.length + 1}`),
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

function applyDefault(items: MockTechStack[], call: TechStackCall, all: MockTechStack[]): Applied {
  if (call.method === 'GET') return { next: items, reply: { status: 200, body: items } };
  if (call.method === 'POST') return applyCreate(items, call, all);
  if (call.method === 'PATCH' && call.path === ORDER_API) return applyReorder(items, call);
  if (call.method === 'PATCH') return applyUpdate(items, call);
  const id = idOf(call);
  return { next: items.filter((item) => item.id !== id), reply: { status: 204 } };
}

/** 요청이 겨냥한 목록. id별 요청은 그 id를 가진 목록이다. */
function scopeOfCall(call: TechStackCall, lists: Lists): TechStackScope | undefined {
  if (call.method === 'GET') return asScope(call.query.get('scope'));
  if (call.method === 'POST' || call.path === ORDER_API) return asScope(call.body?.scope);
  const id = idOf(call);
  return SCOPES.find((scope) => lists[scope].some((item) => item.id === id));
}

/**
 * 이 페이지에서 /api/admin/tech-stacks** 요청을 가로채 가짜 서버로 답한다. 페이지를 열기 전에 부른다.
 * initial이 배열이면 About 목록이고 프로젝트 목록은 비어 있다.
 */
export async function mockTechStackApi(
  page: Page,
  initial: InitialTechStacks,
  responder: TechStackResponder = () => undefined,
): Promise<TechStackApiMock> {
  const given = Array.isArray(initial)
    ? { ABOUT: initial as readonly MockTechStack[], PROJECT: [] as readonly MockTechStack[] }
    : (initial as Partial<Record<TechStackScope, readonly MockTechStack[]>>);
  const lists: Lists = {
    ABOUT: (given.ABOUT ?? []).map((item) => ({ ...item })),
    PROJECT: (given.PROJECT ?? []).map((item) => ({ ...item })),
  };
  const gates: Partial<Record<TechStackScope, Promise<void>>> = {};
  const calls: TechStackCall[] = [];
  await page.route(PATTERN, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const call: TechStackCall = {
      method: request.method(),
      scope: undefined,
      path: url.pathname,
      query: url.searchParams,
      body: readBody(route),
      headers: request.headers(),
    };
    call.scope = scopeOfCall(call, lists);
    calls.push(call);
    const gate = call.scope ? gates[call.scope] : undefined;
    if (gate) await gate;
    const scope = call.scope;
    if (!scope) {
      const bad = responder(call) ?? { status: 400, body: errorBody(400, 'VALIDATION_FAILED') };
      await route.fulfill({
        status: bad.status,
        contentType: 'application/json',
        body: bad.body === undefined ? undefined : JSON.stringify(bad.body),
      });
      return;
    }
    const all = [...lists.ABOUT, ...lists.PROJECT];
    const custom = responder(call);
    const { next, reply } = custom
      ? { next: lists[scope], reply: custom }
      : applyDefault(lists[scope], call, all);
    lists[scope] = next;
    await route.fulfill({
      status: reply.status,
      contentType: 'application/json',
      body: reply.body === undefined ? undefined : JSON.stringify(reply.body),
    });
  });
  return {
    calls,
    items: (scope = 'ABOUT') => lists[scope].map((item) => ({ ...item })),
    replaceItems: (next, scope = 'ABOUT') => {
      lists[scope] = next.map((item) => ({ ...item }));
    },
    changes: () => calls.filter((call) => call.method !== 'GET'),
    hold: (scope) => {
      let open!: () => void;
      gates[scope] = new Promise<void>((resolve) => {
        open = resolve;
      });
      return () => {
        delete gates[scope];
        open();
      };
    },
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
