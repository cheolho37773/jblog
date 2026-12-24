import { expect, test, type Page } from '@playwright/test';
import { ADMIN_THEME_STORAGE_KEY } from '../helpers/theme';

// M4-T3 ① 선작성: 개발용 페이지(/dev/**)는 관리자와 같은 테마 provider를 쓴다 (지시서 동작 규약 1-③·4).
// 공개 Navbar에서 빠진 ThemeToggle의 동작·치수 검사(smoke·spec-values·layout·design-tokens의 옛 시험)를 이 페이지로 옮겼다(규약 14).
// - 저장 키는 jblog-admin-theme(예전 키 theme은 쓰지도 읽지도 않는다), 저장값 → prefers-color-scheme → Light.
// - ThemeToggle 치수(UI §5.1): 트랙 48×28(radius 100), 노브 24×24·margin 2·아이콘 14, 다크에서 노브 20px 오른쪽.

test.use({ colorScheme: 'light' });

const PAGE_PATH = '/dev/components';
const TOGGLE_NAME = '다크 모드';
const LEGACY_STORAGE_KEY = 'theme';
const TOLERANCE = 0.5;
const KNOB_TRAVEL_PX = 20;

const toggle = (page: Page) =>
  page.getByTestId('dev-themetoggle').getByRole('switch', { name: TOGGLE_NAME });
const knob = (page: Page) => toggle(page).locator('span').first();
const box = async (target: ReturnType<typeof knob>) => (await target.boundingBox())!;

test('전환 버튼이 테마를 바꾸고 jblog-admin-theme에 저장하며, 새로고침 뒤에도 유지된다', async ({
  page,
}) => {
  await page.goto(PAGE_PATH);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(toggle(page)).toHaveAttribute('aria-checked', 'false');

  await toggle(page).click();

  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(toggle(page)).toHaveAttribute('aria-checked', 'true');
  const stored = await page.evaluate(() => ({ ...window.localStorage }));
  expect(stored[ADMIN_THEME_STORAGE_KEY]).toBe('dark');
  expect(stored[LEGACY_STORAGE_KEY]).toBeUndefined();

  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(toggle(page)).toHaveAttribute('aria-checked', 'true');

  await toggle(page).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  expect((await page.evaluate(() => ({ ...window.localStorage })))[ADMIN_THEME_STORAGE_KEY]).toBe(
    'light',
  );
});

test('저장값이 없으면 기기 설정(색 구성)을 따른다', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });

  await page.goto(PAGE_PATH);

  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('예전 키 theme=dark는 옮기지 않는다(기기 설정이 라이트이면 라이트로 시작)', async ({
  page,
}) => {
  await page.addInitScript(
    ([key]) => window.localStorage.setItem(key!, 'dark'),
    [LEGACY_STORAGE_KEY],
  );

  await page.goto(PAGE_PATH);

  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});

test('첫 화면과 전환 중 콘솔 오류(하이드레이션 경고 포함)가 없다', async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('pageerror', (error) => consoleErrors.push(error.message));

  await page.goto(PAGE_PATH);
  await toggle(page).click();
  await page.reload();
  await expect(toggle(page)).toHaveAttribute('aria-checked', 'true');

  expect(consoleErrors).toEqual([]);
});

test('ThemeToggle 치수: 트랙 48×28(radius 100), 노브 24×24 · margin 2 · 아이콘 14, 그림자 있음', async ({
  page,
}) => {
  await page.goto(PAGE_PATH);
  const track = await box(toggle(page));
  const knobBox = await box(knob(page));
  const icon = await box(toggle(page).locator('svg'));

  expect.soft(Math.abs(track.width - 48)).toBeLessThanOrEqual(TOLERANCE);
  expect.soft(Math.abs(track.height - 28)).toBeLessThanOrEqual(TOLERANCE);
  expect.soft(Math.abs(knobBox.width - 24)).toBeLessThanOrEqual(TOLERANCE);
  expect.soft(Math.abs(knobBox.height - 24)).toBeLessThanOrEqual(TOLERANCE);
  expect.soft(Math.abs(knobBox.x - track.x - 2)).toBeLessThanOrEqual(TOLERANCE);
  expect.soft(Math.abs(knobBox.y - track.y - 2)).toBeLessThanOrEqual(TOLERANCE);
  expect.soft(Math.abs(icon.width - 14)).toBeLessThanOrEqual(TOLERANCE);
  const radius = await toggle(page).evaluate((element) =>
    parseFloat(getComputedStyle(element).borderTopLeftRadius),
  );
  expect(radius).toBeGreaterThanOrEqual(14);
  expect(await knob(page).evaluate((element) => getComputedStyle(element).boxShadow)).not.toBe(
    'none',
  );
});

test('다크에서 노브가 오른쪽으로 20px 이동한다', async ({ page }) => {
  await page.goto(PAGE_PATH);
  const before = await box(knob(page));

  await toggle(page).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.waitForTimeout(300); // 이동 애니메이션 200ms

  const after = await box(knob(page));
  expect(Math.abs(after.x - before.x - KNOB_TRAVEL_PX)).toBeLessThanOrEqual(TOLERANCE);
});

test('테마를 다크로 바꾸면 body 배경이 다크 토큰으로 바뀐다', async ({ page }) => {
  await page.goto(PAGE_PATH);

  await toggle(page).click();

  await expect
    .poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor))
    .toBe('rgb(24, 26, 42)');
});
