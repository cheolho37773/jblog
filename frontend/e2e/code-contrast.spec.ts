import { expect, test, type Page } from '@playwright/test';
import { CODE_CONTRAST_SLUG } from './fixtures/server';
import { blockingViolations, openBlog } from './helpers/blog';
import { postBody } from './helpers/post';
import { THEMES, type Theme } from './helpers/theme';

// FIX-359: 회색 배경(--color-bg-subtle) 위에서는 인라인 코드의 기본 배경(primary-soft)이 명암비 4.37이라 기준 4.5에 못 미친다.
// 그래서 표 머리글·인용문·콜아웃 안의 코드만 배경이 --color-surface다 (UI §7.3).

const SIZE = { width: 1440, height: 900 };
const SURFACE: Record<Theme, string> = { light: 'rgb(255, 255, 255)', dark: 'rgb(24, 26, 42)' };
const PRIMARY_SOFT = 'rgba(75, 107, 251, 0.05)';

const ON_SUBTLE = ['head', 'quote', 'callout'];
const ON_PAGE = ['paragraph', 'cell'];

const codeOf = (page: Page, text: string) =>
  postBody(page).locator('code').getByText(text, { exact: true });

for (const theme of THEMES) {
  test.describe(`인라인 코드 대비 ${theme}`, () => {
    test.beforeEach(async ({ page }) => {
      await openBlog(page, `/blog/${CODE_CONTRAST_SLUG}`, { size: SIZE, theme });
    });

    test('axe serious·critical 위반이 없다', async ({ page }) => {
      await expect(codeOf(page, 'head')).toBeVisible();

      expect(await blockingViolations(page)).toEqual([]);
    });

    for (const text of ON_SUBTLE) {
      test(`회색 배경 위의 코드(${text})는 배경이 surface다`, async ({ page }) => {
        await expect(codeOf(page, text)).toHaveCSS('background-color', SURFACE[theme]);
      });
    }

    for (const text of ON_PAGE) {
      test(`그 밖의 코드(${text})는 배경이 그대로다`, async ({ page }) => {
        await expect(codeOf(page, text)).toHaveCSS('background-color', PRIMARY_SOFT);
      });
    }
  });
}
