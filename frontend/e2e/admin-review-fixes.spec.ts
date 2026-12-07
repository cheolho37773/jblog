import { expect, test } from '@playwright/test';
import { adminScreens } from './helpers/admin';
import { freezeColorTransitions, pinTheme } from './helpers/theme';

// M3-13b 독립 검증: axe 위반 수정(관리자)이 의도를 지키는지 본다.
// 1) 보안 설정의 로그인 기록 표 영역은 이름 있는 region이고 키보드 포커스가 간다.
// 2) 읽기 전용 표시(opacity)는 input·textarea에만 걸리고 select에는 걸리지 않는다.

const SCREENS = adminScreens('rules');
const securityScreen = SCREENS.find((screen) => screen.key === 'security')!;
const editorScreen = SCREENS.find((screen) => screen.key === 'editor')!;
const READ_ONLY_OPACITY = '0.7';
const FULL_OPACITY = '1';

test('보안 설정 375px: 로그인 기록 표 영역은 이름이 "로그인 기록"인 region이고 키보드 포커스가 간다', async ({
  page,
  context,
  request,
  baseURL,
}) => {
  await freezeColorTransitions(page);
  await page.setViewportSize({ width: 375, height: 800 });
  await securityScreen.open({ page, context, request, baseURL: baseURL! });

  // 같은 이름의 구역(section)이 따로 있어, 포커스를 받는(tabindex) 스크롤 영역으로 좁힌다.
  const region = page
    .getByRole('region', { name: '로그인 기록' })
    .and(page.locator('[tabindex="0"]'));
  await expect(region).toHaveCount(1);
  await expect(region.getByRole('table')).toBeVisible();
  await region.focus();
  await expect(region).toBeFocused();
  // 키보드 탭 순서에도 들어온다: 영역 직전 요소에서 Tab을 누르면 영역으로 온다.
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(region).toBeFocused();
});

test('에디터: 읽기 전용이면 input은 opacity 70%로 흐려지고 카테고리 select는 흐려지지 않는다', async ({
  page,
  context,
  request,
  baseURL,
}) => {
  await pinTheme(page, 'light');
  await freezeColorTransitions(page);
  await editorScreen.open({ page, context, request, baseURL: baseURL! });

  const opacities = await page.evaluate(() => {
    const select = document.querySelector<HTMLSelectElement>('select');
    const input = [...document.querySelectorAll<HTMLInputElement>('input')].find(
      (candidate) => candidate.labels?.[0]?.textContent === 'SEO 제목',
    );
    if (!select || !input) throw new Error('select·SEO 제목 input을 찾지 못했다');
    const before = getComputedStyle(select).opacity;
    select.setAttribute('readonly', '');
    input.setAttribute('readonly', '');
    return {
      selectBefore: before,
      select: getComputedStyle(select).opacity,
      input: getComputedStyle(input).opacity,
    };
  });

  expect(opacities).toEqual({
    selectBefore: FULL_OPACITY,
    select: FULL_OPACITY,
    input: READ_ONLY_OPACITY,
  });
});
