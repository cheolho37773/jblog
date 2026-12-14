import { expect, test, type Page } from '@playwright/test';
import {
  collectFindings,
  collectFocusRingColors,
  fontTokenDeclarations,
  paletteOf,
  withoutShikiTokenColors,
} from './helpers/rules';
import { REVIEW_PAGES } from './helpers/review-pages';
import {
  freezeColorTransitions,
  pinTheme,
  THEMES,
  waitForFonts,
  waitForTransitions,
  type Theme,
} from './helpers/theme';

// M2-11 규약 5 (UI §11 4번 B 기준): 실제 블로그 화면(운영 빌드 + 픽스처 서버)의 렌더 결과가
// 색·폰트가 모두 §3 토큰·투명·폰트 토큰뿐인지 계산값으로 확인한다. 검사 함수는 components/rule-compliance.spec.ts와 같다(helpers/rules.ts).
// 코드 블록(pre) 안 글자색(shiki)만 예외다(M2-05 규약 4). 배경·테두리·폰트는 코드 블록 안에서도 검사한다.
// 간격 규칙(섹션 간격·컨테이너 폭·gap)은 spec-values.spec.ts·각 화면 E2E가 맡는다.

const SIZES = [
  ['1440', { width: 1440, height: 900 }],
  ['375', { width: 375, height: 800 }],
] as const;

async function open(
  page: Page,
  route: string,
  view: { theme: Theme; size: { width: number; height: number } },
) {
  await pinTheme(page, view.theme);
  await freezeColorTransitions(page);
  await page.setViewportSize(view.size);
  const response = await page.goto(route);
  expect(response, `${route} 응답`).not.toBeNull();
  await expect(page.locator('html')).toHaveAttribute('data-theme', view.theme);
  await waitForFonts(page);
  await waitForTransitions(page);
}

for (const theme of THEMES) {
  const palette = paletteOf(theme);

  test.describe(`B 규칙 준수(실제 페이지): ${theme}`, () => {
    test('대조: 실제 페이지에 토큰 밖 색·폰트를 넣으면 검사가 위반으로 잡는다', async ({
      page,
    }) => {
      await open(page, '/blog', { theme, size: SIZES[0][1] });
      await page.evaluate(() => {
        const intruder = document.createElement('p');
        intruder.textContent = 'intruder';
        intruder.style.color = '#123456';
        intruder.style.fontFamily = 'Courier New';
        document.body.appendChild(intruder);
      });
      const properties = (await collectFindings(page, [...palette], fontTokenDeclarations())).map(
        (finding) => finding.property,
      );
      expect(properties).toContain('color');
      expect(properties).toContain('font-family');
    });

    for (const reviewPage of REVIEW_PAGES) {
      for (const [label, size] of SIZES) {
        test(`${reviewPage.name} ${label}px: 색·폰트는 토큰·투명·폰트 토큰뿐이다`, async ({
          page,
        }) => {
          await open(page, reviewPage.path, { theme, size });
          const findings = withoutShikiTokenColors(
            await collectFindings(page, [...palette], fontTokenDeclarations()),
          );
          expect(findings).toEqual([]);
        });
      }
    }

    for (const reviewPage of REVIEW_PAGES.filter((p) => ['/blog', 'Home'].includes(p.name))) {
      test(`${reviewPage.name} 1440px: 키보드 포커스 링(outline-color)은 토큰 색이다`, async ({
        page,
      }) => {
        await open(page, reviewPage.path, { theme, size: SIZES[0][1] });
        expect(await collectFocusRingColors(page, palette)).toEqual([]);
      });
    }
  });
}
