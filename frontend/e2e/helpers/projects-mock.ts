import type { Page, Route } from '@playwright/test';
import { FIXED_PROJECT_TECH_STACKS } from './tech-stacks-mock';

// M4-10b: 관리자 프로젝트 API 흉내. 경력 흉내(experiences-mock.ts)와 같은 방식이다.
// 프로젝트 화면 E2E·axe·시각 회귀는 테스트마다 page.route로 이 흉내를 붙여 병렬 테스트가 서로 영향을 주지 않게 한다.
// 상태(목록)는 호출 한 번(mockProjectApi)마다 따로 가지며 다른 페이지·테스트와 공유하지 않는다.
// - 늦은 응답은 시간 지연이 아니라 hold()로 붙잡았다가 테스트가 release()로 푼다.
// - 고를 수 있는 기술스택은 tech-stacks-mock.ts의 mockTechStackApi(PROJECT 목록)가, 미디어 API는 픽스처 서버가 받는다.

export interface MockProjectTech {
  id: number;
  name: string;
  slug: string;
  iconKey: string;
}

export interface MockProject {
  id: number;
  slug: string;
  title: string;
  summary: string;
  thumbnailUrl: string | null;
  isPublished: boolean;
  isFeatured: boolean;
  sortOrder: number;
  updatedAt: string;
  contentMd: string | null;
  role: string | null;
  startedOn: string | null;
  endedOn: string | null;
  githubUrl: string | null;
  demoUrl: string | null;
  techStacks: MockProjectTech[];
}

export interface ProjectCall {
  method: string;
  /** 쿼리를 뺀 경로(예: /api/admin/projects/3). */
  path: string;
  body: Record<string, unknown> | undefined;
  headers: Record<string, string>;
}

export interface MockReply {
  status: number;
  body?: unknown;
}

/** 값을 돌려주면 그 응답을 쓰고, undefined면 기본 흉내(목록을 바꾸고 정상 응답)를 쓴다. */
export type ProjectResponder = (call: ProjectCall) => MockReply | undefined;

export interface ProjectApiMock {
  calls: ProjectCall[];
  /** 지금 서버 쪽 목록(복사본). */
  items(): MockProject[];
  /** 서버 쪽 목록을 바로 바꾼다(다른 탭에서 바뀐 것처럼). */
  replaceItems(next: MockProject[]): void;
  /** 변경 요청만 센다(GET 제외). */
  changes(): ProjectCall[];
  /** 그 메서드의 요청이 응답을 받기 전에 멈춰 선다. 돌려준 함수를 부르면 한꺼번에 처리한다. */
  hold(method: string): () => void;
}

export const PROJECTS_API = '/api/admin/projects';
export const PROJECTS_ORDER_API = `${PROJECTS_API}/order`;
const PATTERN = `**${PROJECTS_API}**`;
// 화면에 보이는 수정일을 고정한다(실행마다 같은 화면).
const FIXED_UPDATED_AT = '2026-11-30T16:30:00.000Z';

export const FIXED_THUMBNAIL_URL = '/uploads/fixtures/cover-indigo.png';
export const FIXED_THUMBNAIL_URL_2 = '/uploads/fixtures/cover-emerald.png';

const FIXED_PROJECT_TECHS: MockProjectTech[] = FIXED_PROJECT_TECH_STACKS.map(
  ({ id, name, slug, iconKey }) => ({ id, name, slug, iconKey }),
);
const techOf = (id: number) => FIXED_PROJECT_TECHS.find((tech) => tech.id === id)!;

export const makeProject = (
  id: number,
  title: string,
  extra: Partial<MockProject> = {},
): MockProject => ({
  id,
  slug: `project-${id}`,
  title,
  summary: `${title} 요약`,
  thumbnailUrl: null,
  isPublished: false,
  isFeatured: false,
  sortOrder: id - 1,
  updatedAt: FIXED_UPDATED_AT,
  contentMd: null,
  role: null,
  startedOn: null,
  endedOn: null,
  githubUrl: null,
  demoUrl: null,
  techStacks: [],
  ...extra,
});

const FIXED_BODY = [
  '## 개요',
  '',
  '첫 문단입니다. **굵게**와 `인라인 코드`를 담았습니다.',
  '',
  '## 성과',
  '',
  '- 첫째 항목',
].join('\n');

/** 편집 화면용 고정 상세: 모든 필드를 채우고 기술 4개를 서버 순서와 다르게 고른다(PostgreSQL → Spring Boot → Java → Docker). */
export const FIXED_PROJECT_DETAIL: MockProject = makeProject(1, 'Alpha 플랫폼', {
  slug: 'alpha-platform',
  summary: '고정된 한 줄 요약입니다.',
  thumbnailUrl: FIXED_THUMBNAIL_URL,
  isPublished: true,
  isFeatured: true,
  contentMd: FIXED_BODY,
  role: 'Backend Developer',
  startedOn: '2025-03-01',
  endedOn: '2025-07-31',
  githubUrl: 'https://git.example.com/alpha',
  demoUrl: 'https://demo.example.com/alpha',
  techStacks: [102, 101, 104, 103].map(techOf),
});

/** 목록 화면용 고정 목록: 공개·비공개·Featured, 썸네일 있음 2개·없음 2개, 긴 제목 1개. */
export const FIXED_PROJECTS: readonly MockProject[] = [
  FIXED_PROJECT_DETAIL,
  makeProject(2, 'Beta 도구'),
  makeProject(3, 'Gamma 서비스', { isPublished: true, thumbnailUrl: FIXED_THUMBNAIL_URL_2 }),
  makeProject(
    4,
    '아주 긴 프로젝트 제목을 좁은 화면에서도 표 안에서 보여 주는지 확인하려고 길게 쓴 제목입니다',
    { isFeatured: true },
  ),
];

/** 목록 응답은 상세 전용 필드를 담지 않는다. */
const listItemOf = (project: MockProject) => ({
  id: project.id,
  slug: project.slug,
  title: project.title,
  summary: project.summary,
  thumbnailUrl: project.thumbnailUrl,
  isPublished: project.isPublished,
  isFeatured: project.isFeatured,
  sortOrder: project.sortOrder,
  updatedAt: project.updatedAt,
});

export const errorBody = (status: number, code: string, extra: Record<string, unknown> = {}) => ({
  statusCode: status,
  code,
  message: code,
  path: PROJECTS_API,
  timestamp: '1970-01-01T00:00:00.000Z',
  ...extra,
});
export const errorReply = (status: number, code: string): MockReply => ({
  status,
  body: errorBody(status, code),
});
/** 순서 409: 최신 목록(items)을 담는다. 재조회도 같은 목록을 주게 replaceItems를 함께 부른다. */
export const orderOutdatedReply = (items: MockProject[]): MockReply => ({
  status: 409,
  body: errorBody(409, 'PROJECT_ORDER_OUTDATED', { items: items.map(listItemOf) }),
});

function readBody(route: Route): Record<string, unknown> | undefined {
  const raw = route.request().postData();
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : undefined;
}

type Applied = { next: MockProject[]; reply: MockReply };

const idOf = (call: ProjectCall) => Number(/\/(\d+)$/.exec(call.path)?.[1]);

function merged(project: MockProject, body: Record<string, unknown>): MockProject {
  const { techStackIds, ...fields } = body as { techStackIds?: number[] };
  return {
    ...project,
    ...fields,
    ...(techStackIds && { techStacks: techStackIds.map(techOf) }),
  };
}

function applyCreate(items: MockProject[], call: ProjectCall): Applied {
  const id = Math.max(0, ...items.map((item) => item.id)) + 1;
  const base = makeProject(id, '', { slug: `made-by-server-${id}`, sortOrder: items.length });
  const created = merged(base, call.body ?? {});
  return { next: [...items, created], reply: { status: 201, body: created } };
}

function applyReorder(items: MockProject[], call: ProjectCall): Applied {
  const next = (call.body?.ids as number[]).map((orderedId, index) => ({
    ...items.find((item) => item.id === orderedId)!,
    sortOrder: index,
  }));
  return { next, reply: { status: 200, body: next.map(listItemOf) } };
}

function applyToOne(items: MockProject[], call: ProjectCall): Applied {
  const id = idOf(call);
  const project = items.find((item) => item.id === id);
  if (!project) return { next: items, reply: errorReply(404, 'PROJECT_NOT_FOUND') };
  if (call.method === 'GET') return { next: items, reply: { status: 200, body: project } };
  if (call.method === 'DELETE') {
    return { next: items.filter((item) => item.id !== id), reply: { status: 204 } };
  }
  const updated = merged(project, call.body ?? {});
  return {
    next: items.map((item) => (item.id === id ? updated : item)),
    reply: { status: 200, body: updated },
  };
}

function applyDefault(items: MockProject[], call: ProjectCall): Applied {
  if (call.path === PROJECTS_ORDER_API) return applyReorder(items, call);
  if (call.path !== PROJECTS_API) return applyToOne(items, call);
  if (call.method === 'POST') return applyCreate(items, call);
  return { next: items, reply: { status: 200, body: items.map(listItemOf) } };
}

/** 이 페이지에서 /api/admin/projects** 요청을 가로채 가짜 서버로 답한다. 페이지를 열기 전에 부른다. */
export async function mockProjectApi(
  page: Page,
  initial: readonly MockProject[] = FIXED_PROJECTS,
  responder: ProjectResponder = () => undefined,
): Promise<ProjectApiMock> {
  let items = initial.map((item) => ({ ...item }));
  const calls: ProjectCall[] = [];
  const gates = new Map<string, Promise<void>>();
  await page.route(PATTERN, async (route) => {
    const request = route.request();
    const call: ProjectCall = {
      method: request.method(),
      path: new URL(request.url()).pathname,
      body: readBody(route),
      headers: request.headers(),
    };
    calls.push(call);
    await gates.get(call.method);
    const custom = responder(call);
    const { next, reply } = custom ? { next: items, reply: custom } : applyDefault(items, call);
    if (!custom) items = next;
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
    hold: (method) => {
      let open: () => void = () => {};
      gates.set(method, new Promise<void>((resolve) => (open = resolve)));
      return () => {
        gates.delete(method);
        open();
      };
    },
  };
}
