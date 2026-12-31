import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { components } from '@/generated/api-types';

/**
 * M4-06a ① 선작성: `/projects` 데이터 조회 (지시서 규약 2·3).
 * - loadProjects(): GET /api/projects(태그 projects). loadProjects(tech): GET /api/projects?tech=<slug>(태그 projects).
 * - loadTechStacks(): GET /api/tech-stacks?scope=PROJECT(태그 tech-stacks, M4-09b).
 * - 실패(4xx·5xx·연결 실패)는 빈 목록으로 바꾸지 않고 예외. 빈 배열 응답은 그대로 돌려준다.
 * - 둘 다 React cache: 같은 인자의 조회는 한 요청 안에서 한 번만 나간다(generateMetadata와 페이지가 나눠 쓴다).
 * 가정: 5xx·연결 실패는 createServerApi가 던지는 예외, 4xx는 data 없이 error·response로 돌아온다(lib/api/server.ts).
 * 가정: 테스트 환경의 React `cache`는 메모이즈하지 않으므로(서버 컴포넌트 밖) 같은 인자면 결과를 재사용하는 가짜로 바꿔 둔다.
 */

vi.mock('server-only', () => ({}));

type ProjectSummaryDto = components['schemas']['ProjectSummaryDto'];
type TechStackDto = components['schemas']['TechStackDto'];

const mocks = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock('@/lib/api/server', () => ({
  createServerApi: (tags: string[] = []) => ({
    GET: (path: string, init?: unknown) => mocks.get(tags, path, init),
  }),
}));

// 요청 하나(렌더 한 번) 동안만 유지되는 React cache를 흉내 낸다: 인자가 같으면 첫 호출의 결과를 돌려준다.
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>();
  return {
    ...actual,
    cache: <Args extends unknown[], Result>(fn: (...args: Args) => Result) => {
      const results = new Map<string, Result>();
      return (...args: Args): Result => {
        const key = JSON.stringify(args);
        if (!results.has(key)) results.set(key, fn(...args));
        return results.get(key) as Result;
      };
    },
  };
});

const MODULE_PATH = './project-list-api';

async function load() {
  return (await import(/* @vite-ignore */ MODULE_PATH)) as {
    loadProjects: (tech?: string) => Promise<ProjectSummaryDto[]>;
    loadTechStacks: () => Promise<TechStackDto[]>;
  };
}

const PROJECTS_PATH = '/api/projects';
const TECH_PATH = '/api/tech-stacks';

const project = (n: number): ProjectSummaryDto => ({
  slug: `project-${n}`,
  title: `Project ${n}`,
  summary: `요약 ${n}`,
  role: null,
  startedOn: null,
  endedOn: null,
  isFeatured: false,
  thumbnailUrl: `/uploads/dummy-${n}.png`,
  techStacks: [],
});
const tech = (n: number): TechStackDto => ({
  name: `Tech ${n}`,
  slug: `tech-${n}`,
  iconKey: 'typescript',
  category: null,
});

const ok = (body: unknown) => ({ data: body, response: { status: 200 } });
const clientError = (status: number) => ({
  data: undefined,
  error: { code: 'DUMMY', message: 'dummy', statusCode: status },
  response: { status },
});

const callsTo = (path: string) => mocks.get.mock.calls.filter((call) => call[1] === path);
const queryOf = (call: unknown[]) =>
  (call[2] as { params?: { query?: Record<string, unknown> } } | undefined)?.params?.query;

beforeEach(() => {
  mocks.get.mockReset();
  vi.resetModules();
});

describe('loadProjects (규약 2)', () => {
  it('필터가 없으면 태그 projects로 GET /api/projects를 부르고 tech 쿼리를 붙이지 않는다', async () => {
    mocks.get.mockResolvedValue(ok([project(1), project(2)]));
    const { loadProjects } = await load();

    await expect(loadProjects()).resolves.toEqual([project(1), project(2)]);

    const [call] = callsTo(PROJECTS_PATH);
    expect(call![0]).toEqual(['projects']);
    expect(queryOf(call!)?.tech).toBeUndefined();
  });

  it('tech가 있으면 태그 projects로 GET /api/projects?tech=<slug>를 부른다', async () => {
    mocks.get.mockResolvedValue(ok([project(1)]));
    const { loadProjects } = await load();

    await loadProjects('typescript');

    const [call] = callsTo(PROJECTS_PATH);
    expect(call![0]).toEqual(['projects']);
    expect(queryOf(call!)).toMatchObject({ tech: 'typescript' });
  });

  it('API 순서 그대로 돌려주고 개수를 줄이지 않는다', async () => {
    const many = [5, 4, 3, 2, 1, 9, 8].map(project);
    mocks.get.mockResolvedValue(ok(many));
    const { loadProjects } = await load();

    expect((await loadProjects()).map((item) => item.slug)).toEqual(many.map((item) => item.slug));
  });

  it('빈 배열은 예외 없이 빈 배열로 돌려준다', async () => {
    mocks.get.mockResolvedValue(ok([]));
    const { loadProjects } = await load();

    await expect(loadProjects('typescript')).resolves.toEqual([]);
  });
});

describe('loadTechStacks (규약 2)', () => {
  // M4-09b 규약 6: 프로젝트 화면의 필터 칩은 프로젝트용 기술스택 목록(scope=PROJECT)으로 만든다.
  it('태그 tech-stacks로 GET /api/tech-stacks?scope=PROJECT를 부르고 home 쿼리를 붙이지 않는다', async () => {
    mocks.get.mockResolvedValue(ok([tech(1), tech(2)]));
    const { loadTechStacks } = await load();

    await expect(loadTechStacks()).resolves.toEqual([tech(1), tech(2)]);

    const [call] = callsTo(TECH_PATH);
    expect(call![0]).toEqual(['tech-stacks']);
    expect(queryOf(call!)).toEqual({ scope: 'PROJECT' });
  });

  it('빈 배열은 예외 없이 빈 배열로 돌려준다', async () => {
    mocks.get.mockResolvedValue(ok([]));
    const { loadTechStacks } = await load();

    await expect(loadTechStacks()).resolves.toEqual([]);
  });
});

describe('조회 실패는 예외다 (규약 3)', () => {
  it.each([400, 401, 403, 404, 429])(
    '프로젝트 목록이 %i이면 빈 목록으로 바꾸지 않고 예외다',
    async (status) => {
      mocks.get.mockResolvedValue(clientError(status));
      const { loadProjects } = await load();

      await expect(loadProjects()).rejects.toThrow();
    },
  );

  it.each([400, 404])('필터 조회가 %i이어도 예외다', async (status) => {
    mocks.get.mockResolvedValue(clientError(status));
    const { loadProjects } = await load();

    await expect(loadProjects('typescript')).rejects.toThrow();
  });

  it.each([400, 401, 404, 429])('기술 목록이 %i이면 예외다', async (status) => {
    mocks.get.mockResolvedValue(clientError(status));
    const { loadTechStacks } = await load();

    await expect(loadTechStacks()).rejects.toThrow();
  });

  it('응답에 data가 없으면(본문 없음) 예외다', async () => {
    mocks.get.mockResolvedValue({ response: { status: 200 } });
    const { loadProjects, loadTechStacks } = await load();

    await expect(loadProjects()).rejects.toThrow();
    await expect(loadTechStacks()).rejects.toThrow();
  });

  it('5xx·연결 실패(클라이언트가 던진 예외)는 그대로 예외다', async () => {
    mocks.get.mockRejectedValue(new Error('API 서버 오류: 503'));
    const { loadProjects, loadTechStacks } = await load();

    await expect(loadProjects()).rejects.toThrow('503');
    await expect(loadTechStacks()).rejects.toThrow('503');
  });
});

describe('같은 요청 안에서 조회를 나눠 쓴다 (규약 2, React cache)', () => {
  it('같은 tech로 loadProjects를 두 번 불러도 요청은 한 번이다', async () => {
    mocks.get.mockResolvedValue(ok([project(1)]));
    const { loadProjects } = await load();

    await Promise.all([loadProjects('typescript'), loadProjects('typescript')]);

    expect(callsTo(PROJECTS_PATH)).toHaveLength(1);
  });

  it('필터 없는 loadProjects도 두 번 불러도 요청은 한 번이다', async () => {
    mocks.get.mockResolvedValue(ok([project(1)]));
    const { loadProjects } = await load();

    await loadProjects();
    await loadProjects();

    expect(callsTo(PROJECTS_PATH)).toHaveLength(1);
  });

  it('loadTechStacks를 두 번 불러도 요청은 한 번이다', async () => {
    mocks.get.mockResolvedValue(ok([tech(1)]));
    const { loadTechStacks } = await load();

    await loadTechStacks();
    await loadTechStacks();

    expect(callsTo(TECH_PATH)).toHaveLength(1);
  });

  it('인자가 다르면(전체 목록과 필터 목록) 따로 조회한다', async () => {
    mocks.get.mockResolvedValue(ok([project(1)]));
    const { loadProjects } = await load();

    await loadProjects();
    await loadProjects('typescript');

    expect(callsTo(PROJECTS_PATH)).toHaveLength(2);
  });
});
