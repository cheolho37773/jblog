import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * M3-09 ① 선작성: sitemap.ts (Next 메타데이터 라우트) 계약 (지시서 규약 4·6). 구현 전이라 동적 import 한다.
 * M4-06b 갱신 (규약 12): `/`, `/blog`, `/projects`, 글, 공개 프로젝트 `/projects/<slug>` 순.
 * 글은 태그 ['posts'], 프로젝트는 태그 ['projects']로 각각 받는다(둘을 한 태그 묶음으로 받지 않는다). 프로젝트에는 lastModified를 넣지 않는다.
 * 하나라도 실패하면 오류(일부만 담지 않는다). 글·프로젝트 조회는 병렬로 시작한다.
 */

const getMock = vi.hoisted(() => vi.fn());
const createServerApiMock = vi.hoisted(() => vi.fn());
vi.mock('server-only', () => ({}));
vi.mock('@/lib/api/server', () => ({ createServerApi: createServerApiMock }));

const SITE_URL = 'http://site.dummy.invalid:3000';
vi.mock('@/lib/env', () => ({ env: { public: { NEXT_PUBLIC_SITE_URL: SITE_URL } } }));

const PAGE_SIZE = 50;

type ListCall = [path: string, options: { params: { query: { page?: number; size?: number } } }];
const callsOf = () => getMock.mock.calls as ListCall[];

interface Summary {
  slug: string;
  title: string;
  excerpt: string;
  publishedAt: string;
  category: null;
}

const summary = (n: number): Summary => ({
  slug: `post-${n}`,
  title: `글 ${n}`,
  excerpt: '요약',
  publishedAt: new Date(Date.UTC(2026, 0, 1) + n * 86_400_000).toISOString(),
  category: null,
});

interface ProjectSummary {
  slug: string;
  title: string;
  summary: string;
  role: null;
  startedOn: null;
  endedOn: null;
  isFeatured: boolean;
  thumbnailUrl: string;
  techStacks: never[];
}

const projectSummary = (n: number): ProjectSummary => ({
  slug: `project-${n}`,
  title: `프로젝트 ${n}`,
  summary: '요약',
  role: null,
  startedOn: null,
  endedOn: null,
  isFeatured: false,
  thumbnailUrl: `/uploads/dummy-${n}.png`,
  techStacks: [],
});

const PROJECTS_PATH = '/api/projects';
const POSTS_PATH = '/api/posts';
const postCallsOf = () => callsOf().filter(([path]) => path === POSTS_PATH);
const projectCallsOf = () => callsOf().filter(([path]) => path === PROJECTS_PATH);

// 전체 글 total 개를 page 단위로 나눠 주는 가짜 API. 공개 프로젝트는 projectCount개(기본 0개)를 준다.
function serveTotal(total: number, projectCount = 0) {
  const all = Array.from({ length: total }, (_, i) => summary(i + 1));
  const projects = Array.from({ length: projectCount }, (_, i) => projectSummary(i + 1));
  getMock.mockImplementation(async (path: string, options: ListCall[1]) => {
    if (path === PROJECTS_PATH) return { data: projects, response: { ok: true, status: 200 } };
    const { page = 1, size = 9 } = options.params.query;
    const items = all.slice((page - 1) * size, page * size);
    return {
      data: {
        items,
        page,
        size,
        totalItems: total,
        totalPages: Math.max(1, Math.ceil(total / size)),
      },
      response: { ok: true, status: 200 },
    };
  });
  return all;
}

type Entry = { url: string; lastModified?: string | Date };

async function callSitemap(): Promise<Entry[]> {
  const path = './sitemap';
  const mod = (await import(/* @vite-ignore */ path)) as { default: () => Promise<Entry[]> };
  return mod.default();
}

const pathOf = (entry: Entry) => new URL(entry.url).pathname;

beforeEach(() => {
  createServerApiMock.mockReturnValue({ GET: getMock });
});

describe('sitemap: API 호출', () => {
  it("글은 태그 ['posts'] 로 GET /api/posts?size=50 을 page=1 부터 부른다", async () => {
    serveTotal(3);

    await callSitemap();

    expect(createServerApiMock).toHaveBeenCalledWith(['posts']);
    const [path, options] = postCallsOf()[0] as ListCall;
    expect(path).toBe(POSTS_PATH);
    expect(options.params.query).toMatchObject({ page: 1, size: PAGE_SIZE });
  });

  it("프로젝트는 태그 ['projects'] 로 GET /api/projects 를 한 번 부른다(tech 필터 없음)", async () => {
    serveTotal(1, 2);

    await callSitemap();

    expect(createServerApiMock).toHaveBeenCalledWith(['projects']);
    expect(projectCallsOf()).toHaveLength(1);
    const query = (projectCallsOf()[0]?.[1] as { params?: { query?: Record<string, unknown> } })
      ?.params?.query;
    expect(query?.tech).toBeUndefined();
    expect(query?.featured).toBeUndefined();
  });

  it("글과 프로젝트를 한 태그 묶음 ['posts', 'projects'] 로 받지 않는다", async () => {
    serveTotal(1, 1);

    await callSitemap();

    for (const [tags] of createServerApiMock.mock.calls as [string[]][]) {
      expect(tags).not.toEqual(['posts', 'projects']);
      expect(tags).not.toEqual(['projects', 'posts']);
    }
  });

  it('글 조회와 프로젝트 조회를 서로 기다리지 않고 함께 시작한다', async () => {
    const never = new Promise(() => undefined);
    getMock.mockReturnValue(never);
    const path = './sitemap';
    const mod = (await import(/* @vite-ignore */ path)) as { default: () => Promise<Entry[]> };

    void mod.default();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(
      callsOf()
        .map(([called]) => called)
        .sort(),
    ).toEqual([POSTS_PATH, PROJECTS_PATH]);
  });

  it('50개를 넘으면 totalPages 까지 모든 페이지를 읽는다', async () => {
    serveTotal(120);

    const entries = await callSitemap();

    const pages = postCallsOf().map(([, options]) => options.params.query.page);
    expect([...pages].sort()).toEqual([1, 2, 3]);
    expect(entries.filter((entry) => pathOf(entry).startsWith('/blog/'))).toHaveLength(120);
    expect(postCallsOf()).toHaveLength(3);
  });

  it('글이 정확히 50개면 한 페이지만 읽는다', async () => {
    serveTotal(50);

    await callSitemap();

    expect(postCallsOf()).toHaveLength(1);
  });
});

describe('sitemap: 항목', () => {
  it('/ 와 /blog 와 /projects 와 발행 글 /blog/<slug> 와 공개 프로젝트 /projects/<slug> 를 NEXT_PUBLIC_SITE_URL 기준 절대 주소로 담는다', async () => {
    serveTotal(2, 2);

    const entries = await callSitemap();

    expect(entries.every((entry) => entry.url.startsWith(`${SITE_URL}/`))).toBe(true);
    expect(entries.map(pathOf).sort()).toEqual([
      '/',
      '/blog',
      '/blog/post-1',
      '/blog/post-2',
      '/projects',
      '/projects/project-1',
      '/projects/project-2',
    ]);
  });

  it('순서는 /, /blog, /projects, 글, 프로젝트이다', async () => {
    serveTotal(2, 2);

    const entries = await callSitemap();

    expect(entries.map(pathOf)).toEqual([
      '/',
      '/blog',
      '/projects',
      '/blog/post-1',
      '/blog/post-2',
      '/projects/project-1',
      '/projects/project-2',
    ]);
  });

  it('프로젝트 항목에는 lastModified 를 넣지 않는다(목록 응답에 값이 없다)', async () => {
    serveTotal(1, 2);

    const entries = await callSitemap();

    const projectEntries = entries.filter((item) => pathOf(item).startsWith('/projects/'));
    expect(projectEntries).toHaveLength(2);
    for (const entry of projectEntries) expect(entry).not.toHaveProperty('lastModified');
  });

  it('프로젝트가 많아도 응답에 있는 공개 프로젝트를 빠짐없이 담는다', async () => {
    serveTotal(0, 12);

    const entries = await callSitemap();

    expect(entries.filter((entry) => pathOf(entry).startsWith('/projects/'))).toHaveLength(12);
  });

  it('글 항목의 lastModified 는 publishedAt 이다', async () => {
    const all = serveTotal(2);

    const entries = await callSitemap();

    const entry = entries.find((item) => pathOf(item) === '/blog/post-2');
    expect(new Date(entry?.lastModified ?? 'invalid').toISOString()).toBe(all[1]?.publishedAt);
  });

  it('검색·관리자·개발·내부 경로와 쿼리 붙은 주소는 넣지 않는다', async () => {
    serveTotal(3);

    const entries = await callSitemap();

    for (const entry of entries) {
      const url = new URL(entry.url);
      expect(url.search).toBe('');
      expect(url.pathname).not.toMatch(/^\/(search|admin|dev|internal)(\/|$)/);
    }
  });

  it('글·프로젝트가 없어도 / 와 /blog 와 /projects 는 담는다', async () => {
    serveTotal(0, 0);

    const entries = await callSitemap();

    expect(entries.map(pathOf).sort()).toEqual(['/', '/blog', '/projects']);
  });
});

describe('sitemap: 조회 실패는 오류 (빈 사이트맵으로 숨기지 않는다)', () => {
  it('첫 페이지 조회가 오류를 던지면 그대로 던진다', async () => {
    getMock.mockRejectedValue(new Error('API 서버 오류: 503'));

    await expect(callSitemap()).rejects.toThrow();
  });

  it('API가 4xx(data 없음)를 돌려주면 던진다', async () => {
    getMock.mockResolvedValue({ error: { statusCode: 400 }, response: { ok: false, status: 400 } });

    await expect(callSitemap()).rejects.toThrow();
  });

  it('프로젝트 조회가 오류를 던지면 글만 담지 않고 던진다', async () => {
    serveTotal(3, 1);
    const serve = getMock.getMockImplementation() as (...args: ListCall) => Promise<unknown>;
    getMock.mockImplementation(async (path: string, options: ListCall[1]) => {
      if (path === PROJECTS_PATH) throw new Error('API 서버 오류: 500');
      return serve(path, options);
    });

    await expect(callSitemap()).rejects.toThrow();
  });

  it('프로젝트 API가 4xx(data 없음)를 돌려주면 던진다', async () => {
    serveTotal(3, 1);
    const serve = getMock.getMockImplementation() as (...args: ListCall) => Promise<unknown>;
    getMock.mockImplementation(async (path: string, options: ListCall[1]) => {
      if (path === PROJECTS_PATH) {
        return { error: { statusCode: 400 }, response: { ok: false, status: 400 } };
      }
      return serve(path, options);
    });

    await expect(callSitemap()).rejects.toThrow();
  });

  it('뒤쪽 페이지 조회가 실패하면 일부만 담지 않고 던진다', async () => {
    serveTotal(120, 1);
    const serve = getMock.getMockImplementation() as (...args: ListCall) => Promise<unknown>;
    getMock.mockImplementation(async (path: string, options: ListCall[1]) => {
      if (path === POSTS_PATH && options.params.query.page === 2)
        throw new Error('API 서버 오류: 500');
      return serve(path, options);
    });

    await expect(callSitemap()).rejects.toThrow();
  });
});
