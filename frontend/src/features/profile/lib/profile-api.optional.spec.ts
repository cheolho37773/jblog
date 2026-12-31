import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { components } from '@/generated/api-types';

/**
 * M4-07b ① 선작성: 실패를 삼키는 프로필 조회 loadOptionalProfile (지시서 동작 규약 1·2).
 * - 프로필이 없거나(404) 조회가 어떤 식으로 실패해도(4xx·5xx·연결 실패·빈 본문) null이다. 예외를 올리지 않는다.
 * - 안에서 loadProfile()을 부르므로 한 요청 안의 프로필 조회는 1번이다(Footer + 글 하단 + /about이 나눠 쓴다).
 * - 실패 원인·응답 본문은 기록하지 않는다. loadProfile의 동작(실패는 예외)은 그대로다 — /about과 Home이 계속 쓴다.
 * 테스트 환경의 React cache는 메모이즈하지 않아 profile-api.spec처럼 가짜로 바꾼다.
 */

vi.mock('server-only', () => ({}));

type ProfileDto = components['schemas']['ProfileDto'];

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

// 구현 전에도 파일이 컴파일되도록 경로를 변수로 둔다(없으면 각 테스트가 export 없음으로 실패한다).
const MODULE_PATH = './profile-api';

async function load() {
  return (await import(/* @vite-ignore */ MODULE_PATH)) as {
    loadProfile: () => Promise<ProfileDto | null>;
    loadOptionalProfile: () => Promise<ProfileDto | null>;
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
  socialLinks: [{ type: 'github', url: 'https://github.example.invalid/dummy' }],
};

const BODY_MARKER = 'dummy-body-marker-not-secret';
const ok = (body: unknown) => ({ data: body, response: { status: 200 } });
const failed = (status: number, code = 'DUMMY') => ({
  data: undefined,
  error: { code, message: BODY_MARKER, statusCode: status },
  response: { status },
});

let logSpies: ReturnType<typeof vi.spyOn>[];

beforeEach(() => {
  mocks.get.mockReset();
  mocks.createServerApi.mockReset();
  vi.resetModules();
  logSpies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) =>
    vi.spyOn(console, method).mockImplementation(() => undefined),
  );
});

afterEach(() => {
  logSpies.forEach((spy) => spy.mockRestore());
});

describe('loadOptionalProfile: 성공', () => {
  it('태그 profile로 GET /api/profile을 한 번 부르고 프로필을 돌려준다', async () => {
    mocks.get.mockResolvedValue(ok(PROFILE));
    const { loadOptionalProfile } = await load();

    await expect(loadOptionalProfile()).resolves.toEqual(PROFILE);

    expect(mocks.get).toHaveBeenCalledTimes(1);
    const [tags, path] = mocks.get.mock.calls[0] as [string[], string];
    expect(tags).toEqual(['profile']);
    expect(path).toBe('/api/profile');
  });
});

describe('loadOptionalProfile: 없거나 실패하면 null (예외를 올리지 않는다)', () => {
  it('404 + PROFILE_NOT_FOUND(아직 프로필이 없음)는 null이다', async () => {
    mocks.get.mockResolvedValue(failed(404, 'PROFILE_NOT_FOUND'));
    const { loadOptionalProfile } = await load();

    await expect(loadOptionalProfile()).resolves.toBeNull();
  });

  it('코드가 다른 404·오류 본문 없는 404도 null이다', async () => {
    const { loadOptionalProfile } = await load();
    mocks.get.mockResolvedValueOnce(failed(404, 'NOT_FOUND'));
    await expect(loadOptionalProfile()).resolves.toBeNull();

    vi.resetModules();
    mocks.get.mockResolvedValueOnce({ data: undefined, response: { status: 404 } });
    const again = await load();
    await expect(again.loadOptionalProfile()).resolves.toBeNull();
  });

  it.each([400, 401, 403, 429])('4xx(%i)는 null이다', async (status) => {
    mocks.get.mockResolvedValue(failed(status));
    const { loadOptionalProfile } = await load();

    await expect(loadOptionalProfile()).resolves.toBeNull();
  });

  it.each([500, 502, 503])(
    '5xx(%i, createServerApi 계층이 예외로 올린 것)는 null이다',
    async (status) => {
      mocks.get.mockRejectedValue(new Error(`API 서버 오류: ${status}`));
      const { loadOptionalProfile } = await load();

      await expect(loadOptionalProfile()).resolves.toBeNull();
    },
  );

  it('5xx 응답이 data 없이 그대로 돌아와도 null이다', async () => {
    mocks.get.mockResolvedValue(failed(503));
    const { loadOptionalProfile } = await load();

    await expect(loadOptionalProfile()).resolves.toBeNull();
  });

  it('연결 실패(fetch 예외)는 null이다', async () => {
    mocks.get.mockRejectedValue(new TypeError('fetch failed'));
    const { loadOptionalProfile } = await load();

    await expect(loadOptionalProfile()).resolves.toBeNull();
  });

  it('200인데 본문이 비어 있어도 null이다', async () => {
    mocks.get.mockResolvedValue({ data: undefined, response: { status: 200 } });
    const { loadOptionalProfile } = await load();

    await expect(loadOptionalProfile()).resolves.toBeNull();
  });

  it('createServerApi를 만드는 단계에서 던져도 null이다', async () => {
    mocks.createServerApi.mockImplementation(() => {
      throw new Error('설정 오류');
    });
    const { loadOptionalProfile } = await load();

    await expect(loadOptionalProfile()).resolves.toBeNull();
  });
});

describe('loadOptionalProfile: 한 요청에서 프로필 조회는 한 번 (규약 1)', () => {
  it('두 번 불러도 GET은 한 번이다', async () => {
    mocks.get.mockResolvedValue(ok(PROFILE));
    const { loadOptionalProfile } = await load();

    const [first, second] = await Promise.all([loadOptionalProfile(), loadOptionalProfile()]);

    expect(first).toEqual(PROFILE);
    expect(second).toEqual(PROFILE);
    expect(mocks.get).toHaveBeenCalledTimes(1);
  });

  it('loadProfile과 loadOptionalProfile을 섞어 불러도 GET은 한 번이다(Footer + 글 하단 + /about)', async () => {
    mocks.get.mockResolvedValue(ok(PROFILE));
    const { loadProfile, loadOptionalProfile } = await load();

    await Promise.all([loadOptionalProfile(), loadProfile(), loadOptionalProfile()]);

    expect(mocks.get).toHaveBeenCalledTimes(1);
  });

  it('실패(null)도 같은 요청 안에서는 다시 조회하지 않는다', async () => {
    mocks.get.mockRejectedValue(new TypeError('fetch failed'));
    const { loadOptionalProfile } = await load();

    await Promise.all([loadOptionalProfile(), loadOptionalProfile()]);

    expect(mocks.get).toHaveBeenCalledTimes(1);
  });

  it('프로필 없음(404)도 한 번만 조회한다', async () => {
    mocks.get.mockResolvedValue(failed(404, 'PROFILE_NOT_FOUND'));
    const { loadOptionalProfile } = await load();

    await Promise.all([loadOptionalProfile(), loadOptionalProfile()]);

    expect(mocks.get).toHaveBeenCalledTimes(1);
  });
});

describe('loadOptionalProfile: 기록과 기존 조회', () => {
  it('실패 원인·응답 본문을 기록하지 않는다', async () => {
    mocks.get.mockResolvedValue(failed(500));
    const { loadOptionalProfile } = await load();
    await loadOptionalProfile();

    vi.resetModules();
    mocks.get.mockRejectedValue(new Error(BODY_MARKER));
    const again = await load();
    await again.loadOptionalProfile();

    for (const spy of logSpies) expect(spy).not.toHaveBeenCalled();
  });

  it('loadProfile은 그대로 실패를 예외로 올린다(/about과 Home은 계속 오류 화면)', async () => {
    mocks.get.mockResolvedValue(failed(500));
    const { loadProfile } = await load();

    await expect(loadProfile()).rejects.toThrow();
  });

  it('loadProfile은 프로필 없음(404 + PROFILE_NOT_FOUND)만 null이고 연결 실패는 예외다', async () => {
    mocks.get.mockResolvedValue(failed(404, 'PROFILE_NOT_FOUND'));
    const first = await load();
    await expect(first.loadProfile()).resolves.toBeNull();

    vi.resetModules();
    mocks.get.mockRejectedValue(new TypeError('fetch failed'));
    const second = await load();
    await expect(second.loadProfile()).rejects.toThrow('fetch failed');
  });
});
