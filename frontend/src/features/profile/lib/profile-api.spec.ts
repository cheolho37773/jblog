import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { components } from '@/generated/api-types';

/**
 * M4-07a ① 선작성: 프로필·경력 조회 loadProfile·loadExperiences (지시서 규약 1~3, 테스트 대상 인터페이스).
 * - loadProfile: GET /api/profile, 태그 ['profile']. 404 + PROFILE_NOT_FOUND만 null. 그 밖의 실패는 예외.
 * - loadExperiences: GET /api/experiences, 태그 ['experiences']. 빈 배열은 그대로, 실패(404 포함)는 예외.
 * - 둘 다 React cache로 한 요청 안에서 한 번만 나간다(generateMetadata와 페이지가 나눠 쓴다). 테스트 환경의 cache는 메모이즈하지 않아 가짜로 바꾼다.
 * 가정: 5xx·연결 실패는 createServerApi가 던지는 예외, 4xx는 data 없이 error·response로 돌아온다(load-home-portfolio.spec과 같다).
 */

vi.mock('server-only', () => ({}));

type ProfileDto = components['schemas']['ProfileDto'];
type ExperienceDto = components['schemas']['ExperienceDto'];
type TechStackDto = components['schemas']['TechStackDto'];

const mocks = vi.hoisted(() => ({ get: vi.fn(), createServerApi: vi.fn() }));

vi.mock('@/lib/api/server', () => ({
  createServerApi: (tags: string[] = []) => {
    mocks.createServerApi(tags);
    return { GET: (path: string, init?: unknown) => mocks.get(tags, path, init) };
  },
}));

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

const MODULE_PATH = './profile-api';

async function load() {
  return (await import(/* @vite-ignore */ MODULE_PATH)) as {
    loadProfile: () => Promise<ProfileDto | null>;
    loadExperiences: () => Promise<ExperienceDto[]>;
    loadAboutTechStacks: () => Promise<TechStackDto[]>;
  };
}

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

const experience = (id: number): ExperienceDto => ({
  id,
  company: `Company ${id}`,
  role: `Role ${id}`,
  startedOn: '2024-01-01',
  endedOn: null,
  logoUrl: null,
  description: `설명 ${id}`,
});

const ok = (body: unknown) => ({ data: body, response: { status: 200 } });
const failed = (status: number, code = 'DUMMY') => ({
  data: undefined,
  error: { code, message: 'dummy', statusCode: status },
  response: { status },
});

beforeEach(() => {
  mocks.get.mockReset();
  mocks.createServerApi.mockReset();
  vi.resetModules();
});

describe('loadProfile (규약 1·2·3)', () => {
  it('태그 profile로 GET /api/profile을 부르고 프로필을 돌려준다', async () => {
    mocks.get.mockResolvedValue(ok(PROFILE));
    const { loadProfile } = await load();

    await expect(loadProfile()).resolves.toEqual(PROFILE);

    expect(mocks.get).toHaveBeenCalledTimes(1);
    const [tags, path] = mocks.get.mock.calls[0] as [string[], string];
    expect(tags).toEqual(['profile']);
    expect(path).toBe('/api/profile');
  });

  it('404 + PROFILE_NOT_FOUND는 null이다(아직 프로필이 없는 것)', async () => {
    mocks.get.mockResolvedValue(failed(404, 'PROFILE_NOT_FOUND'));
    const { loadProfile } = await load();

    await expect(loadProfile()).resolves.toBeNull();
  });

  it('코드가 PROFILE_NOT_FOUND가 아닌 404는 없음이 아니라 예외다', async () => {
    mocks.get.mockResolvedValue(failed(404, 'NOT_FOUND'));
    const { loadProfile } = await load();

    await expect(loadProfile()).rejects.toThrow();
  });

  it('오류 본문이 없는 404도 예외다(없음으로 숨기지 않는다)', async () => {
    mocks.get.mockResolvedValue({ data: undefined, response: { status: 404 } });
    const { loadProfile } = await load();

    await expect(loadProfile()).rejects.toThrow();
  });

  it('PROFILE_NOT_FOUND 코드라도 404가 아니면 없음으로 보지 않는다', async () => {
    mocks.get.mockResolvedValue(failed(500, 'PROFILE_NOT_FOUND'));
    const { loadProfile } = await load();

    await expect(loadProfile()).rejects.toThrow();
  });

  it.each([400, 401, 403, 429, 500, 503])('상태 %i는 null이 아니라 예외다', async (status) => {
    mocks.get.mockResolvedValue(failed(status));
    const { loadProfile } = await load();

    await expect(loadProfile()).rejects.toThrow();
  });

  it('연결 실패(fetch 예외)는 그대로 던진다', async () => {
    mocks.get.mockRejectedValue(new Error('connect ECONNREFUSED'));
    const { loadProfile } = await load();

    await expect(loadProfile()).rejects.toThrow('connect ECONNREFUSED');
  });

  it('200인데 본문이 비어 있으면 예외다', async () => {
    mocks.get.mockResolvedValue({ data: undefined, response: { status: 200 } });
    const { loadProfile } = await load();

    await expect(loadProfile()).rejects.toThrow();
  });

  it('두 번 불러도(메타데이터·페이지) 조회는 한 번만 나간다', async () => {
    mocks.get.mockResolvedValue(ok(PROFILE));
    const { loadProfile } = await load();

    await Promise.all([loadProfile(), loadProfile()]);

    expect(mocks.get).toHaveBeenCalledTimes(1);
  });

  it('없음(null)도 한 요청 안에서는 다시 조회하지 않는다', async () => {
    mocks.get.mockResolvedValue(failed(404, 'PROFILE_NOT_FOUND'));
    const { loadProfile } = await load();

    await Promise.all([loadProfile(), loadProfile()]);

    expect(mocks.get).toHaveBeenCalledTimes(1);
  });
});

describe('loadExperiences (규약 1·2·3)', () => {
  it('태그 experiences로 GET /api/experiences를 부르고 API 순서 그대로 돌려준다', async () => {
    const items = [experience(3), experience(1), experience(2)];
    mocks.get.mockResolvedValue(ok(items));
    const { loadExperiences } = await load();

    await expect(loadExperiences()).resolves.toEqual(items);

    expect(mocks.get).toHaveBeenCalledTimes(1);
    const [tags, path] = mocks.get.mock.calls[0] as [string[], string];
    expect(tags).toEqual(['experiences']);
    expect(path).toBe('/api/experiences');
  });

  it('경력이 0개면 빈 배열 그대로다', async () => {
    mocks.get.mockResolvedValue(ok([]));
    const { loadExperiences } = await load();

    await expect(loadExperiences()).resolves.toEqual([]);
  });

  it.each([400, 401, 403, 404, 429, 500, 503])(
    '상태 %i는 빈 배열이 아니라 예외다',
    async (status) => {
      mocks.get.mockResolvedValue(failed(status));
      const { loadExperiences } = await load();

      await expect(loadExperiences()).rejects.toThrow();
    },
  );

  it('연결 실패(fetch 예외)는 그대로 던진다', async () => {
    mocks.get.mockRejectedValue(new Error('connect ECONNREFUSED'));
    const { loadExperiences } = await load();

    await expect(loadExperiences()).rejects.toThrow('connect ECONNREFUSED');
  });

  it('200인데 본문이 비어 있으면 예외다', async () => {
    mocks.get.mockResolvedValue({ data: undefined, response: { status: 200 } });
    const { loadExperiences } = await load();

    await expect(loadExperiences()).rejects.toThrow();
  });

  it('두 번 불러도 조회는 한 번만 나간다', async () => {
    mocks.get.mockResolvedValue(ok([experience(1)]));
    const { loadExperiences } = await load();

    await Promise.all([loadExperiences(), loadExperiences()]);

    expect(mocks.get).toHaveBeenCalledTimes(1);
  });

  it('프로필 조회와 경력 조회는 서로의 요청을 가로채지 않는다', async () => {
    mocks.get.mockImplementation(async (_tags: string[], path: string) =>
      path === '/api/profile' ? ok(PROFILE) : ok([experience(1)]),
    );
    const { loadProfile, loadExperiences } = await load();

    const [profile, experiences] = await Promise.all([loadProfile(), loadExperiences()]);

    expect(profile).toEqual(PROFILE);
    expect(experiences).toEqual([experience(1)]);
    expect(mocks.get).toHaveBeenCalledTimes(2);
  });
});

// M4-09b: About 화면의 기술 로고는 About용 목록이다(프로젝트 화면의 scope=PROJECT 조회와 섞이지 않는다).
describe('loadAboutTechStacks (M4-09b)', () => {
  const TECHS: TechStackDto[] = [
    { name: 'Go', slug: 'go', iconKey: 'go', category: null },
    { name: 'Rust', slug: 'rust', iconKey: 'rust', category: 'Language' },
  ];

  it('태그 tech-stacks로 GET /api/tech-stacks?scope=ABOUT을 부르고 API 순서 그대로 돌려준다', async () => {
    mocks.get.mockResolvedValue(ok(TECHS));
    const { loadAboutTechStacks } = await load();

    await expect(loadAboutTechStacks()).resolves.toEqual(TECHS);

    const [call] = mocks.get.mock.calls;
    expect(call![0]).toEqual(['tech-stacks']);
    expect(call![1]).toBe('/api/tech-stacks');
    expect((call![2] as { params?: { query?: unknown } }).params?.query).toEqual({
      scope: 'ABOUT',
    });
  });

  it('빈 배열은 그대로 돌려준다', async () => {
    mocks.get.mockResolvedValue(ok([]));
    const { loadAboutTechStacks } = await load();

    await expect(loadAboutTechStacks()).resolves.toEqual([]);
  });

  it.each([400, 401, 404, 429, 500, 503])('상태 %i는 빈 목록이 아니라 예외다', async (status) => {
    mocks.get.mockResolvedValue(failed(status));
    const { loadAboutTechStacks } = await load();

    await expect(loadAboutTechStacks()).rejects.toThrow();
  });

  it('연결 실패(fetch 예외)는 그대로 던진다', async () => {
    mocks.get.mockRejectedValue(new Error('API 서버 오류: 503'));
    const { loadAboutTechStacks } = await load();

    await expect(loadAboutTechStacks()).rejects.toThrow('503');
  });

  it('본문이 비어 있으면 예외다', async () => {
    mocks.get.mockResolvedValue({ response: { status: 200 } });
    const { loadAboutTechStacks } = await load();

    await expect(loadAboutTechStacks()).rejects.toThrow();
  });

  it('두 번 불러도 한 요청 안에서는 조회가 한 번만 나간다', async () => {
    mocks.get.mockResolvedValue(ok(TECHS));
    const { loadAboutTechStacks } = await load();

    await loadAboutTechStacks();
    await loadAboutTechStacks();

    expect(mocks.get).toHaveBeenCalledTimes(1);
  });
});
