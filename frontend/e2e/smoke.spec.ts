import { expect, test } from '@playwright/test';

// 처음 상태는 시스템 설정을 따르므로, 라이트로 고정해 결과를 결정적으로 만든다.
test.use({ colorScheme: 'light' });

// M4-T3 규약 14: 공개 화면에는 전환 버튼이 없다. 예전 "전환 → 새로고침 후 유지" 시험은 색 구성 에뮬레이션(공개 테마 SYSTEM)으로 바꾸고,
// 전환 버튼 자체의 시험은 관리자 화면(admin-public-theme.spec.ts)과 개발용 페이지(components/dev-theme.spec.ts)로 옮겼다.

test('첫 화면은 색 구성을 따르고(새로고침 뒤에도) 테마 전환 버튼이 없다', async ({ page }) => {
  const response = await page.goto('/');
  expect(response?.status()).toBe(200);

  await expect(page.getByRole('heading', { name: 'jblog' })).toBeVisible();

  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-theme', 'light');
  await expect(page.getByRole('switch')).toHaveCount(0);

  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(html).toHaveAttribute('data-theme', 'dark');

  await page.reload();
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByRole('switch')).toHaveCount(0);
});

test('첫 화면과 색 구성 전환 중 콘솔 오류(하이드레이션 경고 포함)가 없다', async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('pageerror', (error) => consoleErrors.push(error.message));

  await page.goto('/');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  expect(consoleErrors).toEqual([]);
});

test('첫 응답 HTML은 lang="ko"이고 서버 전용 API 주소를 담지 않는다', async ({ request }) => {
  const html = await (await request.get('/')).text();

  expect(html).toContain('lang="ko"');
  expect(html).not.toContain('localhost:4999');
});
