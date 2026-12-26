import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { components } from '@/generated/api-types';

/**
 * M4-06b ① 선작성: 프로젝트 상세 조회 loadProjectDetail (지시서 규약 1·2).
 * - GET /internal/projects/{slug}, 태그 ['projects', 'project:<slug>'], 키 자리 채움 헤더는 호출 쪽이 넣고 실제 키는 createInternalApi가 덮어쓴다.
 * - 404는 notFound()(next/navigation의 실제 예외), 그 밖의 실패(401·4xx·5xx·연결 실패·빈 본문)는 404로 바꾸지 않고 예외.
 * - React cache: 같은 slug는 한 요청 안에서 한 번만 나간다(generateMetadata와 페이지가 나눠 쓴다). 테스트 환경의 cache는 메모이즈하지 않아 가짜로 바꾼다.
 */

vi.mock('server-only', () => ({}));

type Project = components['schemas']['InternalProjectDetailDto'];

const mocks = vi.hoisted(() => ({ get: vi.fn(), createInternalApi: vi.fn() }));

vi.mock('@/lib/api/server', () => ({
  createInternalApi: (tags: string[] = []) => {
    mocks.createInternalApi(tags);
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

const MODULE_PATH = './project-detail-api';

async function load() {
  return (await import(/* @vite-ignore */ MODULE_PATH)) as {
    loadProjectDetail: (slug: string) => Promise<Project>;
  };
}

const project = (slug: string): Project => ({
  slug,
  title: `프로젝트 ${slug}`,
  summary: '요약',
  role: null,
  startedOn: null,
  endedOn: null,
  isFeatured: false,
  thumbnailUrl: '/uploads/dummy.png',
  techStacks: [],
  githubUrl: null,
  demoUrl: null,
  contentMd: '본문',
  updatedAt: '2026-12-20T03:00:00.000Z',
});

const found = (slug: string) => ({ data: { project: project(slug) }, response: { status: 200 } });
const failed = (status: number) => ({
  data: undefined,
  error: { code: 'DUMMY', message: 'dummy', statusCode: status },
  response: { status },
});

type NotFoundError = { digest?: string };
async function caught(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  return undefined;
}

beforeEach(() => {
  mocks.get.mockReset();
  mocks.createInternalApi.mockReset();
  vi.resetModules();
});

describe('loadProjectDetail: 요청 (규약 1)', () => {
  it('GET /internal/projects/{slug}를 slug와 함께 부르고 프로젝트를 돌려준다', async () => {
    mocks.get.mockResolvedValue(found('my-project'));
    const { loadProjectDetail } = await load();

    const result = await loadProjectDetail('my-project');

    expect(result).toEqual(project('my-project'));
    const [, path, init] = mocks.get.mock.calls[0] as [
      string[],
      string,
      { params: { path: { slug: string } } },
    ];
    expect(path).toBe('/internal/projects/{slug}');
    expect(init.params.path.slug).toBe('my-project');
  });

  it("캐시 태그는 ['projects', 'project:<slug>']이다", async () => {
    mocks.get.mockResolvedValue(found('my-project'));
    const { loadProjectDetail } = await load();

    await loadProjectDetail('my-project');

    expect(mocks.createInternalApi).toHaveBeenCalledWith(['projects', 'project:my-project']);
  });

  it('같은 slug를 두 번 불러도(메타데이터·페이지) 내부 API는 한 번만 나간다', async () => {
    mocks.get.mockResolvedValue(found('my-project'));
    const { loadProjectDetail } = await load();

    await Promise.all([loadProjectDetail('my-project'), loadProjectDetail('my-project')]);

    expect(mocks.get).toHaveBeenCalledTimes(1);
  });

  it('다른 slug는 따로 조회하고 태그도 각자 가진다', async () => {
    mocks.get.mockImplementation(
      async (_tags: string[], _path: string, init: { params: { path: { slug: string } } }) =>
        found(init.params.path.slug),
    );
    const { loadProjectDetail } = await load();

    await loadProjectDetail('a');
    await loadProjectDetail('b');

    expect(mocks.get).toHaveBeenCalledTimes(2);
    expect(mocks.createInternalApi).toHaveBeenCalledWith(['projects', 'project:a']);
    expect(mocks.createInternalApi).toHaveBeenCalledWith(['projects', 'project:b']);
  });
});

describe('loadProjectDetail: 없는 프로젝트 (규약 2)', () => {
  it('404는 notFound() 예외다(다른 주소로 보내는 redirect가 아니다)', async () => {
    mocks.get.mockResolvedValue(failed(404));
    const { loadProjectDetail } = await load();

    const error = (await caught(loadProjectDetail('gone'))) as NotFoundError | undefined;

    expect(error?.digest).toBe('NEXT_HTTP_ERROR_FALLBACK;404');
  });
});

describe('loadProjectDetail: 그 밖의 실패는 404로 바꾸지 않고 예외 (규약 2)', () => {
  it.each([400, 401, 403, 429, 500, 503])('상태 %i는 notFound가 아닌 예외다', async (status) => {
    mocks.get.mockResolvedValue(failed(status));
    const { loadProjectDetail } = await load();

    const error = (await caught(loadProjectDetail('x'))) as NotFoundError | undefined;

    expect(error).toBeInstanceOf(Error);
    expect(error?.digest).not.toBe('NEXT_HTTP_ERROR_FALLBACK;404');
  });

  it('연결 실패(fetch 예외)는 그대로 던진다', async () => {
    mocks.get.mockRejectedValue(new Error('connect ECONNREFUSED'));
    const { loadProjectDetail } = await load();

    await expect(loadProjectDetail('x')).rejects.toThrow('connect ECONNREFUSED');
  });

  it('200인데 본문이 비어 있으면 예외다', async () => {
    mocks.get.mockResolvedValue({ data: undefined, response: { status: 200 } });
    const { loadProjectDetail } = await load();

    await expect(loadProjectDetail('x')).rejects.toThrow();
  });
});
