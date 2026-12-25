import { expect, test, type Page } from '@playwright/test';
import { pinTheme, waitForTransitions, type Theme } from './helpers/theme';

// FEAT-233: 로고 마크(C 코드 커서)와 브라우저 탭 아이콘. prod 프로젝트(픽스처 서버).
// 공개 화면 테마는 SYSTEM이라 색 구성 에뮬레이션(pinTheme)으로 라이트·다크를 고른다.
// 구조 기반 셀렉터: 바탕 사각형 = 첫 rect, 커서 = 마지막 rect (지시서 마크 모양 순서).

const ICON_PAGES = ['/', '/admin/login'];
const CONTENT_TYPE_BY_REL = {
  icon: /image\/(svg\+xml|x-icon|vnd\.microsoft\.icon|png)/,
  'apple-touch-icon': /image\/png/,
};

const MARK_COLORS: Record<Theme, { base: string; cursor: string }> = {
  light: { base: 'rgb(24, 26, 42)', cursor: 'rgb(67, 97, 238)' },
  dark: { base: 'rgb(36, 37, 53)', cursor: 'rgb(123, 147, 255)' },
};

const fillOf = (page: Page, selector: string) =>
  page
    .locator(`header [data-testid="logo-mark"] ${selector}`)
    .first()
    .evaluate((el) => getComputedStyle(el).fill);

for (const path of ICON_PAGES) {
  test(`${path} <head>에 탭 아이콘 링크가 있고 모두 200으로 받아진다`, async ({
    page,
    request,
  }) => {
    await page.goto(path);

    const icons = await page
      .locator('head link[rel~="icon"]')
      .evaluateAll((els) => els.map((el) => (el as HTMLLinkElement).href));
    expect(icons.length).toBeGreaterThan(0);
    for (const href of icons) {
      const response = await request.get(href);
      expect(response.status(), href).toBe(200);
      expect(response.headers()['content-type'], href).toMatch(CONTENT_TYPE_BY_REL.icon);
    }

    const apple = await page
      .locator('head link[rel~="apple-touch-icon"]')
      .evaluateAll((els) => els.map((el) => (el as HTMLLinkElement).href));
    expect(apple.length).toBeGreaterThan(0);
    for (const href of apple) {
      const response = await request.get(href);
      expect(response.status(), href).toBe(200);
      expect(response.headers()['content-type'], href).toMatch(
        CONTENT_TYPE_BY_REL['apple-touch-icon'],
      );
    }
  });
}

for (const theme of ['light', 'dark'] as const) {
  test(`공개 Navbar 로고 마크 색(${theme}): 바탕·커서의 계산된 fill이 기획 표와 같다`, async ({
    page,
  }) => {
    await pinTheme(page, theme);
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await waitForTransitions(page);

    await expect(page.locator('header [data-testid="logo-mark"]').first()).toBeVisible();
    expect(await fillOf(page, 'rect:first-of-type')).toBe(MARK_COLORS[theme].base);
    expect(await fillOf(page, 'rect:last-of-type')).toBe(MARK_COLORS[theme].cursor);
  });
}
