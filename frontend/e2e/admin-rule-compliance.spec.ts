import { expect, test } from '@playwright/test';
import { adminScreens, type AdminScreen, type AdminScreenContext } from './helpers/admin';
import {
  collectFindings,
  collectFocusRingColors,
  fontTokenDeclarations,
  paletteOf,
  withoutShikiTokenColors,
} from './helpers/rules';
import { freezeColorTransitions, pinTheme, THEMES, type Theme } from './helpers/theme';

// M3-13b 규약 1 (UI §11 4번 B 기준): 관리자 화면 5개(로그인·글 목록·에디터·미디어·보안 설정)의 렌더 결과가
// 색·폰트가 모두 §3 토큰·투명·폰트 토큰뿐인지 계산값으로 확인한다. 검사 함수는 rule-compliance-pages.spec.ts와 같다(helpers/rules.ts).
// 에디터 미리보기의 코드 블록(pre) 안 글자색(shiki)만 예외다(M2-05 규약 4). 간격 규칙은 각 화면 E2E가 맡는다.

const SIZES = [
  ['1440', { width: 1440, height: 900 }],
  ['375', { width: 375, height: 800 }],
] as const;

const SCREENS = adminScreens('rules');
const loginScreen = SCREENS.find((screen) => screen.key === 'login') as AdminScreen;
const FOCUS_RING_SCREENS = SCREENS.filter((screen) => ['login', 'posts'].includes(screen.key));

test.beforeEach(async ({ page }) => {
  // 색 전환(200ms) 중간값이 토큰 밖 색으로 읽히지 않게 페이지를 열기 전에 전환을 끈다(협업 §4.3-a).
  await freezeColorTransitions(page);
});

async function openScreen(
  screenContext: AdminScreenContext,
  screen: AdminScreen,
  view: { theme: Theme; size: { width: number; height: number } },
) {
  const { page } = screenContext;
  const { theme, size } = view;
  await pinTheme(page, theme);
  await page.setViewportSize(size);
  await screen.open(screenContext);
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
}

for (const theme of THEMES) {
  const palette = paletteOf(theme);

  test.describe(`B 규칙 준수(관리자 화면): ${theme}`, () => {
    test('대조: 관리자 화면에 토큰 밖 색·폰트를 넣으면 검사가 위반으로 잡는다', async ({
      page,
      context,
      request,
      baseURL,
    }) => {
      await openScreen({ page, context, request, baseURL: baseURL! }, loginScreen, {
        theme,
        size: SIZES[0][1],
      });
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

    for (const screen of SCREENS) {
      for (const [label, size] of SIZES) {
        test(`${screen.name} ${label}px: 색·폰트는 토큰·투명·폰트 토큰뿐이다`, async ({
          page,
          context,
          request,
          baseURL,
        }) => {
          await openScreen({ page, context, request, baseURL: baseURL! }, screen, { theme, size });
          const findings = withoutShikiTokenColors(
            await collectFindings(page, [...palette], fontTokenDeclarations()),
          );
          expect(findings).toEqual([]);
        });
      }
    }

    for (const screen of FOCUS_RING_SCREENS) {
      test(`${screen.name} 1440px: 키보드 포커스 링(outline-color)은 토큰 색이다`, async ({
        page,
        context,
        request,
        baseURL,
      }) => {
        await openScreen({ page, context, request, baseURL: baseURL! }, screen, {
          theme,
          size: SIZES[0][1],
        });
        expect(await collectFocusRingColors(page, palette)).toEqual([]);
      });
    }
  });
}
