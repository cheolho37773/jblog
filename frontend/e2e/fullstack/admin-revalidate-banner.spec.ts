import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import {
  createFailedRevalidateEvents,
  loginAsTestAdmin,
  resetFullstackData,
  runBackendJobs,
} from './helpers';

// M3-12b3 ① 선작성: 진짜 백엔드(NODE_ENV=test)·PostgreSQL에서 FAILED 이벤트가 0건일 때 (지시서 "HTTP(풀스택 E2E)").
// M3-13a ① 선작성 추가: 시험 경로(POST /api/test-support/revalidate/failed)로 실제 백엔드에 FAILED 이벤트를 만들어
// 배너 표시 → [재시도] → 이벤트가 PENDING(처리 뒤 DONE)이 되고 배너가 사라지는 실제 흐름을 확인한다(지시서 규약 6).
// 부분 실패·진행 중 표시·접근성 같은 세부는 픽스처 E2E(e2e/admin-revalidate-banner.spec.ts)가 고정한다.
// fullstack 프로젝트는 worker 1개·직렬이고, 테스트마다 reset으로 데이터를 시드만 남긴다.

const EVENTS_PATH = '/api/admin/revalidate/events';
const POSTS_PATH = '/admin/posts';
const FLOW_TIMEOUT_MS = 15_000;
const SUCCESS_MESSAGE = '재시도를 요청했습니다.';
const FAILED_COUNT = 2;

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

const bannerOf = (page: Page, count: number) =>
  page
    .getByRole('main')
    .getByRole('status')
    .filter({ hasText: `캐시 갱신 실패 ${count}건` });

async function eventCountOf(api: APIRequestContext, status: string): Promise<number> {
  const response = await api.get(`${EVENTS_PATH}?status=${status}`);
  expect(response.status(), `${status} 이벤트 조회 응답`).toBe(200);
  return ((await response.json()) as { totalItems: number }).totalItems;
}

test('실패 이벤트 2건이면 "캐시 갱신 실패 2건" 배너가 뜨고 [재시도] 뒤 이벤트가 PENDING이 되어 처리되고 배너가 사라진다', async ({
  page,
  context,
}) => {
  const ids = await createFailedRevalidateEvents(context.request, FAILED_COUNT);
  expect(ids).toHaveLength(FAILED_COUNT);
  expect(await eventCountOf(context.request, 'FAILED')).toBe(FAILED_COUNT);

  await page.goto(POSTS_PATH);

  const banner = bannerOf(page, FAILED_COUNT);
  await expect(banner).toBeVisible({ timeout: FLOW_TIMEOUT_MS });
  await expect(banner).toContainText('공개 사이트에 바뀐 내용이 늦게 반영될 수 있습니다.');

  const retried = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname.endsWith('/retry') && response.request().method() === 'POST',
  );
  await banner.getByRole('button', { name: '재시도', exact: true }).click();
  await retried;

  await expect(page.getByText(SUCCESS_MESSAGE)).toBeVisible({ timeout: FLOW_TIMEOUT_MS });
  await expect(page.getByRole('status').filter({ hasText: '캐시 갱신 실패' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '재시도', exact: true })).toHaveCount(0);

  // 서버 쪽 상태: FAILED는 0건, 처리 뒤에는 둘 다 DONE이다(재시도한 이벤트가 실제로 다시 처리된다).
  expect(await eventCountOf(context.request, 'FAILED')).toBe(0);
  await runBackendJobs(context.request);
  expect(await eventCountOf(context.request, 'PENDING')).toBe(0);
  expect(await eventCountOf(context.request, 'DONE')).toBe(FAILED_COUNT);
});
