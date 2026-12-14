import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * M3-09 ① 선작성: sitemap.ts (Next 메타데이터 라우트) 계약 (지시서 규약 4·6). 구현 전이라 동적 import 한다.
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

// 전체 글 total 개를 page 단위로 나눠 주는 가짜 API.
function serveTotal(total: number) {
  const all = Array.from({ length: total }, (_, i) => summary(i + 1));
  getMock.mockImplementation(async (_path: string, options: ListCall[1]) => {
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
  it("태그 ['posts', 'projects'] 로 GET /api/posts?size=50 을 page=1 부터 부른다", async () => {
    serveTotal(3);

    await callSitemap();

    expect(createServerApiMock).toHaveBeenCalledWith(['posts', 'projects']);
    const [path, options] = callsOf()[0] as ListCall;
    expect(path).toBe('/api/posts');
    expect(options.params.query).toMatchObject({ page: 1, size: PAGE_SIZE });
  });

  it('50개를 넘으면 totalPages 까지 모든 페이지를 읽는다', async () => {
    serveTotal(120);

    const entries = await callSitemap();

    const pages = callsOf().map(([, options]) => options.params.query.page);
    expect([...pages].sort()).toEqual([1, 2, 3]);
    expect(entries.filter((entry) => pathOf(entry).startsWith('/blog/'))).toHaveLength(120);
  });

  it('글이 정확히 50개면 한 페이지만 읽는다', async () => {
    serveTotal(50);

    await callSitemap();

    expect(getMock).toHaveBeenCalledTimes(1);
  });
});

describe('sitemap: 항목', () => {
  it('/ 와 /blog 와 발행 글마다 /blog/<slug> 를 NEXT_PUBLIC_SITE_URL 기준 절대 주소로 담는다', async () => {
    serveTotal(2);

    const entries = await callSitemap();

    expect(entries.every((entry) => entry.url.startsWith(`${SITE_URL}/`))).toBe(true);
    expect(entries.map(pathOf).sort()).toEqual(['/', '/blog', '/blog/post-1', '/blog/post-2']);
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

  it('글이 없어도 / 와 /blog 는 담는다', async () => {
    serveTotal(0);

    const entries = await callSitemap();

    expect(entries.map(pathOf).sort()).toEqual(['/', '/blog']);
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

  it('뒤쪽 페이지 조회가 실패하면 일부만 담지 않고 던진다', async () => {
    serveTotal(120);
    const serve = getMock.getMockImplementation() as (...args: ListCall) => Promise<unknown>;
    getMock.mockImplementation(async (path: string, options: ListCall[1]) => {
      if (options.params.query.page === 2) throw new Error('API 서버 오류: 500');
      return serve(path, options);
    });

    await expect(callSitemap()).rejects.toThrow();
  });
});
