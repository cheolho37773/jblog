import { expect, test, type Page } from '@playwright/test';
import { FEATURED_SLUG } from './fixtures/server';

/**
 * FIX-115: 저장소에 넣은 글꼴이 실제로 적용된다.
 * 글꼴 이름이 어긋나면 빌드도 단위 시험도 통과한 채 대체 글꼴로 보이므로, 브라우저가 불러온 결과로 확인한다.
 */

const FONT_VARIABLES = [
  '--font-work-sans',
  '--font-source-serif',
  '--font-plus-jakarta',
  '--font-poppins',
  '--font-jetbrains-mono',
];
const LATIN_SAMPLE = 'Aa1';
/** 라틴 조각 밖의 글자(체코어). subsets.css의 조각에서 나온다. */
const LATIN_EXT_SAMPLE = 'ě';
const KOREAN_SAMPLE = '가';

/** 글꼴 변수의 첫 글꼴로 글자를 불러와, 쓰인 글꼴 조각의 수와 상태를 돌려준다. */
function loadFaces(page: Page, variable: string, sample: string) {
  return page.evaluate(
    async ([name, text]) => {
      const value = getComputedStyle(document.documentElement).getPropertyValue(name);
      const family = value.split(',')[0]?.trim() ?? '';
      const faces = await document.fonts.load(`400 16px ${family}`, text);
      return faces.map((face) => face.status);
    },
    [variable, sample] as const,
  );
}

test.describe('저장소에 넣은 글꼴 (FIX-115)', () => {
  for (const variable of FONT_VARIABLES) {
    test(`${variable}: 라틴과 라틴 확장 글자를 불러온다`, async ({ page }) => {
      await page.goto('/');
      expect(await loadFaces(page, variable, LATIN_SAMPLE)).toEqual(['loaded']);
      expect(await loadFaces(page, variable, LATIN_EXT_SAMPLE)).toEqual(['loaded']);
    });
  }

  test('글 상세: Noto Serif KR의 라틴과 한글 조각을 불러온다', async ({ page }) => {
    await page.goto('/blog');
    await page.locator('main a[href^="/blog/"]').first().click();
    await expect(page.locator('.prose-jblog')).toBeVisible();

    expect(await loadFaces(page, '--font-noto-serif-kr', LATIN_SAMPLE)).toEqual(['loaded']);
    expect(await loadFaces(page, '--font-noto-serif-kr', KOREAN_SAMPLE)).toEqual(['loaded']);
  });

  test('글꼴을 미리 받지 않고, 글꼴은 모두 같은 출처에서 온다', async ({ page, baseURL }) => {
    const fontUrls: string[] = [];
    page.on('request', (request) => {
      if (request.resourceType() === 'font') fontUrls.push(request.url());
    });
    await page.goto('/');
    await page.evaluate(() => document.fonts.ready.then(() => undefined));

    await expect(page.locator('link[rel="preload"][as="font"]')).toHaveCount(0);
    expect(fontUrls.length).toBeGreaterThan(0);
    expect(fontUrls.filter((url) => !url.startsWith(baseURL ?? ''))).toEqual([]);
  });
});

test('글 상세도 글꼴을 미리 받지 않는다 (M5-02)', async ({ page }) => {
  await page.goto(`/blog/${FEATURED_SLUG}`);
  await expect(page.locator('.prose-jblog')).toBeVisible();
  await expect(page.locator('link[rel="preload"][as="font"]')).toHaveCount(0);
});

test.describe('Pretendard 나누기 (M5-01)', () => {
  /** 전체 파일(2MB)을 받지 않는지 보는 상한. 조각 하나는 가장 큰 보충 조각도 160KB 아래다. */
  const MAX_FONT_BYTES = 200_000;

  for (const [name, sample] of [
    ['자주 쓰는 한글', '가'],
    ['드문 한글', '힣'],
    ['보충 조각의 기호', '✓'],
    ['보충 조각의 문자', 'Ж'],
  ] as const) {
    test(`${name}(${sample})를 조각 하나로 불러온다`, async ({ page }) => {
      await page.goto('/');
      expect(await loadFaces(page, '--font-pretendard', sample)).toEqual(['loaded']);
    });
  }

  for (const path of ['/', '/blog', '/search', '/admin/login']) {
    test(`${path}: 쓰인 글자 범위의 조각만 받는다`, async ({ page }) => {
      const sizes: Promise<number>[] = [];
      page.on('response', (response) => {
        if (response.request().resourceType() === 'font')
          sizes.push(response.body().then((body) => body.length));
      });
      await page.goto(path);
      await page.evaluate(() => document.fonts.ready.then(() => undefined));

      const statuses = await page.evaluate(() =>
        [...document.fonts]
          .filter((face) => face.family === 'pretendard')
          .map((face) => face.status),
      );
      const loaded = statuses.filter((status) => status === 'loaded').length;
      expect(loaded, '화면에 한글이 있다').toBeGreaterThan(0);
      expect(loaded, '안 쓰인 조각은 받지 않는다').toBeLessThan(statuses.length / 2);
      expect(Math.max(...(await Promise.all(sizes)))).toBeLessThan(MAX_FONT_BYTES);
    });
  }
});
