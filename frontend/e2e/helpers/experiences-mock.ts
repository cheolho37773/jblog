import type { Page, Route } from '@playwright/test';

// M4-09: 관리자 경력 API 흉내. 기술스택 흉내(tech-stacks-mock.ts)와 같은 방식이다.
// 경력 화면 E2E·axe·시각 회귀는 테스트마다 page.route로 이 흉내를 붙여 병렬 테스트가 서로 영향을 주지 않게 한다.
// 상태(목록)는 호출 한 번(mockExperienceApi)마다 따로 가지며 다른 페이지·테스트와 공유하지 않는다.
// 이미지 선택 창이 부르는 미디어 API(/api/admin/media)는 가로채지 않는다. 픽스처 서버가 받는다.

export interface MockExperience {
  id: number;
  company: string;
  role: string;
  startedOn: string;
  endedOn: string | null;
  description: string;
  logoUrl: string | null;
  sortOrder: number;
}

export interface ExperienceCall {
  method: string;
  /** 쿼리를 뺀 경로(예: /api/admin/experiences/3). */
  path: string;
  body: Record<string, unknown> | undefined;
  headers: Record<string, string>;
}

export interface MockReply {
  status: number;
  body?: unknown;
  /** 응답을 이만큼(ms) 늦춘다. 요청 중 상태·닫은 창의 늦은 응답을 볼 때 쓴다. */
  delayMs?: number;
}

/** 값을 돌려주면 그 응답을 쓰고, undefined면 기본 흉내(목록을 바꾸고 정상 응답)를 쓴다. */
export type ExperienceResponder = (call: ExperienceCall) => MockReply | undefined;

export interface ExperienceApiMock {
  calls: ExperienceCall[];
  /** 지금 서버 쪽 목록(복사본). */
  items(): MockExperience[];
  /** 서버 쪽 목록을 바로 바꾼다(다른 탭에서 바뀐 것처럼). */
  replaceItems(next: MockExperience[]): void;
  /** 변경 요청만 센다(GET 제외). */
  changes(): ExperienceCall[];
}

export const EXPERIENCES_API = '/api/admin/experiences';
const PATTERN = `**${EXPERIENCES_API}**`;
const ORDER_API = `${EXPERIENCES_API}/order`;

export const makeExperience = (
  id: number,
  [company, role]: [company: string, role: string],
  extra: Partial<MockExperience> = {},
): MockExperience => ({
  id,
  company,
  role,
  startedOn: '2020-01-01',
  endedOn: '2021-12-31',
  description: `${company} ${role} 설명`,
  logoUrl: null,
  sortOrder: id - 1,
  ...extra,
});

// 로고는 외부로 요청하지 않는 같은 출처 고정 이미지(픽스처 서버가 서빙하는 커버 이미지)다. 다 그려진 뒤에 찍는다.
export const FIXED_LOGO_URL = '/uploads/fixtures/cover-indigo.png';
export const FIXED_LOGO_URL_2 = '/uploads/fixtures/cover-emerald.png';

/**
 * 시각 회귀·axe·가로 넘침용 고정 목록: 로고 있음 2개·없음 2개, 진행 중 1개·끝남 3개,
 * 긴 회사 이름 1개, 같은 회사(Beta Works) 경력 2개.
 */
export const FIXED_EXPERIENCES: readonly MockExperience[] = [
  makeExperience(1, ['Alpha Labs', 'Backend Developer'], {
    startedOn: '2023-03-01',
    endedOn: null,
    logoUrl: FIXED_LOGO_URL,
  }),
  makeExperience(2, ['Beta Works', 'Developer'], {
    startedOn: '2021-09-01',
    endedOn: '2023-02-28',
  }),
  makeExperience(3, ['Beta Works', 'Intern'], {
    startedOn: '2020-01-01',
    endedOn: '2021-08-31',
    logoUrl: FIXED_LOGO_URL_2,
  }),
  makeExperience(
    4,
    [
      '아주 긴 회사 이름을 좁은 화면에서도 보여 주는지 확인하는 주식회사',
      '시니어 소프트웨어 엔지니어',
    ],
    { startedOn: '2019-05-10', endedOn: '2019-12-20' },
  ),
];

function readBody(route: Route): Record<string, unknown> | undefined {
  const raw = route.request().postData();
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : undefined;
}

type Applied = { next: MockExperience[]; reply: MockReply };

const idOf = (call: ExperienceCall) => Number(/\/(\d+)$/.exec(call.path)?.[1]);

function applyCreate(items: MockExperience[], call: ExperienceCall): Applied {
  const body = call.body ?? {};
  const created: MockExperience = {
    id: Math.max(0, ...items.map((item) => item.id)) + 1,
    company: String(body.company),
    role: String(body.role),
    startedOn: String(body.startedOn),
    endedOn: (body.endedOn as string | null | undefined) ?? null,
    description: String(body.description),
    logoUrl: (body.logoUrl as string | null | undefined) ?? null,
    sortOrder: items.length,
  };
  return { next: [...items, created], reply: { status: 201, body: created } };
}

function applyReorder(items: MockExperience[], call: ExperienceCall): Applied {
  const ids = call.body?.ids as number[];
  const next = ids.map((orderedId, index) => ({
    ...items.find((item) => item.id === orderedId)!,
    sortOrder: index,
  }));
  return { next, reply: { status: 200, body: next } };
}

function applyUpdate(items: MockExperience[], call: ExperienceCall): Applied {
  const id = idOf(call);
  const next = items.map((item) => (item.id === id ? { ...item, ...call.body } : item));
  return { next, reply: { status: 200, body: next.find((item) => item.id === id) } };
}

function applyDefault(items: MockExperience[], call: ExperienceCall): Applied {
  if (call.method === 'GET') return { next: items, reply: { status: 200, body: items } };
  if (call.method === 'POST') return applyCreate(items, call);
  if (call.method === 'PATCH' && call.path === ORDER_API) return applyReorder(items, call);
  if (call.method === 'PATCH') return applyUpdate(items, call);
  const id = idOf(call);
  return { next: items.filter((item) => item.id !== id), reply: { status: 204 } };
}

/** 이 페이지에서 /api/admin/experiences** 요청을 가로채 가짜 서버로 답한다. 페이지를 열기 전에 부른다. */
export async function mockExperienceApi(
  page: Page,
  initial: readonly MockExperience[],
  responder: ExperienceResponder = () => undefined,
): Promise<ExperienceApiMock> {
  let items = initial.map((item) => ({ ...item }));
  const calls: ExperienceCall[] = [];
  await page.route(PATTERN, async (route) => {
    const request = route.request();
    const call: ExperienceCall = {
      method: request.method(),
      path: new URL(request.url()).pathname,
      body: readBody(route),
      headers: request.headers(),
    };
    calls.push(call);
    const custom = responder(call);
    const { next, reply } = custom ? { next: items, reply: custom } : applyDefault(items, call);
    items = next;
    if (reply.delayMs) await new Promise((resolve) => setTimeout(resolve, reply.delayMs));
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
  path: EXPERIENCES_API,
  timestamp: '1970-01-01T00:00:00.000Z',
  ...extra,
});

export const errorBody = (status: number, code: string) => ({
  statusCode: status,
  code,
  message: code,
  path: EXPERIENCES_API,
  timestamp: '1970-01-01T00:00:00.000Z',
});
