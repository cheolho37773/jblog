import { expect, test } from '@playwright/test';
import { FEATURED_SLUG } from './fixtures/server';
import {
  PROD_WEB_DIRECT_URL,
  REVALIDATE_DUMMY_FIXTURE,
  REVALIDATE_HEADER,
  REVALIDATE_PATH,
} from './fixtures/revalidate';

// M3-09 ① 선작성: 캐시 갱신 수신·RSS·사이트맵 (prod 프로젝트, 픽스처 API).
// baseURL = 프록시 주소(브라우저가 보는 주소). 프론트 서버 직접 주소는 PROD_WEB_DIRECT_URL.

const RECENT_COUNT = 20;
const OK = 200;
const BAD_REQUEST = 400;
const UNAUTHORIZED = 401;
const NOT_FOUND = 404;

const SITE_FALLBACK = 'http://localhost:3200';
const directUrl = `${PROD_WEB_DIRECT_URL}${REVALIDATE_PATH}`;
const validBody = { tags: ['posts', 'projects'] };

test.describe('/feed.xml (브라우저 주소)', () => {
  test('200 이고 application/rss+xml 이며 RSS 2.0 형식이다', async ({ request }) => {
    const response = await request.get('/feed.xml');
    const xml = await response.text();

    expect(response.status()).toBe(OK);
    expect(response.headers()['content-type']).toContain('application/rss+xml');
    expect(xml).toMatch(/<rss[^>]*version="2\.0"/);
    expect(xml).toContain('<language>ko</language>');
    expect(xml).toContain('<title>jblog</title>');
  });

  test('최근 글 최대 20개를 요약과 링크로만 담고 본문은 담지 않는다', async ({
    request,
    baseURL,
  }) => {
    const xml = await (await request.get('/feed.xml')).text();

    const itemCount = xml.match(/<item>/g)?.length ?? 0;
    expect(itemCount).toBeGreaterThan(0);
    expect(itemCount).toBeLessThanOrEqual(RECENT_COUNT);
    expect(xml).toContain(
      `<link>${new URL(`/blog/${FEATURED_SLUG}`, baseURL ?? SITE_FALLBACK)}</link>`,
    );
    expect(xml).toMatch(/<pubDate>[^<]+<\/pubDate>/);
    expect(xml).not.toContain('contentMd');
    expect(xml).not.toContain('content:encoded');
  });

  test('atom self 링크는 브라우저 주소의 /feed.xml 이다', async ({ request, baseURL }) => {
    const xml = await (await request.get('/feed.xml')).text();

    expect(xml).toContain(`href="${new URL('/feed.xml', baseURL ?? SITE_FALLBACK)}"`);
  });
});

test.describe('/sitemap.xml (브라우저 주소)', () => {
  test('200 이고 XML 이며 /·/blog·발행 글을 절대 주소로 담는다', async ({ request, baseURL }) => {
    const response = await request.get('/sitemap.xml');
    const xml = await response.text();

    expect(response.status()).toBe(OK);
    expect(response.headers()['content-type']).toContain('xml');
    expect(xml).toContain('<urlset');
    expect(xml).toContain(`<loc>${new URL('/blog', baseURL ?? SITE_FALLBACK)}</loc>`);
    expect(xml).toContain(
      `<loc>${new URL(`/blog/${FEATURED_SLUG}`, baseURL ?? SITE_FALLBACK)}</loc>`,
    );
    expect(xml).toMatch(new RegExp(`<loc>${new URL('/', baseURL ?? SITE_FALLBACK)}</loc>`));
    expect(xml).toMatch(/<lastmod>[^<]+<\/lastmod>/);
  });

  test('검색·관리자·개발·내부 경로와 쿼리 붙은 주소는 담지 않는다', async ({ request }) => {
    const xml = await (await request.get('/sitemap.xml')).text();

    const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1] ?? '');
    expect(locs.length).toBeGreaterThan(2);
    for (const loc of locs) {
      expect(loc).not.toContain('?');
      expect(new URL(loc).pathname).not.toMatch(/^\/(search|admin|dev|internal)(\/|$)/);
    }
  });
});

test.describe('/internal/revalidate: 브라우저(프록시) 주소는 막힌다', () => {
  test('GET 은 404 이다', async ({ request }) => {
    expect((await request.get(REVALIDATE_PATH)).status()).toBe(NOT_FOUND);
  });

  test('올바른 비밀값·본문을 붙인 POST 도 404 이다(외부에서 닿지 않는다)', async ({ request }) => {
    const response = await request.post(REVALIDATE_PATH, {
      headers: { [REVALIDATE_HEADER]: REVALIDATE_DUMMY_FIXTURE },
      data: validBody,
    });

    expect(response.status()).toBe(NOT_FOUND);
  });
});

test.describe('/internal/revalidate: 프론트 서버 직접 주소', () => {
  test('비밀값 헤더가 없으면 401 UNAUTHORIZED 이다', async ({ request }) => {
    const response = await request.post(directUrl, { data: validBody });

    expect(response.status()).toBe(UNAUTHORIZED);
    expect(await response.json()).toEqual({ error: 'UNAUTHORIZED' });
  });

  test('틀린 비밀값이면 401 이고 응답에 비밀값이 없다', async ({ request }) => {
    const wrong = 'e2e-wrong-dummy-value';
    const response = await request.post(directUrl, {
      headers: { [REVALIDATE_HEADER]: wrong },
      data: validBody,
    });
    const text = await response.text();

    expect(response.status()).toBe(UNAUTHORIZED);
    expect(text).not.toContain(REVALIDATE_DUMMY_FIXTURE);
    expect(text).not.toContain(wrong);
  });

  test('맞는 비밀값이면 200 과 처리한 태그를 돌려준다(no-store)', async ({ request }) => {
    const response = await request.post(directUrl, {
      headers: { [REVALIDATE_HEADER]: REVALIDATE_DUMMY_FIXTURE },
      data: { tags: ['posts', 'projects', 'posts'] },
    });

    expect(response.status()).toBe(OK);
    expect(await response.json()).toEqual({ revalidated: ['posts', 'projects'] });
    expect(response.headers()['cache-control']).toContain('no-store');
  });

  test('맞는 비밀값이라도 본문이 틀리면 400 INVALID_BODY 이다', async ({ request }) => {
    const response = await request.post(directUrl, {
      headers: { [REVALIDATE_HEADER]: REVALIDATE_DUMMY_FIXTURE },
      data: { tags: [] },
    });

    expect(response.status()).toBe(BAD_REQUEST);
    expect(await response.json()).toEqual({ error: 'INVALID_BODY' });
  });

  test('POST 가 아닌 메서드는 200 이 아니다(GET 은 405)', async ({ request }) => {
    const response = await request.get(directUrl, {
      headers: { [REVALIDATE_HEADER]: REVALIDATE_DUMMY_FIXTURE },
    });

    expect(response.status()).toBe(405);
  });
});
