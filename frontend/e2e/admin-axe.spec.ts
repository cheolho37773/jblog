import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { adminScreens } from './helpers/admin';
import { freezeColorTransitions, pinTheme, THEMES } from './helpers/theme';

// M3-13b 규약 2: 관리자 화면 5개 × 1440·375 × Light/Dark에서 serious·critical 위반은 0이다.
// 규칙을 끄거나 대상에서 빼지 않는다(위반이 나오면 구현을 고친다).

const BLOCKING_IMPACTS = ['serious', 'critical'];
const SIZES = [
  ['1440', { width: 1440, height: 900 }],
  ['375', { width: 375, height: 800 }],
] as const;

async function blockingViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  return violations
    .filter((violation) => BLOCKING_IMPACTS.includes(violation.impact ?? ''))
    .map((violation) => ({
      rule: violation.id,
      impact: violation.impact,
      targets: violation.nodes.map((node) => node.target.join(' ')),
    }));
}

for (const theme of THEMES) {
  for (const [label, size] of SIZES) {
    for (const screen of adminScreens('rules')) {
      test(`axe: 관리자 ${screen.name} ${label}px ${theme} — serious·critical 위반 0`, async ({
        page,
        context,
        request,
        baseURL,
      }) => {
        await pinTheme(page, theme);
        await freezeColorTransitions(page);
        await page.setViewportSize(size);
        await screen.open({ page, context, request, baseURL: baseURL! });
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        expect(await blockingViolations(page)).toEqual([]);
      });
    }
  }
}
