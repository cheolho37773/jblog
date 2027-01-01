import { expect, test, type Page } from '@playwright/test';
import { FEATURED_SLUG } from './fixtures/server';
import { openBlog } from './helpers/blog';

// M5-02: 첫 화면에 보이는 그림만 먼저 받고, 공개 화면의 제목 단계가 건너뛰지 않는다.

/** 본문(main)의 그림마다 먼저 받는지(high), 늦게 받는지(lazy) */
const imageOrder = (page: Page) =>
  page.locator('main img').evaluateAll((images) =>
    images.map((img) => ({
      isFirst: img.getAttribute('fetchpriority') === 'high',
      isLazy: img.getAttribute('loading') === 'lazy',
    })),
  );

for (const path of ['/', '/blog', '/blog?category=frontend', '/search?q=캐시', '/projects']) {
  test(`${path}: 맨 앞 그림 하나를 가장 먼저 받고, 늦게 받는 그림이 그보다 앞에 없다`, async ({
    page,
  }) => {
    await openBlog(page, path);
    const images = await imageOrder(page);
    expect(images.length).toBeGreaterThan(0);
    expect(images.filter((image) => image.isFirst)).toHaveLength(1);
    expect(images[0]).toEqual({ isFirst: true, isLazy: false });
  });
}

test('/blog: 대표 글 아래 목록의 그림은 모두 늦게 받는다', async ({ page }) => {
  await openBlog(page, '/blog');
  const [, ...listImages] = await imageOrder(page);
  expect(listImages.length).toBeGreaterThan(0);
  expect(listImages.every((image) => image.isLazy)).toBe(true);
});

const HEADING_PATHS = [
  '/',
  '/blog',
  '/blog?category=frontend',
  '/blog?page=2',
  `/blog/${FEATURED_SLUG}`,
  '/search?q=캐시',
  '/projects',
];

for (const path of HEADING_PATHS) {
  test(`${path}: 제목 단계가 h1에서 시작해 한 단계씩만 내려간다`, async ({ page }) => {
    await openBlog(page, path);
    const levels = await page
      .locator('main')
      .locator('h1, h2, h3, h4, h5, h6')
      .evaluateAll((headings) => headings.map((heading) => Number(heading.tagName[1])));
    expect(levels[0]).toBe(1);
    const skipped = levels.filter((level, index) => level > (levels[index - 1] ?? level) + 1);
    expect(skipped, `제목 단계: ${levels.join(' ')}`).toEqual([]);
  });
}
