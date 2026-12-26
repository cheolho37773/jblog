import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { components } from '@/generated/api-types';

/**
 * M4-05c ① 선작성: Home 포트폴리오 데이터 조회 loadHomePortfolio (지시서 동작 규약 2·3).
 * - 켠 섹션만 병렬 조회: GET /api/profile(태그 profile), /api/tech-stacks?home=true(tech-stacks), /api/projects?featured=true(projects).
 * - 프로필 404 + PROFILE_NOT_FOUND → null. 그 밖의 4xx·5xx·연결 실패는 세 조회 모두 예외. 빈 배열은 그대로.
 * - 프로젝트는 API 순서의 앞 4개.
 * 가정: 5xx·연결 실패는 createServerApi가 던지는 예외로 나타난다(lib/api/server.ts). 4xx는 data 없이 error·response로 돌아온다.
 */

vi.mock('server-only', () => ({}));

type ProfileDto = components['schemas']['ProfileDto'];
type TechStackDto = components['schemas']['TechStackDto'];
type ProjectSummaryDto = components['schemas']['ProjectSummaryDto'];
type HomeSections = { profile: boolean; techStacks: boolean; projects: boolean };
type Loaded = {
  profile: ProfileDto | null;
  techStacks: TechStackDto[];
  projects: ProjectSummaryDto[];
};

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  loadHomeSections: vi.fn(),
}));

vi.mock('@/lib/api/server', () => ({
  createServerApi: (tags: string[] = []) => ({
    GET: (path: string, init?: unknown) => mocks.get(tags, path, init),
  }),
}));
vi.mock('@/features/site-settings/lib/load-home-sections', () => ({
  loadHomeSections: mocks.loadHomeSections,
}));

// 구현 전에도 파일이 컴파일되도록 경로를 변수로 둔다.
const MODULE_PATH = './load-home-portfolio';

async function load() {
  return (await import(/* @vite-ignore */ MODULE_PATH)) as {
    loadHomePortfolio: () => Promise<Loaded>;
  };
}

const ALL_ON: HomeSections = { profile: true, techStacks: true, projects: true };
const PROFILE_PATH = '/api/profile';
const TECH_PATH = '/api/tech-stacks';
const PROJECTS_PATH = '/api/projects';

const PROFILE: ProfileDto = {
  name: 'Dummy Kim',
  title: 'Backend Developer',
  headline: '더미 **헤드라인**',
  intro: '더미 소개',
  bio: '더미 약력',
  email: 'dummy@example.com',
  avatarUrl: null,
  resumeUrl: null,
  socialLinks: [],
};

const tech = (n: number): TechStackDto => ({
  name: `Tech ${n}`,
  slug: `tech-${n}`,
  iconKey: 'typescript',
  category: null,
});

const project = (n: number): ProjectSummaryDto => ({
  slug: `project-${n}`,
  title: `Project ${n}`,
  summary: `요약 ${n}`,
  role: null,
  startedOn: null,
  endedOn: null,
  isFeatured: true,
  thumbnailUrl: `/uploads/dummy-${n}.png`,
  techStacks: [],
});

const ok = (body: unknown) => ({ data: body, response: { status: 200 } });
const clientError = (status: number, code: string) => ({
  data: undefined,
  error: { code, message: 'dummy', statusCode: status },
  response: { status },
});

/** 경로별 응답을 정한다. 지정하지 않은 경로는 성공(빈 값)이다. */
function route(responses: { profile?: unknown; tech?: unknown; projects?: unknown }) {
  mocks.get.mockImplementation(async (_tags: string[], path: string) => {
    if (path === PROFILE_PATH) return responses.profile ?? ok(PROFILE);
    if (path === TECH_PATH) return responses.tech ?? ok([tech(1)]);
    if (path === PROJECTS_PATH) return responses.projects ?? ok([project(1)]);
    throw new Error(`예상 밖 경로: ${path}`);
  });
}

const pathsRequested = () => mocks.get.mock.calls.map((call) => call[1] as string);
const callTo = (path: string) => mocks.get.mock.calls.find((call) => call[1] === path);

beforeEach(() => {
  mocks.get.mockReset();
  mocks.loadHomeSections.mockReset();
  mocks.loadHomeSections.mockResolvedValue(ALL_ON);
  vi.resetModules();
});

describe('loadHomePortfolio: 켠 섹션 조회 (규약 2)', () => {
  it('세 섹션이 모두 켜져 있으면 프로필·기술스택·프로젝트를 조회해 돌려준다', async () => {
    route({ profile: ok(PROFILE), tech: ok([tech(1), tech(2)]), projects: ok([project(1)]) });
    const { loadHomePortfolio } = await load();

    await expect(loadHomePortfolio()).resolves.toEqual({
      profile: PROFILE,
      techStacks: [tech(1), tech(2)],
      projects: [project(1)],
    });
  });

  it('프로필은 태그 profile로 GET /api/profile을 부른다', async () => {
    route({});
    const { loadHomePortfolio } = await load();

    await loadHomePortfolio();

    expect(callTo(PROFILE_PATH)![0]).toEqual(['profile']);
  });

  it('기술스택은 태그 tech-stacks로 GET /api/tech-stacks?home=true를 부른다', async () => {
    route({});
    const { loadHomePortfolio } = await load();

    await loadHomePortfolio();

    const call = callTo(TECH_PATH)!;
    expect(call[0]).toEqual(['tech-stacks']);
    expect(call[2]).toMatchObject({ params: { query: { home: 'true' } } });
  });

  it('프로젝트는 태그 projects로 GET /api/projects?featured=true를 부른다', async () => {
    route({});
    const { loadHomePortfolio } = await load();

    await loadHomePortfolio();

    const call = callTo(PROJECTS_PATH)!;
    expect(call[0]).toEqual(['projects']);
    expect(call[2]).toMatchObject({ params: { query: { featured: 'true' } } });
  });

  it.each([
    ['profile', { profile: false, techStacks: true, projects: true }, [TECH_PATH, PROJECTS_PATH]],
    [
      'techStacks',
      { profile: true, techStacks: false, projects: true },
      [PROFILE_PATH, PROJECTS_PATH],
    ],
    ['projects', { profile: true, techStacks: true, projects: false }, [PROFILE_PATH, TECH_PATH]],
  ])('%s 섹션이 꺼져 있으면 그 요청은 보내지 않는다', async (_name, sections, expectedPaths) => {
    mocks.loadHomeSections.mockResolvedValue(sections);
    route({});
    const { loadHomePortfolio } = await load();

    await loadHomePortfolio();

    expect(pathsRequested().sort()).toEqual([...expectedPaths].sort());
  });

  it('모두 꺼져 있으면 요청이 하나도 없고 빈 값을 돌려준다', async () => {
    mocks.loadHomeSections.mockResolvedValue({
      profile: false,
      techStacks: false,
      projects: false,
    });
    route({});
    const { loadHomePortfolio } = await load();

    await expect(loadHomePortfolio()).resolves.toEqual({
      profile: null,
      techStacks: [],
      projects: [],
    });
    expect(mocks.get).not.toHaveBeenCalled();
  });

  it('끈 섹션의 값은 비어 있다(프로필 null, 나머지 빈 배열)', async () => {
    mocks.loadHomeSections.mockResolvedValue({ profile: false, techStacks: true, projects: false });
    route({ tech: ok([tech(1)]) });
    const { loadHomePortfolio } = await load();

    await expect(loadHomePortfolio()).resolves.toEqual({
      profile: null,
      techStacks: [tech(1)],
      projects: [],
    });
  });
});

describe('loadHomePortfolio: 병렬 (규약 2)', () => {
  it('앞 요청이 끝나기 전에 세 요청이 모두 시작된다', async () => {
    mocks.get.mockImplementation(() => new Promise(() => undefined));
    const { loadHomePortfolio } = await load();

    void loadHomePortfolio();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(pathsRequested().sort()).toEqual([PROFILE_PATH, TECH_PATH, PROJECTS_PATH].sort());
  });
});

describe('loadHomePortfolio: 프로젝트는 앞 4개 (규약 13)', () => {
  it('API가 6개를 주면 순서 그대로 앞 4개만 돌려준다', async () => {
    const six = [1, 2, 3, 4, 5, 6].map(project);
    route({ projects: ok(six) });
    const { loadHomePortfolio } = await load();

    const { projects } = await loadHomePortfolio();

    expect(projects.map((item) => item.slug)).toEqual([
      'project-1',
      'project-2',
      'project-3',
      'project-4',
    ]);
  });

  it('4개 이하이면 전부 돌려준다', async () => {
    route({ projects: ok([project(1), project(2)]) });
    const { loadHomePortfolio } = await load();

    expect((await loadHomePortfolio()).projects).toHaveLength(2);
  });
});

describe('loadHomePortfolio: 없음 (규약 3)', () => {
  it('프로필이 404 PROFILE_NOT_FOUND이면 프로필만 null이고 나머지는 그대로다', async () => {
    route({
      profile: clientError(404, 'PROFILE_NOT_FOUND'),
      tech: ok([tech(1)]),
      projects: ok([project(1)]),
    });
    const { loadHomePortfolio } = await load();

    await expect(loadHomePortfolio()).resolves.toEqual({
      profile: null,
      techStacks: [tech(1)],
      projects: [project(1)],
    });
  });

  it('빈 배열(기술스택·프로젝트 0개)은 예외 없이 빈 배열로 돌려준다', async () => {
    route({ tech: ok([]), projects: ok([]) });
    const { loadHomePortfolio } = await load();

    await expect(loadHomePortfolio()).resolves.toMatchObject({ techStacks: [], projects: [] });
  });
});

describe('loadHomePortfolio: 그 밖의 실패는 예외 (규약 3)', () => {
  it('프로필이 404여도 코드가 PROFILE_NOT_FOUND가 아니면 예외다', async () => {
    route({ profile: clientError(404, 'NOT_FOUND') });
    const { loadHomePortfolio } = await load();

    await expect(loadHomePortfolio()).rejects.toThrow();
  });

  it('프로필이 404인데 오류 본문이 없으면 예외다', async () => {
    route({ profile: { data: undefined, response: { status: 404 } } });
    const { loadHomePortfolio } = await load();

    await expect(loadHomePortfolio()).rejects.toThrow();
  });

  it.each([400, 401, 403, 429])('프로필이 %i이면 예외다', async (status) => {
    route({ profile: clientError(status, 'PROFILE_NOT_FOUND') });
    const { loadHomePortfolio } = await load();

    await expect(loadHomePortfolio()).rejects.toThrow();
  });

  it('프로필이 5xx(예외)이면 그대로 예외다', async () => {
    mocks.get.mockImplementation(async (_tags: string[], path: string) => {
      if (path === PROFILE_PATH) throw new Error('API 서버 오류: 503');
      return ok(path === TECH_PATH ? [tech(1)] : [project(1)]);
    });
    const { loadHomePortfolio } = await load();

    await expect(loadHomePortfolio()).rejects.toThrow();
  });

  it.each([
    ['기술스택 4xx', { tech: clientError(400, 'VALIDATION_FAILED') }],
    ['기술스택 404', { tech: clientError(404, 'NOT_FOUND') }],
    ['프로젝트 4xx', { projects: clientError(400, 'VALIDATION_FAILED') }],
    ['프로젝트 404', { projects: clientError(404, 'NOT_FOUND') }],
    ['기술스택 data 없음', { tech: { response: { status: 200 } } }],
    ['프로젝트 data 없음', { projects: { response: { status: 200 } } }],
  ])('%s이면 예외다 (빈 배열로 바꾸지 않는다)', async (_name, responses) => {
    route(responses);
    const { loadHomePortfolio } = await load();

    await expect(loadHomePortfolio()).rejects.toThrow();
  });

  it.each([
    ['기술스택', TECH_PATH],
    ['프로젝트', PROJECTS_PATH],
  ])('%s 조회가 5xx·연결 실패(예외)이면 그대로 예외다', async (_name, failingPath) => {
    mocks.get.mockImplementation(async (_tags: string[], path: string) => {
      if (path === failingPath) throw new TypeError('fetch failed');
      return ok(path === PROFILE_PATH ? PROFILE : []);
    });
    const { loadHomePortfolio } = await load();

    await expect(loadHomePortfolio()).rejects.toThrow();
  });

  it('끈 섹션의 요청은 없으므로 그 실패도 없다(켠 것만 실패 대상)', async () => {
    mocks.loadHomeSections.mockResolvedValue({ profile: false, techStacks: true, projects: false });
    mocks.get.mockImplementation(async (_tags: string[], path: string) => {
      if (path === TECH_PATH) return ok([tech(1)]);
      throw new Error('끈 섹션 요청이 나갔다');
    });
    const { loadHomePortfolio } = await load();

    await expect(loadHomePortfolio()).resolves.toMatchObject({ techStacks: [tech(1)] });
  });
});
