// @vitest-environment node
import type { AddressInfo } from 'node:net';
import type http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { components } from '../src/generated/api-types';
import {
  ADMIN_CATEGORIES,
  ADMIN_LIST_IDS,
  ADMIN_LIST_ROWS,
  ADMIN_LIST_SEARCH_QUERY,
  ADMIN_SEED_PATH,
  ADMIN_FIXTURE_ME,
  ADMIN_FIXTURE_SECURITY,
  ADMIN_FIXTURE_SESSION_IDS,
  CACHE_CONTROL,
  COVER_FILES,
  EXPERIENCE_LONG_COMPANY,
  EXPERIENCE_NO_LOGO_COMPANY,
  FIXTURE_EXPERIENCES,
  FIXTURE_PROFILE,
  PROFILE_BIO,
  FEATURED_SLUG,
  FIXTURE_TECH_STACKS,
  HIDDEN_TECH_SLUG,
  MISSING_TECH_SLUG,
  PROJECT_CALL_PROBE_PREFIX,
  PROJECT_CARD_TECH_LIMIT,
  PROJECT_DATA_SLUG,
  PROJECT_DEMO_URL,
  PROJECT_DETAILS,
  PROJECT_ENDED_SLUG,
  PROJECT_FULL_SLUG,
  PROJECT_GITHUB_URL,
  PROJECT_LONG_TECH_NAME,
  PROJECT_MISSING_SLUG,
  PROJECT_RAW_FRAGMENTS,
  PROJECT_SERVER_ERROR_SLUG,
  PROJECT_UNAUTHORIZED_SLUG,
  projectCallKey,
  PROJECT_LONG_SLUG,
  PROJECT_MINIMAL_SLUG,
  UNUSED_TECH_SLUG,
  MISSING_SLUG,
  OLD_SLUG,
  OLD_SLUG_TARGET,
  CALLS_PATH,
  CALL_PROBE_PREFIX,
  DETAIL_ONLY_POSTS,
  LONG_SLUG,
  NO_COVER_SLUG,
  NO_HEADINGS_SLUG,
  SERVER_ERROR_POST_SLUG,
  UNAUTHORIZED_POST_SLUG,
  SLOW_CATEGORIES,
  BULK_SEARCH_COUNT,
  BULK_SEARCH_QUERY,
  EXCERPT_ONLY_QUERY,
  EXCERPT_ONLY_SLUG,
  EXCERPT_ONLY_TITLE,
  INTERNAL_POSTS,
  NO_RESULT_QUERY,
  SEARCH_CALLS_PATH,
  SEARCH_ERROR_QUERY,
  createFixtureServer,
  validatorLength,
} from '../e2e/fixtures/server';

// 픽스처 API 서버 자체 테스트 (M2-E 동작 규약 1). E2E의 데이터 원천이 계약(백엔드 §4.1·§4.2·§4.5·§5.7-①)과 어긋나지 않는지 본다.
// 더미 키. 비밀이 아니다.
const KEY = 'unit-test-internal-key-not-secret';
const MIN_PUBLISHED_POSTS = 12;
const MIN_CATEGORIES = 6;

type Schemas = components['schemas'];

let server: http.Server;
let base: string;

beforeAll(async () => {
  server = createFixtureServer(KEY);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
});

const get = (path: string, headers: Record<string, string> = {}) =>
  fetch(`${base}${path}`, { headers, redirect: 'manual' });

async function getJson<T>(path: string, headers: Record<string, string> = {}) {
  const res = await get(path, headers);
  return { res, body: (await res.json()) as T };
}

describe('GET /api/posts', () => {
  it('목록 형식(items·page·size·totalItems·totalPages)과 공용 캐시 헤더를 준다', async () => {
    const { res, body } = await getJson<Schemas['PostListResponseDto']>('/api/posts');

    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('public, max-age=60, stale-while-revalidate=300');
    expect(body.page).toBe(1);
    expect(body.size).toBe(9);
    expect(body.items).toHaveLength(9);
    expect(body.totalItems).toBeGreaterThanOrEqual(MIN_PUBLISHED_POSTS);
    expect(body.totalPages).toBe(Math.ceil(body.totalItems / 9));
  });

  it('발행 글은 12개 이상이고 최신순이다. 목록에는 원문과 버전이 없다', async () => {
    const { body } = await getJson<Schemas['PostListResponseDto']>('/api/posts?size=50');

    expect(body.items.length).toBeGreaterThanOrEqual(MIN_PUBLISHED_POSTS);
    const dates = body.items.map((item) => item.publishedAt);
    expect(dates).toEqual([...dates].sort().reverse());
    for (const item of body.items) {
      expect(item).not.toHaveProperty('contentMd');
      expect(item).not.toHaveProperty('version');
    }
  });

  it('page·size로 나눈 페이지가 서로 겹치지 않고 합치면 전체가 된다', async () => {
    const all = await getJson<Schemas['PostListResponseDto']>('/api/posts?size=50');
    const first = await getJson<Schemas['PostListResponseDto']>('/api/posts?page=1&size=5');
    const second = await getJson<Schemas['PostListResponseDto']>('/api/posts?page=2&size=5');
    const last = await getJson<Schemas['PostListResponseDto']>(
      `/api/posts?page=${first.body.totalPages}&size=5`,
    );

    expect(first.body.items).toHaveLength(5);
    expect(second.body.page).toBe(2);
    const slugs = [...first.body.items, ...second.body.items].map((item) => item.slug);
    expect(new Set(slugs).size).toBe(10);
    expect(slugs).toEqual(all.body.items.slice(0, 10).map((item) => item.slug));
    expect(last.body.items.length).toBe(all.body.totalItems - 5 * (first.body.totalPages - 1));
  });

  it('범위를 넘는 page는 빈 items이고 totalItems는 그대로다', async () => {
    const { res, body } = await getJson<Schemas['PostListResponseDto']>('/api/posts?page=99');

    expect(res.status).toBe(200);
    expect(body.items).toEqual([]);
    expect(body.totalItems).toBeGreaterThanOrEqual(MIN_PUBLISHED_POSTS);
  });

  it('category 필터는 그 카테고리 글만 돌려주고 총 개수는 카테고리의 postCount와 같다', async () => {
    const categories = (await getJson<Schemas['CategoryWithCountDto'][]>('/api/categories')).body;
    const backend = categories.find((c) => c.slug === 'backend');

    const { body } = await getJson<Schemas['PostListResponseDto']>(
      '/api/posts?category=backend&size=50',
    );

    expect(body.items.length).toBeGreaterThan(0);
    expect(body.items.every((item) => item.category?.slug === 'backend')).toBe(true);
    expect(body.totalItems).toBe(backend?.postCount);
  });

  it('tag 필터는 그 태그가 달린 글만 돌려준다', async () => {
    const tags = (await getJson<Schemas['TagWithCountDto'][]>('/api/tags')).body;
    const nextjs = tags.find((t) => t.slug === 'nextjs');

    const { body } = await getJson<Schemas['PostListResponseDto']>('/api/posts?tag=nextjs&size=50');

    expect(body.totalItems).toBe(nextjs?.postCount);
    expect(body.totalItems).toBeGreaterThan(0);
  });

  it('featured=true는 featured 글 1개만 돌려준다', async () => {
    const { body } = await getJson<Schemas['PostListResponseDto']>('/api/posts?featured=true');

    expect(body.items.map((item) => item.slug)).toEqual([FEATURED_SLUG]);
  });

  it('featuredHidden 서버는 featured=true가 빈 목록이고 다른 목록은 그대로다(M3-12d, 기본 서버는 영향 없음)', async () => {
    const hidden = createFixtureServer(KEY, { featuredHidden: true });
    await new Promise<void>((resolve) => hidden.listen(0, '127.0.0.1', resolve));
    const hiddenBase = `http://127.0.0.1:${(hidden.address() as AddressInfo).port}`;
    try {
      const featured = await (await fetch(`${hiddenBase}/api/posts?featured=true&size=1`)).json();
      const all = await (await fetch(`${hiddenBase}/api/posts`)).json();
      expect(featured.items).toEqual([]);
      expect(all.items).toHaveLength(9);
    } finally {
      await new Promise((resolve) => hidden.close(resolve));
    }
    const { body } = await getJson<Schemas['PostListResponseDto']>('/api/posts?featured=true');
    expect(body.items.map((item) => item.slug)).toEqual([FEATURED_SLUG]);
  });

  it('없는 카테고리 필터는 빈 목록이다(404가 아니다)', async () => {
    const { res, body } = await getJson<Schemas['PostListResponseDto']>('/api/posts?category=nope');

    expect(res.status).toBe(200);
    expect(body.items).toEqual([]);
    expect(body.totalItems).toBe(0);
  });

  it.each(['page=0', 'page=abc', 'size=0', 'size=51', 'featured=maybe'])(
    '잘못된 쿼리 %s는 400 VALIDATION_FAILED(공통 에러 형식)이다',
    async (query) => {
      const { res, body } = await getJson<Schemas['ErrorResponseDto']>(`/api/posts?${query}`);

      expect(res.status).toBe(400);
      expect(body.code).toBe('VALIDATION_FAILED');
      expect(body.statusCode).toBe(400);
      expect(body.path).toBe('/api/posts');
      expect(typeof body.timestamp).toBe('string');
    },
  );
});

describe('GET /api/posts/{slug}', () => {
  it('메타데이터와 prev·next·related(최대 3)를 주고 contentMd·version은 없다', async () => {
    const { res, body } = await getJson<Schemas['PostDetailResponseDto']>(
      `/api/posts/${FEATURED_SLUG}`,
    );

    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe(CACHE_CONTROL.public);
    expect(body.post.slug).toBe(FEATURED_SLUG);
    expect(body.post.isFeatured).toBe(true);
    expect(body.post.tags.length).toBeGreaterThan(0);
    expect(body.post).not.toHaveProperty('contentMd');
    expect(body.post).not.toHaveProperty('version');
    expect(body.related.length).toBeLessThanOrEqual(3);
    expect(body.related.every((r) => r.slug !== FEATURED_SLUG)).toBe(true);
  });

  it('prev는 더 오래된 글, next는 더 최근 글이다. 가장자리 글은 null이다', async () => {
    const all = (await getJson<Schemas['PostListResponseDto']>('/api/posts?size=50')).body.items;
    const middle = all[3]!;
    const newest = all[0]!;
    const oldest = all[all.length - 1]!;

    const mid = (await getJson<Schemas['PostDetailResponseDto']>(`/api/posts/${middle.slug}`)).body;
    const top = (await getJson<Schemas['PostDetailResponseDto']>(`/api/posts/${newest.slug}`)).body;
    const bottom = (await getJson<Schemas['PostDetailResponseDto']>(`/api/posts/${oldest.slug}`))
      .body;

    expect(mid.next?.slug).toBe(all[2]!.slug);
    expect(mid.prev?.slug).toBe(all[4]!.slug);
    expect(top.next).toBeNull();
    expect(bottom.prev).toBeNull();
  });

  it('이전 slug는 301과 새 slug의 Location을 준다', async () => {
    const res = await get(`/api/posts/${OLD_SLUG}`);

    expect(res.status).toBe(301);
    expect(res.headers.get('location')).toBe(`/api/posts/${OLD_SLUG_TARGET}`);
  });

  it('없는 slug는 404 POST_NOT_FOUND이다', async () => {
    const { res, body } = await getJson<Schemas['ErrorResponseDto']>(`/api/posts/${MISSING_SLUG}`);

    expect(res.status).toBe(404);
    expect(body.code).toBe('POST_NOT_FOUND');
  });
});

describe('GET /api/categories · /api/tags', () => {
  it('카테고리는 6개 이상이고 각 글 수의 합은 분류된 글 수와 같다', async () => {
    const { res, body } = await getJson<Schemas['CategoryWithCountDto'][]>('/api/categories');
    const all = (await getJson<Schemas['PostListResponseDto']>('/api/posts?size=50')).body.items;

    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe(CACHE_CONTROL.public);
    // 지연 카테고리(칩 전환 중 스켈레톤 시험용, postCount 1)는 실제 글에 연결돼 있지 않아 글 수 규칙에서 따로 본다.
    const slowSlugs = SLOW_CATEGORIES.map((c) => c.slug);
    const real = body.filter((c) => !slowSlugs.includes(c.slug));
    expect(body.filter((c) => slowSlugs.includes(c.slug)).map((c) => c.slug)).toEqual(slowSlugs);
    expect(real.length).toBeGreaterThanOrEqual(MIN_CATEGORIES);
    expect(real.reduce((sum, c) => sum + c.postCount, 0)).toBe(
      all.filter((p) => p.category).length,
    );
  });

  it('태그는 여러 개이고 postCount가 모두 1 이상이다', async () => {
    const { res, body } = await getJson<Schemas['TagWithCountDto'][]>('/api/tags');

    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe(CACHE_CONTROL.public);
    expect(body.length).toBeGreaterThanOrEqual(3);
    expect(body.every((t) => t.postCount >= 1)).toBe(true);
  });
});

describe('GET /api/search', () => {
  it('검색은 짧은 캐시 헤더(public, max-age=30)로 목록 형식을 준다', async () => {
    const { res, body } = await getJson<Schemas['PostListResponseDto']>('/api/search?q=Next.js');

    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('public, max-age=30');
    expect(body.items.length).toBeGreaterThan(0);
    expect(body.totalItems).toBeGreaterThan(0);
  });

  it('제목이 일치하는 글이 먼저 나온다', async () => {
    const { body } = await getJson<Schemas['PostListResponseDto']>(
      `/api/search?q=${encodeURIComponent('Docker')}`,
    );

    expect(body.items[0]?.title).toContain('Docker');
  });

  it('일치하는 글이 없으면 빈 목록이다', async () => {
    const { res, body } = await getJson<Schemas['PostListResponseDto']>('/api/search?q=zzzzzz');

    expect(res.status).toBe(200);
    expect(body.items).toEqual([]);
  });

  it.each(['', '?q=', '?q=a'])('q가 2자 미만(%j)이면 400 VALIDATION_FAILED이다', async (query) => {
    const { res, body } = await getJson<Schemas['ErrorResponseDto']>(`/api/search${query}`);

    expect(res.status).toBe(400);
    expect(body.code).toBe('VALIDATION_FAILED');
  });
});

describe('GET /internal/posts/{slug}', () => {
  const withKey = { 'X-Internal-Key': KEY };

  it('키가 맞으면 메타와 원문·버전을 한 응답으로 주고 private, no-store이다', async () => {
    const { res, body } = await getJson<Schemas['InternalPostResponseDto']>(
      `/internal/posts/${FEATURED_SLUG}`,
      withKey,
    );

    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(body.post.slug).toBe(FEATURED_SLUG);
    expect(typeof body.post.version).toBe('number');
    expect(body.related.length).toBeLessThanOrEqual(3);
  });

  it('본문에 h2·h3, 코드 블록, 콜아웃, 이미지 캡션이 있다', async () => {
    const { body } = await getJson<Schemas['InternalPostResponseDto']>(
      `/internal/posts/${FEATURED_SLUG}`,
      withKey,
    );
    const md = body.post.contentMd;

    expect(md).toMatch(/^## /m);
    expect(md).toMatch(/^### /m);
    expect(md).toContain('```');
    expect(md).toContain('[!NOTE]');
    expect(md).toMatch(/!\[[^\]]*\]\([^)]+ "[^"]+"\)/);
  });

  it.each([
    ['키가 없으면', {}],
    ['키가 틀리면', { 'X-Internal-Key': 'wrong-key-dummy' }],
    ['키가 빈 값이면', { 'X-Internal-Key': '' }],
  ])('%s 401 UNAUTHORIZED이고 본문에 키 값이 없다', async (_name, headers) => {
    const res = await get(`/internal/posts/${FEATURED_SLUG}`, headers);
    const text = await res.text();

    expect(res.status).toBe(401);
    expect(JSON.parse(text).code).toBe('UNAUTHORIZED');
    expect(text).not.toContain(KEY);
  });

  it('키가 틀리면 이전 slug·없는 slug도 401이다(존재 여부를 알려주지 않는다)', async () => {
    const wrong = { 'X-Internal-Key': 'wrong-key-dummy' };

    expect((await get(`/internal/posts/${OLD_SLUG}`, wrong)).status).toBe(401);
    expect((await get(`/internal/posts/${MISSING_SLUG}`, wrong)).status).toBe(401);
  });

  it('이전 slug면 200과 { redirectTo }(새 slug)를 준다', async () => {
    const { res, body } = await getJson<Schemas['InternalPostRedirectDto']>(
      `/internal/posts/${OLD_SLUG}`,
      withKey,
    );

    expect(res.status).toBe(200);
    expect(body).toEqual({ redirectTo: OLD_SLUG_TARGET });
  });

  it('없는 slug는 404 POST_NOT_FOUND이다', async () => {
    const { res, body } = await getJson<Schemas['ErrorResponseDto']>(
      `/internal/posts/${MISSING_SLUG}`,
      withKey,
    );

    expect(res.status).toBe(404);
    expect(body.code).toBe('POST_NOT_FOUND');
  });

  it('/api/internal/* 경로는 없다(404)', async () => {
    const res = await get(`/api/internal/posts/${FEATURED_SLUG}`, withKey);

    expect(res.status).toBe(404);
  });
});

describe('/uploads/*', () => {
  it.each(COVER_FILES)('커버 이미지 %s는 PNG이고 불변 캐시 헤더로 나간다', async (file) => {
    const res = await get(`/uploads/fixtures/${file}`);
    const bytes = new Uint8Array(await res.arrayBuffer());

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
    expect(res.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect([...bytes.slice(1, 4)]).toEqual([0x50, 0x4e, 0x47]); // "PNG"
  });

  it('모든 글의 coverImageUrl이 실제로 열린다', async () => {
    const all = (await getJson<Schemas['PostListResponseDto']>('/api/posts?size=50')).body.items;

    for (const item of all) {
      expect(item.coverImageUrl).toMatch(/^\/uploads\//);
      expect((await get(item.coverImageUrl as string)).status).toBe(200);
    }
  });

  it.each([
    '/uploads/fixtures/none.png',
    '/uploads/fixtures/../server.ts',
    '/uploads/fixtures/%2e%2e%2fserver.ts',
  ])('없는 파일·상위 경로(%s)는 404이다', async (path) => {
    expect((await get(path)).status).toBe(404);
  });
});

describe('그 밖의 요청', () => {
  it('GET이 아니면 405이다', async () => {
    const res = await fetch(`${base}/api/posts`, { method: 'POST' });

    expect(res.status).toBe(405);
  });

  it('흉내 내지 않는 경로는 공통 에러 형식의 404이다', async () => {
    const { res, body } = await getJson<Schemas['ErrorResponseDto']>('/api/unknown');

    expect(res.status).toBe(404);
    expect(body.statusCode).toBe(404);
  });

  it('상태 확인 경로 /__fixture/health가 200이다', async () => {
    expect((await get('/__fixture/health')).status).toBe(200);
  });
});

describe('잘못된 URL 인코딩', () => {
  const MALFORMED_PATHS = ['/api/posts/%', '/internal/posts/%'];

  it.each(MALFORMED_PATHS)('%s는 공통 에러 형식의 400이다', async (path) => {
    const { res, body } = await getJson<Schemas['ErrorResponseDto']>(path, {
      'x-internal-key': KEY,
    });

    expect(res.status).toBe(400);
    expect(body).toMatchObject({
      statusCode: 400,
      code: 'VALIDATION_FAILED',
      path,
    });
    expect(typeof body.message).toBe('string');
    expect(Number.isNaN(Date.parse(body.timestamp))).toBe(false);
  });

  it('잘못된 인코딩 요청 뒤에도 서버가 살아 있어 정상 요청이 200이다', async () => {
    for (const path of MALFORMED_PATHS) await get(path, { 'x-internal-key': KEY });

    expect((await get('/api/posts')).status).toBe(200);
    expect((await get(`/api/posts/${FEATURED_SLUG}`)).status).toBe(200);
  });
});

describe('상세 전용 글·호출 수 기록 (M2-08)', () => {
  const withKey = { 'X-Internal-Key': KEY };
  const internal = (slug: string) =>
    getJson<Schemas['InternalPostResponseDto']>(`/internal/posts/${slug}`, withKey);

  it('상세 전용 글은 내부 API로 열리고 목록·공개 API에는 없다', async () => {
    for (const post of DETAIL_ONLY_POSTS) {
      const { res, body } = await internal(post.slug);
      expect(res.status).toBe(200);
      expect(body.post.slug).toBe(post.slug);
      expect((await get(`/api/posts/${post.slug}`)).status).toBe(404);
    }
    const list = await getJson<Schemas['PostListResponseDto']>('/api/posts?size=50');
    const listed = list.body.items.map((item) => item.slug);
    expect(DETAIL_ONLY_POSTS.some((post) => listed.includes(post.slug))).toBe(false);
  });

  it('커버 없는 글은 커버·이웃이 없고 같은 카테고리 관련 글이 3개다', async () => {
    const { body } = await internal(NO_COVER_SLUG);
    expect(body.post.coverImageUrl).toBeNull();
    expect(body.prev).toBeNull();
    expect(body.next).toBeNull();
    expect(body.related).toHaveLength(3);
  });

  it('헤딩 없는 글은 본문에 헤딩이 없고, 긴 글은 h2 5개·h3 1개다', async () => {
    const plain = (await internal(NO_HEADINGS_SLUG)).body.post;
    expect(plain.contentMd).not.toMatch(/^#/m);
    expect(plain.category).toBeNull();
    expect(plain.tags).toEqual([]);
    const long = (await internal(LONG_SLUG)).body.post.contentMd;
    expect(long.match(/^## /gm)).toHaveLength(5);
    expect(long.match(/^### /gm)).toHaveLength(1);
  });

  it('접두사 slug는 어떤 값이든 열리고, 오류 시험용 slug는 500·401이다', async () => {
    expect((await internal(`${CALL_PROBE_PREFIX}abc`)).body.post.slug).toBe(
      `${CALL_PROBE_PREFIX}abc`,
    );
    expect((await get(`/internal/posts/${SERVER_ERROR_POST_SLUG}`, withKey)).status).toBe(500);
    expect((await get(`/internal/posts/${UNAUTHORIZED_POST_SLUG}`, withKey)).status).toBe(401);
  });

  it('내부 API 호출 수를 slug별로 센다(공개 API는 세지 않는다)', async () => {
    const slug = `${CALL_PROBE_PREFIX}count`;
    const countOf = async () =>
      (await getJson<{ count: number }>(`${CALLS_PATH}?slug=${slug}`)).body.count;
    expect(await countOf()).toBe(0);
    await internal(slug);
    await internal(slug);
    await get('/api/posts');
    expect(await countOf()).toBe(2);
  });
});

describe('검색 시험 사례·seoTitle (M2-09)', () => {
  type SearchList = Schemas['PostListResponseDto'];
  const search = (q: string, extra = '') =>
    getJson<SearchList>(`/api/search?q=${encodeURIComponent(q)}${extra}`);

  it('seoTitle에는 사이트 이름(`| jblog`)이 없다 — title 템플릿이 한 번만 붙인다', async () => {
    const withSeo = INTERNAL_POSTS.filter((post) => post.seoTitle !== null);
    expect(withSeo.length).toBeGreaterThan(0);
    for (const post of withSeo) expect(post.seoTitle).not.toContain('jblog');
  });

  it('제목 일치 글이 앞, 발췌문만 일치하는 글이 뒤다', async () => {
    const { body } = await search(EXCERPT_ONLY_QUERY);
    expect(body.items.map((item) => item.slug)).toEqual([FEATURED_SLUG, EXCERPT_ONLY_SLUG]);
    expect(body.items[1]?.title).toBe(EXCERPT_ONLY_TITLE);
    expect(body.totalItems).toBe(2);
  });

  it('검색 전용 글은 목록·카테고리 수에 나오지 않는다', async () => {
    const list = await getJson<SearchList>('/api/posts?size=50');
    expect(list.body.totalItems).toBe(INTERNAL_POSTS.length);
    expect(list.body.items.some((item) => item.slug === EXCERPT_ONLY_SLUG)).toBe(false);
    expect(list.body.items.every((item) => !item.slug.startsWith('fixture-search-'))).toBe(true);
  });

  it('50개를 넘는 검색어는 totalItems가 55이고 size=50이면 50개, 2페이지에 5개다', async () => {
    const first = await search(BULK_SEARCH_QUERY, '&size=50');
    expect(first.body.totalItems).toBe(BULK_SEARCH_COUNT);
    expect(first.body.items).toHaveLength(50);
    const second = await search(BULK_SEARCH_QUERY, '&size=50&page=2');
    expect(second.body.items).toHaveLength(BULK_SEARCH_COUNT - 50);
  });

  it('결과 없음 검색어는 빈 목록이다', async () => {
    const { res, body } = await search(NO_RESULT_QUERY);
    expect(res.status).toBe(200);
    expect(body.items).toEqual([]);
    expect(body.totalItems).toBe(0);
  });

  it('오류 시험 검색어는 500 INTERNAL_ERROR다', async () => {
    const { res, body } = await getJson<Schemas['ErrorResponseDto']>(
      `/api/search?q=${SEARCH_ERROR_QUERY}`,
    );
    expect(res.status).toBe(500);
    expect(body.code).toBe('INTERNAL_ERROR');
  });

  it('검색 호출 수를 q별로 세고, 앞뒤 공백 뺀 길이 2 미만 호출은 rejected로 센다', async () => {
    const probe = `fixture-count-probe-${Date.now()}`;
    const read = async () =>
      (await getJson<{ total: number; rejected: number }>(SEARCH_CALLS_PATH)).body;
    const before = await read();
    expect((await getJson<{ count: number }>(`${SEARCH_CALLS_PATH}?q=${probe}`)).body.count).toBe(
      0,
    );

    await search(probe);
    await search(probe);
    await get('/api/search');
    await get('/api/search?q=a');
    await get(`/api/search?q=${encodeURIComponent('   ')}`);

    expect((await getJson<{ count: number }>(`${SEARCH_CALLS_PATH}?q=${probe}`)).body.count).toBe(
      2,
    );
    const after = await read();
    expect(after.total - before.total).toBe(5);
    expect(after.rejected - before.rejected).toBe(3);
  });
});

describe('검색 400 판정은 백엔드 minLength(2)와 같은 길이 계산이다 (Codex r1)', () => {
  // 기대값은 `backend/`의 class-validator `minLength(입력, 2)` 결과와 같다.
  const table: [string, boolean][] = [
    ['😀', false],
    ['❤️', false],
    ['a', false],
    ['😀😀', true],
    ['❤️❤️', true],
    ['가나', true],
    ['ab', true],
  ];
  for (const [q, accepted] of table) {
    it(`${JSON.stringify(q)} → ${accepted ? '200' : '400 VALIDATION_FAILED'}`, async () => {
      const res = await get(`/api/search?q=${encodeURIComponent(q)}`);
      expect(res.status).toBe(accepted ? 200 : 400);
    });
  }

  it('호출 수의 rejected도 같은 계산으로 센다(이모지 1자는 rejected, 2자는 아니다)', async () => {
    const read = async () => (await getJson<{ rejected: number }>(SEARCH_CALLS_PATH)).body.rejected;
    const before = await read();
    await get(`/api/search?q=${encodeURIComponent('😀')}`);
    expect((await read()) - before).toBe(1);
    await get(`/api/search?q=${encodeURIComponent('😀😀')}`);
    expect((await read()) - before).toBe(1);
  });
});

// 백엔드 class-validator `minLength(입력, 2)`와 같은 결과를 내는 표(대조: `backend/`에서 `node -e "console.log(require('class-validator').minLength(입력, 2))"`).
// 변형 선택자는 앞 글자와 붙은 시퀀스만 길이에서 빼므로 연속·단독 변형 선택자는 모두 빼지 않는다(Codex r2).
const VS = '\uFE0F';
const VS_TEXT = '\uFE0E';
export const MIN_LENGTH_TABLE: [string, string, boolean][] = [
  ['이모지 1자', '😀', false],
  ['변형 선택자 붙은 1자', '❤️', false],
  ['변형 선택자 2개 붙은 영문 1자', `a${VS}${VS}`, true],
  ['단독 변형 선택자', VS, false],
  ['변형 선택자 2개', `${VS}${VS}`, true],
  ['변형 선택자 붙은 2자 반복', '❤️❤️', true],
  ['영문 + 변형 선택자', `a${VS}`, false],
  ['변형 선택자 2개 + 영문', `${VS}${VS}a`, true],
  ['영문 2자 + 변형 선택자', `ab${VS}`, true],
  ['텍스트형 변형 선택자 2개 붙은 영문', `a${VS_TEXT}${VS_TEXT}`, true],
  ['변형 선택자 + 영문', `${VS}a`, true],
  ['한글 2자', '가나', true],
];

describe('픽스처 validatorLength는 백엔드 minLength(2)와 같다 (Codex r2)', () => {
  for (const [name, text, expected] of MIN_LENGTH_TABLE) {
    it(`${name} ${JSON.stringify(text)} → ${expected ? '200' : '400'}`, async () => {
      expect(validatorLength(text) >= 2).toBe(expected);
      const res = await get(`/api/search?q=${encodeURIComponent(text)}`);
      expect(res.status).toBe(expected ? 200 : 400);
    });
  }
});

describe('관리자 인증 흉내 (M3-10)', () => {
  const ACCESS_COOKIE = { cookie: 'jb_at=fixture-dummy-access' };
  const CSRF = { 'X-Requested-With': 'jblog' };
  const send = (path: string, method: string, headers: Record<string, string> = {}) =>
    fetch(`${base}${path}`, { method, headers, redirect: 'manual' });

  it('GET /api/auth/me: jb_at이 없으면 401, 있으면 MeDto 200(no-store)', async () => {
    expect((await get('/api/auth/me')).status).toBe(401);

    const res = await get('/api/auth/me', ACCESS_COOKIE);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toContain('no-store');
    expect(await res.json()).toEqual(ADMIN_FIXTURE_ME);
  });

  it('POST /api/auth/refresh: CSRF 헤더가 없으면 403, 있으면 401(픽스처에는 refresh 세션이 없다)', async () => {
    expect((await send('/api/auth/refresh', 'POST')).status).toBe(403);
    expect((await send('/api/auth/refresh', 'POST', CSRF)).status).toBe(401);
  });

  it('POST /api/auth/logout: CSRF 헤더가 있으면 204이고 두 쿠키를 지운다', async () => {
    expect((await send('/api/auth/logout', 'POST')).status).toBe(403);

    const res = await send('/api/auth/logout?all=true', 'POST', CSRF);
    expect(res.status).toBe(204);
    const cleared = res.headers.getSetCookie();
    expect(cleared.some((cookie) => cookie.startsWith('jb_at=;'))).toBe(true);
    expect(cleared.some((cookie) => cookie.startsWith('jb_rt=;'))).toBe(true);
  });

  it('GET /api/admin/security: jb_at이 없으면 401, 있으면 SecurityOverviewDto 200', async () => {
    expect((await get('/api/admin/security')).status).toBe(401);

    const res = await get('/api/admin/security', ACCESS_COOKIE);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(ADMIN_FIXTURE_SECURITY);
  });

  it('DELETE /api/admin/security/sessions/{id}: 다른 세션 204, 현재·없는 세션 404, CSRF 없으면 403', async () => {
    const path = (id: string) => `/api/admin/security/sessions/${id}`;
    const authed = { ...ACCESS_COOKIE, ...CSRF };

    expect((await send(path(ADMIN_FIXTURE_SESSION_IDS.other), 'DELETE')).status).toBe(401);
    expect(
      (await send(path(ADMIN_FIXTURE_SESSION_IDS.other), 'DELETE', ACCESS_COOKIE)).status,
    ).toBe(403);
    expect((await send(path(ADMIN_FIXTURE_SESSION_IDS.other), 'DELETE', authed)).status).toBe(204);
    expect((await send(path(ADMIN_FIXTURE_SESSION_IDS.current), 'DELETE', authed)).status).toBe(
      404,
    );
  });

  it('공개 API는 여전히 GET만 받는다', async () => {
    expect((await send('/api/posts', 'POST', CSRF)).status).toBe(405);
  });
});

describe('관리자 글 흉내 (M3-11)', () => {
  const ACCESS = { cookie: 'jb_at=fixture-dummy-access' };
  const WRITE = { ...ACCESS, 'X-Requested-With': 'jblog', 'Content-Type': 'application/json' };
  type Detail = Schemas['AdminPostDetailDto'];
  type List = Schemas['AdminPostListResponseDto'];

  const call = (path: string, method: string, body?: unknown) =>
    fetch(`${base}${path}`, {
      method,
      headers: WRITE,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const list = async (query: string) =>
    (await (await get(`/api/admin/posts${query}`, ACCESS)).json()) as List;
  const seed = async (body: object) => {
    const res = await fetch(`${base}${ADMIN_SEED_PATH}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    expect(res.status).toBe(201);
    return (await res.json()) as Detail;
  };

  it('GET /api/admin/posts: jb_at이 없으면 401, 기본 20개씩(전체 25개·2페이지), 최근 수정순', async () => {
    expect((await get('/api/admin/posts')).status).toBe(401);

    const first = await list('');
    expect(first.items).toHaveLength(20);
    expect(first.totalItems).toBe(ADMIN_LIST_ROWS.length);
    expect(first.totalPages).toBe(2);
    const updated = first.items.map((item) => Date.parse(item.updatedAt));
    expect([...updated].sort((a, b) => b - a)).toEqual(updated);
    expect((await list('?page=2')).items).toHaveLength(5);
  });

  it('GET /api/admin/posts: status·q로 거르고, 모르는 status는 400이다', async () => {
    expect((await list('?status=draft')).items.every((item) => item.state === 'DRAFT')).toBe(true);
    expect((await list('?status=editing')).items.every((item) => item.hasDraft)).toBe(true);
    expect(
      (await list('?status=scheduled')).items.every((item) => item.state === 'SCHEDULED'),
    ).toBe(true);
    const searched = await list(`?q=${encodeURIComponent(ADMIN_LIST_SEARCH_QUERY)}`);
    expect(searched.items.map((item) => item.id)).toEqual([ADMIN_LIST_IDS.searchable]);
    expect((await get('/api/admin/posts?status=unknown', ACCESS)).status).toBe(400);
  });

  it('GET /api/admin/categories: jb_at이 있으면 id가 있는 카테고리 목록', async () => {
    expect((await get('/api/admin/categories')).status).toBe(401);
    const res = await get('/api/admin/categories', ACCESS);
    expect(await res.json()).toEqual(ADMIN_CATEGORIES);
  });

  it('목록 고정 행: 발행·비공개·삭제는 expectedVersion이 맞으면 성공, 충돌 재현 글은 409', async () => {
    const row = (id: number) => ADMIN_LIST_ROWS.find((candidate) => candidate.id === id)!;
    const draft = row(ADMIN_LIST_IDS.draft);
    const published = row(ADMIN_LIST_IDS.published);

    const publish = await call(`/api/admin/posts/${draft.id}/publish`, 'POST', {
      expectedVersion: draft.version,
    });
    expect(publish.status).toBe(200);
    expect(((await publish.json()) as Detail).post.state).toBe('PUBLISHED');
    expect(
      (
        await call(`/api/admin/posts/${published.id}/unpublish`, 'POST', {
          expectedVersion: published.version,
        })
      ).status,
    ).toBe(200);
    expect(
      (await call(`/api/admin/posts/${draft.id}?expectedVersion=${draft.version}`, 'DELETE'))
        .status,
    ).toBe(204);
    expect(
      (
        await call(`/api/admin/posts/${ADMIN_LIST_IDS.conflict}/publish`, 'POST', {
          expectedVersion: row(ADMIN_LIST_IDS.conflict).version,
        })
      ).status,
    ).toBe(409);
    expect((await list('')).totalItems).toBe(ADMIN_LIST_ROWS.length);
  });

  it('새 글: CSRF가 없으면 403, 생성 201 → PATCH(버전·null 비우기) → 발행·예약', async () => {
    const body = { title: '픽스처 새 글', contentMd: '본문', tags: ['a'], excerpt: '요약' };
    const withoutCsrf = await fetch(`${base}/api/admin/posts`, {
      method: 'POST',
      headers: { ...ACCESS, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    expect(withoutCsrf.status).toBe(403);

    const created = await call('/api/admin/posts', 'POST', body);
    expect(created.status).toBe(201);
    const { post } = (await created.json()) as Detail;
    expect(post).toMatchObject({
      state: 'DRAFT',
      version: 1,
      title: '픽스처 새 글',
      excerpt: '요약',
    });

    expect(
      (await call(`/api/admin/posts/${post.id}`, 'PATCH', { expectedVersion: 9, title: 'x' }))
        .status,
    ).toBe(409);
    const patched = await call(`/api/admin/posts/${post.id}`, 'PATCH', {
      expectedVersion: 1,
      excerpt: null,
    });
    const afterPatch = ((await patched.json()) as Detail).post;
    expect(afterPatch).toMatchObject({ version: 2, excerpt: null, title: '픽스처 새 글' });

    const future = new Date(Date.now() + 86_400_000).toISOString();
    const scheduled = await call(`/api/admin/posts/${post.id}/publish`, 'POST', {
      expectedVersion: 2,
      publishedAt: future,
    });
    expect(((await scheduled.json()) as Detail).post).toMatchObject({
      state: 'SCHEDULED',
      version: 3,
    });
  });

  it('발행 글 작업본: 최초 expectedPostVersion → 재저장 draftId+expectedVersion → 수정사항 발행 → 폐기', async () => {
    const { post } = await seed({ state: 'PUBLISHED' });
    const content = { title: '작업본 제목', contentMd: '작업본 본문', tags: [] };

    expect(
      (
        await call(`/api/admin/posts/${post.id}/draft`, 'PUT', {
          ...content,
          expectedPostVersion: 9,
        })
      ).status,
    ).toBe(409);
    const first = (await (
      await call(`/api/admin/posts/${post.id}/draft`, 'PUT', {
        ...content,
        expectedPostVersion: post.version,
      })
    ).json()) as Detail;
    expect(first.draft).toMatchObject({ version: 1, title: '작업본 제목' });
    expect(first.post.title).toBe(post.title);
    expect(
      (
        await call(`/api/admin/posts/${post.id}/draft`, 'PUT', {
          ...content,
          expectedPostVersion: 1,
        })
      ).status,
    ).toBe(409);
    const second = (await (
      await call(`/api/admin/posts/${post.id}/draft`, 'PUT', {
        ...content,
        contentMd: '두 번째',
        draftId: first.draft!.draftId,
        expectedVersion: 1,
      })
    ).json()) as Detail;
    expect(second.draft?.version).toBe(2);

    const published = (await (
      await call(`/api/admin/posts/${post.id}/draft/publish`, 'POST', {
        draftId: first.draft!.draftId,
        expectedVersion: 2,
      })
    ).json()) as Detail;
    expect(published.draft).toBeNull();
    expect(published.post).toMatchObject({
      title: '작업본 제목',
      contentMd: '두 번째',
      version: 2,
    });

    const again = (await (
      await call(`/api/admin/posts/${post.id}/draft`, 'PUT', { ...content, expectedPostVersion: 2 })
    ).json()) as Detail;
    const discarded = await call(
      `/api/admin/posts/${post.id}/draft?draftId=${again.draft!.draftId}&expectedVersion=1`,
      'DELETE',
    );
    expect(discarded.status).toBe(200);
    expect(((await discarded.json()) as Detail).draft).toBeNull();
  });

  it('시험 도구는 작업본 있는 발행 글을 만들고, 없는 글은 404다', async () => {
    const seeded = await seed({ state: 'SCHEDULED', withDraft: true });
    expect(seeded.post.state).toBe('SCHEDULED');
    expect(seeded.draft).not.toBeNull();
    expect((await get(`/api/admin/posts/${seeded.post.id}`, ACCESS)).status).toBe(200);
    expect((await get('/api/admin/posts/999999', ACCESS)).status).toBe(404);
  });
});

describe('관리자 미디어 흉내 (M3-12c)', () => {
  const ACCESS = { cookie: 'jb_at=fixture-dummy-access' };
  const WRITE = { ...ACCESS, 'X-Requested-With': 'jblog' };
  const MEDIA = '/api/admin/media';
  const SEED_PATH = '/__fixture/admin-media';
  type MediaList = Schemas['MediaListResponseDto'];
  const USAGES = [
    { ownerType: 'post', ownerId: '12' },
    { ownerType: 'post_draft', ownerId: '7' },
  ];

  const seed = async (body: object) => {
    const res = await fetch(`${base}${SEED_PATH}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    expect(res.status).toBe(201);
    return (await res.json()) as { created: number; ids: string[] };
  };
  const list = async (query: string) =>
    (await (await get(`${MEDIA}?${query}`, ACCESS)).json()) as MediaList;
  const remove = (id: string, headers: Record<string, string> = WRITE) =>
    fetch(`${base}${MEDIA}/${id}`, { method: 'DELETE', headers });

  it('시험 도구는 만든 id를 돌려주고, 문서·사용처를 달 수 있으며 기본(이미지)은 그대로다', async () => {
    const images = await seed({ prefix: 'fx-img', count: 2 });
    const docs = await seed({ prefix: 'fx-doc', count: 2, kind: 'document', usages: USAGES });

    expect(images).toMatchObject({ created: 2 });
    expect(images.ids).toHaveLength(2);
    expect(docs.ids).toHaveLength(2);
    const documents = await list('kind=document&page=1&size=50');
    const mine = documents.items.filter((item) => docs.ids.includes(item.id));
    expect(mine).toHaveLength(2);
    for (const item of mine) {
      expect(item).toMatchObject({
        kind: 'DOCUMENT',
        mimeType: 'application/pdf',
        usageCount: 2,
        width: null,
        height: null,
      });
      expect(item.originalName).toMatch(/^fx-doc-0\d\.pdf$/);
    }
  });

  it('GET: kind로 이미지·문서를 가르고 unused=true면 사용처가 없는 것만 준다', async () => {
    const used = await seed({ prefix: 'fx-used', count: 1, usages: USAGES });
    const free = await seed({ prefix: 'fx-free', count: 1 });

    const images = await list('kind=image&page=1&size=50');
    expect(images.items.every((item) => item.kind === 'IMAGE')).toBe(true);
    const ids = images.items.map((item) => item.id);
    expect(ids).toContain(used.ids[0]);
    expect(ids).toContain(free.ids[0]);
    const unused = await list('kind=image&unused=true&page=1&size=50');
    const unusedIds = unused.items.map((item) => item.id);
    expect(unusedIds).toContain(free.ids[0]);
    expect(unusedIds).not.toContain(used.ids[0]);
    expect(unused.totalItems).toBe(unused.items.length);
  });

  // M4-U8d: 서버(M4-U8c)와 같이 `q`로 원래 파일 이름의 부분 일치를 걸러 준다.
  describe('GET q: 파일 이름 검색 (M4-U8d)', () => {
    const namesOf = (result: MediaList) => result.items.map((item) => item.originalName);
    const find = (q: string, extra = 'kind=image') =>
      list(`${extra}&q=${encodeURIComponent(q)}&page=1&size=50`);
    // 시험 도구의 prefix는 소문자·숫자·하이픈만 받으므로, 대문자·%·한글이 든 이름은 올리기 흉내로 만든다.
    const uploadNamed = async (name: string) => {
      const form = new FormData();
      form.append('file', new Blob(['x'], { type: 'image/png' }), name);
      form.append('kind', 'image');
      const res = await fetch(`${base}${MEDIA}`, { method: 'POST', headers: WRITE, body: form });
      expect(res.status).toBe(201);
    };

    it('이름의 일부로 찾고 대소문자를 구분하지 않는다', async () => {
      const mark = `fxq${Date.now().toString(36)}`;
      await uploadNamed(`${mark}-Hero-Banner.png`);

      expect(namesOf(await find(`${mark}-hero-ban`))).toEqual([`${mark}-Hero-Banner.png`]);
      expect(namesOf(await find(mark.toUpperCase()))).toEqual([`${mark}-Hero-Banner.png`]);
      expect(namesOf(await find(`${mark}-zzz-없음`))).toEqual([]);
    });

    it('앞뒤 공백은 지우고, 빈 q는 거르지 않는다', async () => {
      const mark = `fxt${Date.now().toString(36)}`;
      await seed({ prefix: mark, count: 1 });

      expect(namesOf(await find(`  ${mark}  `))).toEqual([`${mark}-01.png`]);
      const all = await list('kind=image&page=1&size=50');
      expect(all.totalItems).toBeGreaterThan(0);
      expect((await find('   ')).totalItems).toBe(all.totalItems);
      expect((await find('')).totalItems).toBe(all.totalItems);
    });

    it('%와 _는 글자 그대로 찾는다(모두 맞추는 패턴이 아니다)', async () => {
      const mark = `fxw${Date.now().toString(36)}`;
      await uploadNamed(`${mark}-100%_off.png`);
      await uploadNamed(`${mark}-100xyoff.png`);

      expect(namesOf(await find(`${mark}-100%_off`))).toEqual([`${mark}-100%_off.png`]);
      expect((await find('%')).items.every((item) => item.originalName.includes('%'))).toBe(true);
      expect((await find('_')).items.every((item) => item.originalName.includes('_'))).toBe(true);
    });

    it('검색어가 조합형(NFC)이든 풀린 형태(NFD)든 어느 쪽으로 저장된 이름도 찾는다', async () => {
      const mark = `fxh${Date.now().toString(36)}`;
      const nfc = '한글_캐시'.normalize('NFC');
      const nfd = '한글_캐시'.normalize('NFD');
      await uploadNamed(`${mark}-nfc-${nfc}.png`);
      await uploadNamed(`${mark}-nfd-${nfd}.png`);

      expect(namesOf(await find(`${mark}-n`))).toHaveLength(2);
      for (const q of [nfc, nfd]) {
        const names = namesOf(await find(q)).filter((name) => name.startsWith(mark));
        expect(names, `검색어 ${q.length}자`).toHaveLength(2);
      }
    });

    it('kind·unused·쪽 이동과 함께 쓴다(totalItems·totalPages는 걸러진 수다)', async () => {
      const mark = `fxc${Date.now().toString(36)}`;
      await seed({ prefix: `${mark}-img`, count: 3 });
      await seed({ prefix: `${mark}-used`, count: 1, usages: USAGES });
      await seed({ prefix: `${mark}-doc`, count: 2, kind: 'document' });

      const images = await list(`kind=image&q=${mark}&page=1&size=50`);
      expect(images.totalItems).toBe(4);
      const unused = await list(`kind=image&unused=true&q=${mark}&page=1&size=50`);
      expect(unused.totalItems).toBe(3);
      const documents = await list(`kind=document&q=${mark}&page=1&size=50`);
      expect(documents.totalItems).toBe(2);
      const paged = await list(`kind=image&q=${mark}&page=2&size=3`);
      expect(paged).toMatchObject({ page: 2, size: 3, totalItems: 4, totalPages: 2 });
      expect(paged.items).toHaveLength(1);
    });
  });

  it('DELETE: 쿠키 없으면 401, CSRF 헤더 없으면 403', async () => {
    const [id] = (await seed({ prefix: 'fx-auth', count: 1 })).ids;

    expect((await remove(id!, {})).status).toBe(401);
    expect((await remove(id!, ACCESS)).status).toBe(403);
  });

  it('DELETE: 없는 id는 404 MEDIA_NOT_FOUND', async () => {
    const res = await remove('00000000-0000-4000-8000-ffffffffffff');

    expect(res.status).toBe(404);
    expect(((await res.json()) as { code: string }).code).toBe('MEDIA_NOT_FOUND');
  });

  it('DELETE: 사용처가 있으면 409 MEDIA_IN_USE(+usages)이고 파일은 남는다', async () => {
    const [id] = (await seed({ prefix: 'fx-busy', count: 1, usages: USAGES })).ids;

    const res = await remove(id!);

    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({
      statusCode: 409,
      code: 'MEDIA_IN_USE',
      usages: USAGES,
    });
    const still = await list('kind=image&page=1&size=50');
    expect(still.items.map((item) => item.id)).toContain(id);
  });

  it('DELETE: 사용처가 없으면 204로 지우고 다시 지우면 404다', async () => {
    const [id] = (await seed({ prefix: 'fx-gone', count: 1 })).ids;

    expect((await remove(id!)).status).toBe(204);

    const after = await list('kind=image&page=1&size=50');
    expect(after.items.map((item) => item.id)).not.toContain(id);
    expect((await remove(id!)).status).toBe(404);
  });

  // M4-U8a: 미디어 화면이 PDF를 올리고 받는 흐름을 픽스처로 시험할 수 있어야 한다(계약: POST kind=document → 201 DOCUMENT).
  const upload = (name: string, kind: 'image' | 'document', type: string) => {
    const form = new FormData();
    form.append('file', new Blob(['x'], { type }), name);
    form.append('kind', kind);
    return fetch(`${base}${MEDIA}`, { method: 'POST', headers: WRITE, body: form });
  };

  it('POST kind=document: 문서(DOCUMENT·application/pdf·가로세로 없음)로 더하고 주소는 실제로 PDF로 열린다', async () => {
    const res = await upload('fx-upload.pdf', 'document', 'application/pdf');

    expect(res.status).toBe(201);
    const dto = (await res.json()) as Schemas['MediaDto'];
    expect(dto).toMatchObject({
      kind: 'DOCUMENT',
      mimeType: 'application/pdf',
      originalName: 'fx-upload.pdf',
      width: null,
      height: null,
    });
    expect(dto.url).toMatch(/^\/uploads\/fixtures\/document-\d+\.pdf$/);
    const listed = await list('kind=document&page=1&size=50');
    expect(listed.items.map((item) => item.id)).toContain(dto.id);
    const file = await get(dto.url, ACCESS);
    expect(file.status).toBe(200);
    expect(file.headers.get('content-type')).toBe('application/pdf');
    expect(
      Buffer.from(await file.arrayBuffer())
        .subarray(0, 5)
        .toString(),
    ).toBe('%PDF-');
  });

  it('/uploads/fixtures/anim-<n>.gif는 실제 GIF 파일로 열린다(GIF 다운로드 시험용)', async () => {
    const file = await get('/uploads/fixtures/anim-1.gif', ACCESS);

    expect(file.status).toBe(200);
    expect(file.headers.get('content-type')).toBe('image/gif');
    expect(
      Buffer.from(await file.arrayBuffer())
        .subarray(0, 6)
        .toString('latin1'),
    ).toBe('GIF89a');
  });

  it('POST kind=image는 이전처럼 이미지다', async () => {
    const res = await upload('fx-upload.png', 'image', 'image/png');

    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ kind: 'IMAGE', mimeType: 'image/png' });
  });

  // M4-U8f: 사용처 조회(GET /api/admin/media/{id}/usages) 흉내. 응답 모양은 백엔드 §5.5 "사용처 보기": { items: [{ ownerType, ownerId, title, postId }] }.
  describe('GET /{id}/usages (M4-U8f)', () => {
    type UsageList = Schemas['MediaUsageListResponseDto'];
    const NAMED = [
      { ownerType: 'experience', ownerId: '8', title: '가나다 주식회사', postId: null },
      { ownerType: 'post', ownerId: '41', title: '첫 글', postId: 12 },
      { ownerType: 'profile', ownerId: '1', title: null, postId: null },
    ];
    const usagesOf = (id: string, headers: Record<string, string> = ACCESS) =>
      fetch(`${base}${MEDIA}/${id}/usages`, { headers });

    it('시험 도구가 단 사용처를 준 순서 그대로 { items }로 돌려준다', async () => {
      const [id] = (await seed({ prefix: 'fx-usg', count: 1, usages: NAMED })).ids;

      const res = await usagesOf(id!);

      expect(res.status).toBe(200);
      expect(((await res.json()) as UsageList).items).toEqual(NAMED);
    });

    it('title·postId를 빼고 단 사용처는 null로 돌려준다', async () => {
      const [id] = (await seed({ prefix: 'fx-usg-min', count: 1, usages: USAGES })).ids;

      const body = (await (await usagesOf(id!)).json()) as UsageList;

      expect(body.items).toEqual([
        { ownerType: 'post', ownerId: '12', title: null, postId: null },
        { ownerType: 'post_draft', ownerId: '7', title: null, postId: null },
      ]);
    });

    it('사용처가 없으면 빈 배열, 없는 id는 404 MEDIA_NOT_FOUND다', async () => {
      const [id] = (await seed({ prefix: 'fx-usg-none', count: 1 })).ids;

      expect(await (await usagesOf(id!)).json()).toEqual({ items: [] });
      const missing = await usagesOf('00000000-0000-4000-8000-ffffffffffff');
      expect(missing.status).toBe(404);
      expect(((await missing.json()) as { code: string }).code).toBe('MEDIA_NOT_FOUND');
    });

    it('쿠키 없으면 401이다(읽기라 CSRF 헤더는 요구하지 않는다)', async () => {
      const [id] = (await seed({ prefix: 'fx-usg-auth', count: 1, usages: NAMED })).ids;

      expect((await usagesOf(id!, {})).status).toBe(401);
      expect((await usagesOf(id!, ACCESS)).status).toBe(200);
    });

    it('삭제 거부(409)의 usages는 예전처럼 ownerType·ownerId만 담는다', async () => {
      const [id] = (await seed({ prefix: 'fx-usg-409', count: 1, usages: NAMED })).ids;

      const res = await remove(id!);

      expect(res.status).toBe(409);
      expect(((await res.json()) as { usages: unknown[] }).usages).toEqual(
        NAMED.map(({ ownerType, ownerId }) => ({ ownerType, ownerId })),
      );
    });

    it('시험 도구는 잘못된 title·postId를 400으로 거부한다', async () => {
      const post = (usages: unknown) =>
        fetch(`${base}${SEED_PATH}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ prefix: 'fx-usg-bad', count: 1, usages }),
        });

      expect((await post([{ ownerType: 'post', ownerId: '1', title: 5 }])).status).toBe(400);
      expect((await post([{ ownerType: 'post', ownerId: '1', postId: 'x' }])).status).toBe(400);
    });
  });

  it('시험 도구는 잘못된 kind·usages를 400으로 거부한다', async () => {
    const post = (body: object) =>
      fetch(`${base}${SEED_PATH}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

    expect((await post({ prefix: 'fx-bad', count: 1, kind: 'video' })).status).toBe(400);
    expect((await post({ prefix: 'fx-bad', count: 1, usages: 'x' })).status).toBe(400);
  });
});

// M4-T3 규약 13: 공개 화면 테마 조회. 항상 SYSTEM이라 공개 화면은 prefers-color-scheme을 따르고, 기준 이미지가 그대로 쓰인다.
describe('GET /api/site-settings (M4-T3)', () => {
  it('SYSTEM 과 Home 섹션 꺼짐(세 값 false)을 공용 캐시 헤더와 함께 준다', async () => {
    const { res, body } = await getJson<Schemas['SiteSettingsDto']>('/api/site-settings');

    expect(res.status).toBe(200);
    expect(body).toEqual({
      publicTheme: 'SYSTEM',
      showHomeProfile: false,
      showHomeTechStacks: false,
      showHomeProjects: false,
    });
    expect(res.headers.get('cache-control')).toBe(CACHE_CONTROL.public);
  });
});

// M4-06a: 공개 프로젝트·기술 스택 조회. 백엔드 계약(openapi.json)과 같게 동작하는지 본다.
describe('GET /api/projects·/api/tech-stacks (M4-06a)', () => {
  const projects = (query = '') => getJson<Schemas['ProjectSummaryDto'][]>(`/api/projects${query}`);
  const techStacks = (query = '') => getJson<Schemas['TechStackDto'][]>(`/api/tech-stacks${query}`);

  it('프로젝트 5개를 공용 캐시 헤더와 함께 순서대로 준다', async () => {
    const { res, body } = await projects();

    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe(CACHE_CONTROL.public);
    expect(body).toHaveLength(5);
    expect(new Set(body.map((item) => item.slug)).size).toBe(5);
  });

  it('모든 프로젝트에 썸네일이 있고 기존 COVER 자산을 가리킨다', async () => {
    const { body } = await projects();

    for (const item of body) {
      expect(COVER_FILES.map((file) => `/uploads/fixtures/${file}`)).toContain(item.thumbnailUrl);
    }
  });

  it('목록의 기술은 앞 3개까지다(기술 4개인 프로젝트도 3개만)', async () => {
    const { body } = await projects();

    const full = body.find((item) => item.slug === PROJECT_FULL_SLUG)!;
    expect(full.techStacks).toHaveLength(PROJECT_CARD_TECH_LIMIT);
    for (const item of body) {
      expect(item.techStacks.length).toBeLessThanOrEqual(PROJECT_CARD_TECH_LIMIT);
    }
  });

  it('역할·날짜가 없는 프로젝트(null)와 긴 제목 프로젝트가 있다', async () => {
    const { body } = await projects();

    const minimal = body.find((item) => item.slug === PROJECT_MINIMAL_SLUG)!;
    expect([minimal.role, minimal.startedOn, minimal.endedOn]).toEqual([null, null, null]);
    expect(body.find((item) => item.slug === PROJECT_LONG_SLUG)!.title.length).toBeGreaterThan(60);
  });

  it('카드에 안 나오는 기술(4번째로만 쓴 것)은 어느 카드에도 없고, 안 쓰는 기술도 없다', async () => {
    const { body } = await projects();

    const shown = new Set(body.flatMap((item) => item.techStacks.map((tech) => tech.slug)));
    expect(shown.has(HIDDEN_TECH_SLUG)).toBe(false);
    expect(shown.has(UNUSED_TECH_SLUG)).toBe(false);
    expect(shown.size).toBeGreaterThanOrEqual(3);
  });

  it('?tech=는 4번째 이후 기술도 포함해 그 기술을 쓰는 프로젝트만 준다', async () => {
    const { body } = await projects(`?tech=${HIDDEN_TECH_SLUG}`);

    expect(body.map((item) => item.slug)).toEqual([PROJECT_FULL_SLUG]);
    // 필터로 찾았어도 응답의 기술은 앞 3개까지다
    expect(body[0]!.techStacks.map((tech) => tech.slug)).not.toContain(HIDDEN_TECH_SLUG);
  });

  it('?tech=가 카드에 보이는 기술이면 그 기술을 쓰는 프로젝트를 순서대로 준다', async () => {
    const all = (await projects()).body;
    const { body } = await projects('?tech=typescript');

    expect(body.length).toBeGreaterThan(1);
    expect(body.length).toBeLessThan(all.length);
    const order = all.map((item) => item.slug).filter((slug) => body.some((b) => b.slug === slug));
    expect(body.map((item) => item.slug)).toEqual(order);
  });

  it('등록만 되고 안 쓰이는 기술이나 없는 slug면 빈 배열(200)이다', async () => {
    for (const slug of [UNUSED_TECH_SLUG, MISSING_TECH_SLUG, 'Bad Slug!']) {
      const { res, body } = await projects(`?tech=${encodeURIComponent(slug)}`);
      expect(res.status, slug).toBe(200);
      expect(body, slug).toEqual([]);
    }
  });

  it('?featured=true는 Featured 프로젝트만, 그 밖의 값은 필터 없음이다', async () => {
    const all = (await projects()).body;
    const featured = (await projects('?featured=true')).body;
    const loose = (await projects('?featured=yes')).body;

    expect(featured.length).toBeGreaterThan(0);
    expect(featured.every((item) => item.isFeatured)).toBe(true);
    expect(featured.length).toBeLessThan(all.length);
    expect(loose).toEqual(all);
  });

  it('기술 스택 목록은 등록 순서대로 전부 준다(안 쓰이는 기술 포함)', async () => {
    const { res, body } = await techStacks();

    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe(CACHE_CONTROL.public);
    expect(body).toEqual(FIXTURE_TECH_STACKS);
    expect(body.map((tech) => tech.slug)).toContain(UNUSED_TECH_SLUG);
    expect(body.map((tech) => tech.slug)).toContain(HIDDEN_TECH_SLUG);
  });

  it('?home=true는 홈 노출 기술만, 그 밖의 값은 필터 없음이다', async () => {
    const all = (await techStacks()).body;
    const home = (await techStacks('?home=true')).body;
    const loose = (await techStacks('?home=1')).body;

    expect(home.length).toBeGreaterThan(0);
    expect(home.length).toBeLessThan(all.length);
    expect(loose).toEqual(all);
  });

  it('프로젝트의 기술은 모두 기술 스택 목록에 있는 값과 같다', async () => {
    const registered = (await techStacks()).body;
    const { body } = await projects();

    for (const tech of body.flatMap((item) => item.techStacks)) {
      expect(registered).toContainEqual({ ...tech, category: expect.anything() });
    }
  });

  it('Home 스위치는 계속 모두 꺼져 있다(기존 화면은 그대로)', async () => {
    const { body } = await getJson<Schemas['SiteSettingsDto']>('/api/site-settings');

    expect([body.showHomeProfile, body.showHomeTechStacks, body.showHomeProjects]).toEqual([
      false,
      false,
      false,
    ]);
  });
});

// M4-06b: 프로젝트 상세 내부 조회. 백엔드 계약(openapi.json InternalProjectsController_detail)과 같게 동작하는지 본다.
describe('GET /internal/projects/{slug} (M4-06b)', () => {
  const withKey = { 'X-Internal-Key': KEY };
  const detail = (slug: string, headers: Record<string, string> = withKey) =>
    getJson<Schemas['InternalProjectDto']>(`/internal/projects/${slug}`, headers);
  const listed = async () => (await getJson<Schemas['ProjectSummaryDto'][]>('/api/projects')).body;

  it('키가 맞으면 { project } 한 응답으로 메타와 원문을 주고 private, no-store이다', async () => {
    const { res, body } = await detail(PROJECT_FULL_SLUG);

    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(body.project.slug).toBe(PROJECT_FULL_SLUG);
    expect(typeof body.project.contentMd).toBe('string');
    expect(typeof body.project.updatedAt).toBe('string');
  });

  it('공개 목록의 프로젝트 5개 모두 상세가 열리고 목록과 같은 값이다', async () => {
    const summaries = await listed();
    expect(summaries).toHaveLength(5);

    for (const summary of summaries) {
      const { res, body } = await detail(summary.slug);
      expect(res.status, summary.slug).toBe(200);
      const { project } = body;
      expect(project.title).toBe(summary.title);
      expect(project.summary).toBe(summary.summary);
      expect([project.role, project.startedOn, project.endedOn]).toEqual([
        summary.role,
        summary.startedOn,
        summary.endedOn,
      ]);
      expect(project.thumbnailUrl).toBe(summary.thumbnailUrl);
      expect(project.isFeatured).toBe(summary.isFeatured);
      // 목록의 기술은 상세 기술의 앞쪽(고른 순서)이다
      expect(project.techStacks.slice(0, summary.techStacks.length)).toEqual(summary.techStacks);
    }
  });

  it('상세의 기술은 전부 준다: 모두 채운 프로젝트는 4개(목록은 3개), 긴 제목 프로젝트에는 긴 이름의 기술이 더해진다', async () => {
    const full = (await detail(PROJECT_FULL_SLUG)).body.project;
    const summaryOfFull = (await listed()).find((item) => item.slug === PROJECT_FULL_SLUG)!;
    expect(summaryOfFull.techStacks).toHaveLength(PROJECT_CARD_TECH_LIMIT);
    expect(full.techStacks.length).toBeGreaterThan(PROJECT_CARD_TECH_LIMIT);
    expect(full.techStacks.map((tech) => tech.slug)).toContain(HIDDEN_TECH_SLUG);

    const long = (await detail(PROJECT_LONG_SLUG)).body.project;
    expect(long.techStacks.map((tech) => tech.name)).toContain(PROJECT_LONG_TECH_NAME);
    expect(PROJECT_LONG_TECH_NAME).not.toContain(' ');
  });

  it('모두 채운 프로젝트: 링크 2개, 제목·목록·코드 블록·표가 있는 본문', async () => {
    const { project } = (await detail(PROJECT_FULL_SLUG)).body;

    expect(project.githubUrl).toBe(PROJECT_GITHUB_URL);
    expect(project.demoUrl).toBe(PROJECT_DEMO_URL);
    expect(project.githubUrl).toMatch(/^https:\/\//);
    for (const fragment of PROJECT_RAW_FRAGMENTS) expect(project.contentMd).toContain(fragment);
    expect(project.contentMd).toMatch(/^## /m);
    expect(project.contentMd).toMatch(/^### /m);
    expect(project.contentMd).toMatch(/^- /m);
  });

  it('종료일이 있는 프로젝트, 링크가 하나뿐인 프로젝트, 링크·본문·역할·날짜가 없는 프로젝트가 있다', async () => {
    const ended = (await detail(PROJECT_ENDED_SLUG)).body.project;
    expect(ended.startedOn).not.toBeNull();
    expect(ended.endedOn).not.toBeNull();
    expect([ended.githubUrl === null, ended.demoUrl === null].filter(Boolean)).toHaveLength(1);

    const minimal = (await detail(PROJECT_MINIMAL_SLUG)).body.project;
    expect([minimal.role, minimal.startedOn, minimal.endedOn]).toEqual([null, null, null]);
    expect([minimal.githubUrl, minimal.demoUrl, minimal.contentMd]).toEqual([null, null, null]);
    expect(minimal.techStacks.length).toBeGreaterThan(0);

    expect((await detail(PROJECT_DATA_SLUG)).body.project.endedOn).not.toBeNull();
  });

  it('긴 제목 프로젝트는 상세에서도 긴 제목이고, 진행 중(종료일 없음)이다', async () => {
    const { project } = (await detail(PROJECT_LONG_SLUG)).body;

    expect(project.title.length).toBeGreaterThan(60);
    expect(project.startedOn).not.toBeNull();
    expect(project.endedOn).toBeNull();
  });

  it('PROJECT_DETAILS가 응답과 같고 목록과 같은 순서의 5개다', async () => {
    const summaries = await listed();

    expect(PROJECT_DETAILS.map((item) => item.slug)).toEqual(summaries.map((item) => item.slug));
    const { body } = await detail(PROJECT_FULL_SLUG);
    expect(body.project).toEqual(PROJECT_DETAILS.find((item) => item.slug === PROJECT_FULL_SLUG));
  });

  it('없는 slug는 404 PROJECT_NOT_FOUND이고 다른 주소로 보내지 않는다', async () => {
    const res = await get(`/internal/projects/${PROJECT_MISSING_SLUG}`, withKey);
    const body = (await res.json()) as Schemas['ErrorResponseDto'];

    expect(res.status).toBe(404);
    expect(body.code).toBe('PROJECT_NOT_FOUND');
    expect(res.headers.get('location')).toBeNull();
  });

  it('키가 없거나 틀리면 401이다(없는 slug도 같다: 있는지 없는지 알 수 없다)', async () => {
    const wrong = { 'X-Internal-Key': 'wrong-key-not-secret' };
    for (const slug of [PROJECT_FULL_SLUG, PROJECT_MISSING_SLUG]) {
      expect((await get(`/internal/projects/${slug}`)).status, `${slug} 키 없음`).toBe(401);
      expect((await get(`/internal/projects/${slug}`, wrong)).status, `${slug} 틀린 키`).toBe(401);
    }
  });

  it('시험용 slug는 각각 500·401로 답한다', async () => {
    expect((await get(`/internal/projects/${PROJECT_SERVER_ERROR_SLUG}`, withKey)).status).toBe(
      500,
    );
    expect((await get(`/internal/projects/${PROJECT_UNAUTHORIZED_SLUG}`, withKey)).status).toBe(
      401,
    );
  });

  it('호출 접두사 slug는 모두 채운 프로젝트 복제로 열린다', async () => {
    const slug = `${PROJECT_CALL_PROBE_PREFIX}abc`;
    const { res, body } = await detail(slug);

    expect(res.status).toBe(200);
    expect(body.project.slug).toBe(slug);
    expect(body.project.title).toBe(PROJECT_DETAILS[0]!.title);
  });

  it('호출 수는 projectCallKey(slug)로 센다(없는 slug도 센다)', async () => {
    const slug = `no-such-project-${Date.now()}`;
    await detail(slug);
    await detail(slug);

    const { body } = await getJson<{ slug: string; count: number }>(
      `${CALLS_PATH}?slug=${encodeURIComponent(projectCallKey(slug))}`,
    );
    expect(body.count).toBe(2);
  });

  it('/api/internal/projects/*·/api/projects/{slug}는 없다(404)', async () => {
    expect((await get(`/api/internal/projects/${PROJECT_FULL_SLUG}`, withKey)).status).toBe(404);
    expect((await get(`/api/projects/${PROJECT_FULL_SLUG}`)).status).toBe(404);
  });

  it('프로젝트 목록 응답은 바뀌지 않았다(기술 3개 한도, 상세 전용 값이 새지 않음)', async () => {
    for (const item of await listed()) {
      expect(item).not.toHaveProperty('contentMd');
      expect(item).not.toHaveProperty('githubUrl');
      expect(item.techStacks.length).toBeLessThanOrEqual(PROJECT_CARD_TECH_LIMIT);
    }
  });
});

// M4-07a: 공개 프로필·경력 조회. 백엔드 계약(openapi.json ProfileDto·ExperienceDto)과 같은 모양이고 값은 모두 가짜다.
describe('GET /api/profile·/api/experiences (M4-07a)', () => {
  const profile = () => getJson<Schemas['ProfileDto']>('/api/profile');
  const experiences = () => getJson<Schemas['ExperienceDto'][]>('/api/experiences');

  it('프로필은 공용 캐시 헤더와 함께 ProfileDto 필드를 모두 준다', async () => {
    const { res, body } = await profile();

    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe(CACHE_CONTROL.public);
    expect(body).toEqual(FIXTURE_PROFILE);
    expect(Object.keys(body).sort()).toEqual(
      [
        'avatarUrl',
        'bio',
        'email',
        'headline',
        'intro',
        'name',
        'resumeUrl',
        'socialLinks',
        'title',
      ].sort(),
    );
  });

  it('소셜 링크 5종이 모두 있고 순서가 type 이름 순서가 아니다(API 순서 확인용)', async () => {
    const { body } = await profile();

    const types = body.socialLinks.map((link) => link.type);
    expect([...types].sort()).toEqual(['github', 'linkedin', 'website', 'x', 'youtube']);
    expect(types).not.toEqual([...types].sort());
    for (const link of body.socialLinks)
      expect(link.url).toMatch(/^https:\/\/.+\.example\.invalid/);
  });

  it('이력서가 있고, 소개문(bio)은 여러 줄이며 160자보다 길다', async () => {
    const { body } = await profile();

    expect(body.resumeUrl).toMatch(/^https:\/\//);
    expect(body.bio).toBe(PROFILE_BIO);
    expect(body.bio.split('\n').length).toBeGreaterThanOrEqual(3);
    expect(body.bio.length).toBeGreaterThan(160);
    // 메타 설명은 앞 160자다. 그 안에 줄바꿈이 있고 160번째 글자가 공백이 아니어야 시험이 흔들리지 않는다.
    expect(body.bio.slice(0, 160)).toContain('\n');
    expect(body.bio.charAt(159)).not.toMatch(/\s/);
  });

  it('이메일은 375px에서 한 줄에 못 들어갈 만큼 길고 공백이 없다', async () => {
    const { body } = await profile();

    expect(body.email.length).toBeGreaterThan(50);
    expect(body.email).not.toMatch(/\s/);
    expect(body.email).toMatch(/@.+\.example\.com$/);
  });

  it('경력은 공용 캐시 헤더와 함께 4개를 순서대로 준다(진행 중·로고 없음·여러 줄 설명·긴 회사 이름)', async () => {
    const { res, body } = await experiences();

    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe(CACHE_CONTROL.public);
    expect(body).toEqual(FIXTURE_EXPERIENCES);
    expect(body).toHaveLength(4);
    expect(new Set(body.map((item) => item.id)).size).toBe(4);
    expect(body.some((item) => item.endedOn === null)).toBe(true);
    expect(body.find((item) => item.company === EXPERIENCE_NO_LOGO_COMPANY)?.logoUrl).toBeNull();
    expect(body.some((item) => item.description.includes('\n'))).toBe(true);
    expect(body.some((item) => item.company === EXPERIENCE_LONG_COMPANY)).toBe(true);
    expect(Object.keys(body[0]!).sort()).toEqual(
      ['company', 'description', 'endedOn', 'id', 'logoUrl', 'role', 'startedOn'].sort(),
    );
  });

  it('경력의 로고는 /uploads/fixtures 자산을 가리키고 실제로 열린다', async () => {
    const { body } = await experiences();

    const logos = body.map((item) => item.logoUrl).filter((url): url is string => url !== null);
    expect(logos.length).toBeGreaterThanOrEqual(2);
    for (const url of logos) {
      const res = await fetch(`${base}${url}`);
      expect(res.status, url).toBe(200);
    }
  });

  it('기술 스택 목록은 /about이 쓰는 전체(필터 없음)에 6개가 있다', async () => {
    const { body } = await getJson<Schemas['TechStackDto'][]>('/api/tech-stacks');

    expect(body).toHaveLength(6);
  });

  it('Home 스위치는 계속 꺼져 있다(Home·Footer 기존 화면은 바뀌지 않는다)', async () => {
    const { body } = await getJson<Schemas['SiteSettingsDto']>('/api/site-settings');

    expect([body.showHomeProfile, body.showHomeTechStacks, body.showHomeProjects]).toEqual([
      false,
      false,
      false,
    ]);
  });
});
