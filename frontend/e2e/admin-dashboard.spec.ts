import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { signIn } from './helpers/admin';
import { adminLocation, adminNav } from './helpers/admin-nav';
import { EMPTY_DASHBOARD, FIXED_DASHBOARD, mockDashboardApi } from './helpers/dashboard-mock';

// M5-04: 관리자 첫 화면 /admin(대시보드)을 브라우저에서 확인한다. 값의 조합은 단위 시험(page.spec.tsx)이 맡는다.

const TOUCH_SIZE = 44;
// 관리자 axe 기준(admin-axe.spec.ts와 같다)
const BLOCKING_IMPACTS = ['serious', 'critical'];
const WIDTHS = [320, 375, 768, 1024, 1440] as const;

const card = (page: Page, name: string) =>
  page
    .locator('section')
    .filter({ has: page.getByRole('heading', { level: 2, name, exact: true }) });

test.beforeEach(async ({ context, baseURL }) => {
  await signIn(context, baseURL!);
});

async function openDashboard(page: Page, answers = FIXED_DASHBOARD) {
  const mock = await mockDashboardApi(page, answers);
  await page.goto('/admin');
  await expect(page.getByRole('heading', { level: 1, name: '대시보드' })).toBeVisible();
  await expect(card(page, '이어 쓸 글').getByRole('status')).toHaveCount(0);
  return mock;
}

test('메뉴 맨 위의 "대시보드"가 현재 위치이고, 다른 화면에서 눌러 돌아올 수 있다', async ({
  page,
}) => {
  await openDashboard(page);
  const first = adminNav(page).getByRole('link').first();
  await expect(first).toHaveText('대시보드');
  await expect(first).toHaveAttribute('aria-current', 'page');
  await expect(adminNav(page).locator('[aria-current="page"]')).toHaveCount(1);
  await expect(adminLocation(page)).toHaveText('대시보드');

  await adminNav(page).getByRole('link', { name: '글', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: '글', exact: true })).toBeVisible();
  await expect(first).not.toHaveAttribute('aria-current', 'page');
  await first.click();
  await expect(page.getByRole('heading', { level: 1, name: '대시보드' })).toBeVisible();
});

test('이어 쓸 글은 마지막 저장 순서, 예약 글은 공개가 빠른 순서다', async ({ page }) => {
  await openDashboard(page);

  const hrefs = (name: string) =>
    card(page, name)
      .getByRole('listitem')
      .getByRole('link')
      .evaluateAll((links) => links.map((link) => link.getAttribute('href')));
  expect(await hrefs('이어 쓸 글')).toEqual([1, 5, 2, 3, 4].map((id) => `/admin/posts/${id}`));
  expect(await hrefs('예약 글')).toEqual([6, 7].map((id) => `/admin/posts/${id}`));
  await expect(card(page, '예약 글')).toContainText('3일 뒤');
  await expect(card(page, '공개 사이트 반영')).toContainText('모두 반영됨');
});

test('글 수를 누르면 글 목록의 그 탭이 열린다', async ({ page }) => {
  await openDashboard(page);

  await page
    .getByRole('list', { name: '글 수' })
    .getByRole('link', { name: '예약 2', exact: true })
    .click();

  await page.waitForURL((url) => url.pathname === '/admin/posts');
  expect(new URL(page.url()).searchParams.get('status')).toBe('scheduled');
});

test('실패가 있으면 위쪽 배너의 [재시도]와 카드가 같은 건수를 보인다', async ({ page }) => {
  await openDashboard(page, { ...FIXED_DASHBOARD, failed: 2 });

  await expect(card(page, '공개 사이트 반영')).toContainText('2건 반영 실패');
  await expect(page.getByText('캐시 갱신 실패 2건')).toBeVisible();
  await expect(page.getByRole('button', { name: '재시도', exact: true })).toHaveCount(1);
});

test('한 조회가 실패해도 다른 영역은 그대로 쓸 수 있다', async ({ page }) => {
  await openDashboard(page, { ...FIXED_DASHBOARD, failing: ['editing'] });

  await expect(card(page, '이어 쓸 글').getByRole('alert')).toBeVisible();
  await expect(card(page, '예약 글').getByRole('listitem')).toHaveCount(2);
  await expect(page.getByText('일부 글 수를 불러오지 못했습니다.')).toBeVisible();
  await expect(page.getByRole('link', { name: '전체 24', exact: true })).toBeVisible();
});

for (const width of WIDTHS) {
  test(`${width}px: 가로로 넘치지 않고 링크의 높이가 44 이상이다`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openDashboard(page);

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    for (const link of await page.getByRole('main').getByRole('link').all()) {
      const box = (await link.boundingBox())!;
      expect(box.height, await link.innerText()).toBeGreaterThanOrEqual(TOUCH_SIZE);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
    }
  });
}

test('1024 이상은 두 열, 미만은 이어 쓸 글 아래에 나머지 카드가 온다', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openDashboard(page);
  const boxes = async () => ({
    work: (await card(page, '이어 쓸 글').boundingBox())!,
    scheduled: (await card(page, '예약 글').boundingBox())!,
  });

  const wide = await boxes();
  expect(wide.scheduled.x).toBeGreaterThan(wide.work.x + wide.work.width);
  expect(Math.abs(wide.scheduled.y - wide.work.y)).toBeLessThanOrEqual(1);

  await page.setViewportSize({ width: 768, height: 900 });
  const narrow = await boxes();
  expect(narrow.scheduled.y).toBeGreaterThan(narrow.work.y + narrow.work.height);
});

for (const [name, answers] of [
  ['비어 있을 때', EMPTY_DASHBOARD],
  ['실패가 있을 때', { ...FIXED_DASHBOARD, failed: 1, failing: ['draft'] as 'draft'[] }],
] as const) {
  test(`${name}도 axe serious·critical 위반이 없다`, async ({ page }) => {
    await openDashboard(page, answers);

    const { violations } = await new AxeBuilder({ page }).analyze();
    const blocking = violations.filter(({ impact }) => BLOCKING_IMPACTS.includes(impact ?? ''));
    expect(blocking.map((violation) => violation.id)).toEqual([]);
  });
}
