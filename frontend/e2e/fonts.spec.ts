import { expect, test, type Page } from '@playwright/test';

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

  test('라틴 조각만 미리 받고, 글꼴은 모두 같은 출처에서 온다', async ({ page, baseURL }) => {
    const fontUrls: string[] = [];
    page.on('request', (request) => {
      if (request.resourceType() === 'font') fontUrls.push(request.url());
    });
    await page.goto('/');
    await page.evaluate(() => document.fonts.ready.then(() => undefined));

    // Work Sans 1 · Source Serif 4 2(기울임 포함) · Plus Jakarta Sans 1 · Poppins 4 · JetBrains Mono 1
    await expect(page.locator('link[rel="preload"][as="font"]')).toHaveCount(9);
    expect(fontUrls.length).toBeGreaterThan(0);
    expect(fontUrls.filter((url) => !url.startsWith(baseURL ?? ''))).toEqual([]);
  });
});
