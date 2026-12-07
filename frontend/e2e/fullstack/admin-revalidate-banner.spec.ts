import { expect, test } from '@playwright/test';
import { loginAsTestAdmin, resetFullstackData } from './helpers';

// M3-12b3 ① 선작성: 진짜 백엔드(NODE_ENV=test)·PostgreSQL에서 FAILED 이벤트가 0건일 때 (지시서 "HTTP(풀스택 E2E)").
// 실제 백엔드에서 FAILED 이벤트를 만드는 시험 경로가 없어(이 작업에서 백엔드에 더하지 않는다) 실패·재시도 흐름은
// 픽스처 E2E(e2e/admin-revalidate-banner.spec.ts)와 단위 테스트가 고정한다. 실패 이벤트를 만드는 풀스택 시나리오는 M3-13 후보.
// fullstack 프로젝트는 worker 1개·직렬이고, 테스트마다 reset으로 데이터를 시드만 남긴다.

const EVENTS_PATH = '/api/admin/revalidate/events';
const POSTS_PATH = '/admin/posts';
const FLOW_TIMEOUT_MS = 15_000;

test.beforeEach(async ({ context }) => {
  await resetFullstackData(context.request);
  await loginAsTestAdmin(context.request);
});

test('FAILED 이벤트가 0건이면 관리자 화면에 배너가 없고 실패 건수 조회(GET)는 200이다', async ({
  page,
}) => {
  const countResponse = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === EVENTS_PATH && response.request().method() === 'GET',
    { timeout: FLOW_TIMEOUT_MS },
  );

  await page.goto(POSTS_PATH);

  const response = await countResponse;
  expect(response.status()).toBe(200);
  const query = new URL(response.url()).searchParams;
  expect(query.get('status')).toBe('FAILED');
  expect(((await response.json()) as { totalItems: number }).totalItems).toBe(0);
  await expect(page.getByRole('main')).toBeVisible({ timeout: FLOW_TIMEOUT_MS });
  await expect(page.getByRole('status').filter({ hasText: '캐시 갱신 실패' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '재시도', exact: true })).toHaveCount(0);
});
