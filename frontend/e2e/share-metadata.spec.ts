import { expect, test, type Page } from '@playwright/test';
import {
  EMOJI_TITLE_SLUG,
  EXCERPT_ONLY_QUERY,
  LONG_SLUG,
  NO_COVER_SLUG,
  OLD_SLUG,
  OLD_SLUG_TARGET,
  PROJECT_FULL_SLUG,
  projectDetailOf,
} from './fixtures/server';
import { openBlog } from './helpers/blog';
import { postBySlug, readMeta } from './helpers/post';
import { searchPath } from './helpers/search';

// FEAT-273 ① 필수 검증: 링크 공유용 기본 이미지·설명. 실제 빌드(prod) + 픽스처 서버의 `<head>`를 본다.
// 규약 1(이미지 응답)·2(루트 기본값 상속)·3(절대 주소·크기·대체 텍스트)·4~5(Home·목록·About)·6~7(글·프로젝트 상세)·8(하나씩).
// 특히 Next의 얕은 병합: 하위 페이지가 openGraph를 따로 정하면 루트 기본값(이미지 등)이 통째로 사라진다.
// 그래서 검색·404(상속)와 목록·About(각자 정함) 모두에서 기본 이미지가 남는지 본다.

const SITE_DESCRIPTION = '개발자 Jason의 기술 블로그';
const DEFAULT_IMAGE_PATH = '/og-default.png';
const IMAGE_ALT = 'jblog — 개발자 Jason의 기술 블로그';
const IMAGE_WIDTH = 1200;
const IMAGE_HEIGHT = 630;
const PNG_WIDTH_OFFSET = 16; // PNG 시그니처 8 + IHDR 길이·이름 8 다음의 가로·세로(각 4바이트)
const PNG_HEIGHT_OFFSET = 20;
const OK_STATUS = 200;
const NOT_FOUND_STATUS = 404;
const TEMPORARY_REDIRECT_STATUS = 307;
const PERMANENT_REDIRECT_STATUS = 308;

const shareImagePath = (slug: string) => `/blog/${slug}/share-image.png`;
const originOf = (page: Page) => new URL(page.url()).origin;

/** 한 페이지에 og:image·og:title·description·og:description은 각각 하나다 (규약 8). */
async function expectSingleTags(page: Page) {
  const { property, name } = await readMeta(page);
  expect(property['og:image'], 'og:image 개수').toHaveLength(1);
  expect(property['og:title'], 'og:title 개수').toHaveLength(1);
  expect(property['og:description'], 'og:description 개수').toHaveLength(1);
  expect(name['description'], 'description 개수').toHaveLength(1);
}

/** 기본 이미지가 절대 주소·크기·대체 텍스트와 함께 나가고 카드는 큰 이미지다 (규약 2·3). */
async function expectDefaultImage(page: Page) {
  const { property, name } = await readMeta(page);
  expect(property['og:image']).toEqual([`${originOf(page)}${DEFAULT_IMAGE_PATH}`]);
  expect(property['og:image:width']).toEqual([String(IMAGE_WIDTH)]);
  expect(property['og:image:height']).toEqual([String(IMAGE_HEIGHT)]);
  expect(property['og:image:alt']).toEqual([IMAGE_ALT]);
  expect(name['twitter:card']).toEqual(['summary_large_image']);
  // Twitter 제목·설명·이미지는 og와 같다
  expect(name['twitter:title']).toEqual(property['og:title']);
  expect(name['twitter:description']).toEqual(property['og:description']);
  expect(name['twitter:image']).toEqual(property['og:image']);
}

/** 목록·About: og:title은 탭 제목과 같고, og:url은 canonical과 같다 (규약 5). */
async function expectTitleAndUrlFollowPage(page: Page, expectedTitle: string) {
  const meta = await readMeta(page);
  expect(meta.title).toBe(expectedTitle);
  expect(meta.property['og:title']).toEqual([expectedTitle]);
  expect(meta.canonical).not.toBeNull();
  expect(meta.property['og:url']).toEqual([meta.canonical]);
}

test.describe('기본 이미지 파일 (규약 1)', () => {
  test('GET /og-default.png는 200 image/png이고 1200×630이다', async ({ request }) => {
    const response = await request.get(DEFAULT_IMAGE_PATH);

    expect(response.status()).toBe(OK_STATUS);
    expect(response.headers()['content-type']).toContain('image/png');
    const body = await response.body();
    expect(body.subarray(1, 4).toString('ascii'), 'PNG 시그니처').toBe('PNG');
    expect(body.readUInt32BE(PNG_WIDTH_OFFSET)).toBe(IMAGE_WIDTH);
    expect(body.readUInt32BE(PNG_HEIGHT_OFFSET)).toBe(IMAGE_HEIGHT);
  });

  test('og:image 주소로 실제 이미지를 받을 수 있다(절대 주소가 살아 있다)', async ({
    page,
    request,
  }) => {
    await openBlog(page, '/');
    const { property } = await readMeta(page);

    const response = await request.get(property['og:image']?.[0] ?? 'invalid:');
    expect(response.status()).toBe(OK_STATUS);
    expect(response.headers()['content-type']).toContain('image/png');
  });
});

test.describe('Home (규약 2~4)', () => {
  test('og:title jblog, og:url 사이트 주소, 설명·기본 이미지·website·site_name', async ({
    page,
  }) => {
    await openBlog(page, '/');

    const meta = await readMeta(page);
    expect(meta.property['og:title']).toEqual(['jblog']);
    expect(meta.property['og:type']).toEqual(['website']);
    expect(meta.property['og:site_name']).toEqual(['jblog']);
    expect(meta.description).toBe(SITE_DESCRIPTION);
    expect(meta.property['og:description']).toEqual([SITE_DESCRIPTION]);
    // Next는 루트 주소의 끝 `/`를 지울 수 있어 URL로 비교한다.
    const url = new URL(meta.property['og:url']?.[0] ?? 'invalid:');
    expect(url.origin).toBe(originOf(page));
    expect(url.pathname).toBe('/');
    expect(url.search).toBe('');
    await expectDefaultImage(page);
    await expectSingleTags(page);
  });

  test('회귀: 탭 제목 jblog와 canonical은 그대로다', async ({ page }) => {
    await openBlog(page, '/');

    const meta = await readMeta(page);
    expect(meta.title).toBe('jblog');
    expect(new URL(meta.canonical ?? 'invalid:').pathname).toBe('/');
  });
});

test.describe('글 목록 (규약 5)', () => {
  const listPaths: Array<[string, string]> = [
    ['필터 없음', '/blog'],
    ['카테고리 필터', '/blog?category=backend'],
    ['태그 필터', '/blog?tag=nextjs'],
  ];

  for (const [label, path] of listPaths) {
    test(`${label}: og:title은 탭 제목과 같고 og:url은 canonical, 설명은 사이트 설명, 기본 이미지가 남는다`, async ({
      page,
    }) => {
      await openBlog(page, path);

      const title = await page.title();
      expect(title).toMatch(/Blog \| jblog$/);
      await expectTitleAndUrlFollowPage(page, title);
      const meta = await readMeta(page);
      expect(meta.description).toBe(SITE_DESCRIPTION);
      expect(meta.property['og:description']).toEqual([SITE_DESCRIPTION]);
      expect(meta.property['og:type']).toEqual(['website']);
      expect(meta.property['og:site_name']).toEqual(['jblog']);
      await expectDefaultImage(page);
      await expectSingleTags(page);
    });
  }

  test('og:url은 절대 주소다(필터 포함)', async ({ page }) => {
    await openBlog(page, '/blog?category=backend');

    const { property } = await readMeta(page);
    expect(property['og:url']).toEqual([`${originOf(page)}/blog?category=backend`]);
  });

  test('필터 제목은 og:title에도 들어간다', async ({ page }) => {
    await openBlog(page, '/blog?tag=nextjs');

    const { property } = await readMeta(page);
    expect(property['og:title']?.[0]).toBe('#Next.js · Blog | jblog');
  });
});

test.describe('프로젝트 목록 (규약 5)', () => {
  const listPaths: Array<[string, string]> = [
    ['필터 없음', '/projects'],
    ['기술 필터', '/projects?tech=typescript'],
  ];

  for (const [label, path] of listPaths) {
    test(`${label}: og:title은 탭 제목과 같고 og:url은 canonical, 설명은 사이트 설명, 기본 이미지가 남는다`, async ({
      page,
    }) => {
      await openBlog(page, path);

      const title = await page.title();
      expect(title).toMatch(/Projects \| jblog$/);
      await expectTitleAndUrlFollowPage(page, title);
      const meta = await readMeta(page);
      expect(meta.description).toBe(SITE_DESCRIPTION);
      expect(meta.property['og:description']).toEqual([SITE_DESCRIPTION]);
      expect(meta.property['og:site_name']).toEqual(['jblog']);
      await expectDefaultImage(page);
      await expectSingleTags(page);
    });
  }

  test('기술 필터 제목은 og:title에도 들어가고 og:url은 필터 주소다', async ({ page }) => {
    await openBlog(page, '/projects?tech=typescript');

    const { property } = await readMeta(page);
    expect(property['og:title']?.[0]).toMatch(/ · Projects \| jblog$/);
    expect(property['og:url']).toEqual([`${originOf(page)}/projects?tech=typescript`]);
  });
});

test.describe('About (규약 5)', () => {
  test('og:title "About | jblog", og:url /about, 설명은 프로필 소개(og와 같다), 기본 이미지가 남는다', async ({
    page,
  }) => {
    await openBlog(page, '/about');

    await expectTitleAndUrlFollowPage(page, 'About | jblog');
    const meta = await readMeta(page);
    expect(meta.property['og:url']).toEqual([`${originOf(page)}/about`]);
    expect(meta.description).not.toBe(SITE_DESCRIPTION);
    expect(meta.description).toBeTruthy();
    expect(meta.property['og:description']).toEqual([meta.description]);
    await expectDefaultImage(page);
    await expectSingleTags(page);
  });
});

test.describe('따로 정하지 않은 페이지는 루트 기본값을 상속한다 (규약 2)', () => {
  test('검색: og:title jblog·사이트 설명·기본 이미지, 탭 제목·noindex는 그대로', async ({
    page,
  }) => {
    await openBlog(page, searchPath(EXCERPT_ONLY_QUERY));

    const meta = await readMeta(page);
    expect(meta.title).toBe(`Search: ${EXCERPT_ONLY_QUERY} | jblog`);
    expect(meta.property['og:title']).toEqual(['jblog']);
    expect(meta.description).toBe(SITE_DESCRIPTION);
    expect(meta.property['og:description']).toEqual([SITE_DESCRIPTION]);
    expect(meta.name['robots']?.[0]).toContain('noindex');
    expect(meta.canonical).toBeNull();
    await expectDefaultImage(page);
    await expectSingleTags(page);
  });

  test('404: 상태 404이고 og:title jblog·사이트 설명·기본 이미지, 탭 제목은 그대로', async ({
    page,
  }) => {
    const response = await page.goto('/no-such-page-feat-273');
    expect(response?.status()).toBe(NOT_FOUND_STATUS);

    const meta = await readMeta(page);
    expect(meta.title).toBe('페이지를 찾을 수 없습니다 | jblog');
    expect(meta.property['og:title']).toEqual(['jblog']);
    expect(meta.description).toBe(SITE_DESCRIPTION);
    await expectDefaultImage(page);
    await expectSingleTags(page);
  });

  test('없는 글(사이트 안쪽 404)도 기본 이미지를 상속한다', async ({ page }) => {
    const response = await page.goto('/blog/no-such-post-feat-273');
    expect(response?.status()).toBe(NOT_FOUND_STATUS);

    await expectDefaultImage(page);
    await expectSingleTags(page);
  });
});

test.describe('글 상세 (규약 6·7)', () => {
  test('커버 없는 글: 글별 공유 이미지 + summary_large_image, og:title은 글 제목만, site_name jblog', async ({
    page,
  }) => {
    await openBlog(page, `/blog/${NO_COVER_SLUG}`);
    const post = postBySlug(NO_COVER_SLUG);

    const meta = await readMeta(page);
    expect(meta.property['og:type']).toEqual(['article']);
    expect(meta.property['og:title']).toEqual([post.seoTitle ?? post.title]);
    expect(meta.property['og:site_name']).toEqual(['jblog']);
    expect(meta.property['og:url']).toEqual([`${originOf(page)}/blog/${NO_COVER_SLUG}`]);
    expect(meta.canonical).toBe(`${originOf(page)}/blog/${NO_COVER_SLUG}`);
    expect(meta.title).toBe(`${post.seoTitle ?? post.title} | jblog`);
    const shareImage = meta.property['og:image']?.[0] ?? 'invalid:';
    expect(new URL(shareImage).origin).toBe(originOf(page));
    expect(new URL(shareImage).pathname).toBe(shareImagePath(NO_COVER_SLUG));
    expect(meta.name['twitter:image']).toEqual([shareImage]);
    expect(meta.name['twitter:card']).toEqual(['summary_large_image']);
    expect(meta.property['og:image:width']).toEqual([String(IMAGE_WIDTH)]);
    expect(meta.property['og:image:height']).toEqual([String(IMAGE_HEIGHT)]);
    expect(meta.property['og:image:alt']).toEqual([post.title]);
    await expectSingleTags(page);
  });

  test('커버 있는 글: 이미지는 커버 하나이고 기본 이미지가 섞이지 않는다, site_name jblog', async ({
    page,
  }) => {
    await openBlog(page, `/blog/${LONG_SLUG}`);
    const post = postBySlug(LONG_SLUG);

    const { property, name } = await readMeta(page);
    expect(property['og:image']).toEqual([`${originOf(page)}${post.coverImageUrl}`]);
    expect(name['twitter:image']).toEqual([`${originOf(page)}${post.coverImageUrl}`]);
    expect(name['twitter:card']).toEqual(['summary_large_image']);
    expect(property['og:site_name']).toEqual(['jblog']);
    expect(property['og:title']).toEqual(['긴 글 SEO 제목']);
    expect(JSON.stringify([property, name])).not.toContain('og-default');
    // 기본 이미지의 크기·대체 텍스트가 커버에 섞이지 않는다
    for (const key of ['og:image:width', 'og:image:height', 'og:image:alt']) {
      expect(property[key], key).toBeUndefined();
    }
    expect(name['twitter:title']).toEqual(property['og:title']);
    expect(name['twitter:description']).toEqual(property['og:description']);
    await expectSingleTags(page);
  });
});

test.describe('글별 공유 이미지 (M5-05)', () => {
  test('og:image 주소가 200 image/png 1200×630이고 저장되지 않는다', async ({ page, request }) => {
    await openBlog(page, `/blog/${NO_COVER_SLUG}`);
    const { property } = await readMeta(page);

    const response = await request.get(property['og:image']?.[0] ?? 'invalid:');
    expect(response.status()).toBe(OK_STATUS);
    expect(response.headers()['content-type']).toBe('image/png');
    expect(response.headers()['cache-control']).toBe('no-store');
    const body = await response.body();
    expect(body.readUInt32BE(PNG_WIDTH_OFFSET)).toBe(IMAGE_WIDTH);
    expect(body.readUInt32BE(PNG_HEIGHT_OFFSET)).toBe(IMAGE_HEIGHT);
  });

  test('없는 글(비공개 포함)과 커버 있는 글은 404다', async ({ request }) => {
    for (const slug of ['no-such-post-m5-05', LONG_SLUG]) {
      expect((await request.get(shareImagePath(slug))).status(), slug).toBe(NOT_FOUND_STATUS);
    }
  });

  test('제목에 그릴 수 있는 글자가 없으면 기본 이미지로 임시 이동한다(상대 경로)', async ({
    request,
  }) => {
    const response = await request.get(shareImagePath(EMOJI_TITLE_SLUG), { maxRedirects: 0 });

    expect(response.status()).toBe(TEMPORARY_REDIRECT_STATUS);
    expect(response.headers()['location']).toBe(DEFAULT_IMAGE_PATH);
  });

  test('이전 slug는 새 글의 공유 이미지로 영구 이동한다', async ({ request }) => {
    const response = await request.get(shareImagePath(OLD_SLUG), { maxRedirects: 0 });

    expect(response.status()).toBe(PERMANENT_REDIRECT_STATUS);
    expect(response.headers()['location']).toBe(shareImagePath(OLD_SLUG_TARGET));
  });
});

test.describe('프로젝트 상세 (규약 6·7)', () => {
  test('썸네일 하나만 이미지로 쓰고 기본 이미지가 섞이지 않는다, og:title은 프로젝트명만, site_name jblog', async ({
    page,
  }) => {
    await openBlog(page, `/projects/${PROJECT_FULL_SLUG}`);
    const project = projectDetailOf(PROJECT_FULL_SLUG);

    const { property, name } = await readMeta(page);
    expect(property['og:image']).toEqual([`${originOf(page)}${project.thumbnailUrl}`]);
    expect(name['twitter:card']).toEqual(['summary_large_image']);
    expect(property['og:title']).toEqual([project.title]);
    expect(property['og:site_name']).toEqual(['jblog']);
    expect(JSON.stringify([property, name])).not.toContain('og-default');
    for (const key of ['og:image:width', 'og:image:height', 'og:image:alt']) {
      expect(property[key], key).toBeUndefined();
    }
    expect(name['twitter:title']).toEqual(property['og:title']);
    expect(name['twitter:description']).toEqual(property['og:description']);
    expect(name['twitter:image']).toEqual(property['og:image']);
    await expectSingleTags(page);
  });
});

test.describe('관리자 로그인 (회귀)', () => {
  test('title은 "관리자 | jblog"이고 noindex, nofollow가 그대로다', async ({ page }) => {
    await page.goto('/admin/login');

    const meta = await readMeta(page);
    expect(meta.title).toBe('관리자 | jblog');
    expect(meta.name['robots']?.[0]).toContain('noindex');
    expect(meta.name['robots']?.[0]).toContain('nofollow');
  });
});
