import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { REVIEW_PAGES } from './helpers/review-pages';
import {
  freezeColorTransitions,
  pinTheme,
  THEMES,
  waitForFonts,
  waitForTransitions,
  type Theme,
} from './helpers/theme';

// M2-11 규약 8: 블로그 화면 접근성(axe). 규약 5의 페이지 전부 × 1440·375 × Light/Dark에서 serious·critical 위반은 0이다.
// 규칙을 끄거나 대상에서 빼지 않는다(위반이 나오면 구현을 고친다).
// 기존 axe.spec.ts(`/`·`/search?q=test` 1440·375 Light/Dark)와 겹치는 조합은 같은 검사를 한 번 더 하지만, 페이지 데이터(픽스처 검색어)가 달라 중복으로 보지 않는다.
// 겹침 정리는 M2-11 지시서 인계 노트 "axe 범위" 표에 있다. 이미 덮이는 조합은 아래에서 건너뛴다.

const BLOCKING_IMPACTS = ['serious', 'critical'];
const SIZES = [
  ['1440', { width: 1440, height: 900 }],
  ['375', { width: 375, height: 800 }],
] as const;

// axe.spec.ts가 이미 같은 경로·폭·테마로 검사하는 조합
const COVERED_BY_AXE_SPEC = new Set(['/']);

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

async function open(
  page: Page,
  path: string,
  view: { theme: Theme; size: { width: number; height: number } },
) {
  await pinTheme(page, view.theme);
  await freezeColorTransitions(page);
  await page.setViewportSize(view.size);
  const response = await page.goto(path);
  expect(response, `${path} 응답`).not.toBeNull();
  await expect(page.locator('html')).toHaveAttribute('data-theme', view.theme);
  await waitForFonts(page);
  await waitForTransitions(page);
}

const CASES = THEMES.flatMap((theme) =>
  SIZES.flatMap(([label, size]) =>
    REVIEW_PAGES.filter((reviewPage) => !COVERED_BY_AXE_SPEC.has(reviewPage.path)).map(
      (reviewPage) => ({ theme, label, size, reviewPage }),
    ),
  ),
);

for (const { theme, label, size, reviewPage } of CASES) {
  test(`axe: ${reviewPage.name} ${label}px ${theme} — serious·critical 위반 0`, async ({
    page,
  }) => {
    await open(page, reviewPage.path, { theme, size });
    expect(await blockingViolations(page)).toEqual([]);
  });
}
