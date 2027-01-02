import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { CSRF_HEADERS, loginAsTestAdmin, resetFullstackData, runBackendJobs } from './helpers';

// M5-04: 대시보드를 진짜 백엔드·PostgreSQL과 함께 확인한다.
// 발행 글의 작업본을 저장하면 글의 수정일이 그대로여도 "이어 쓸 글" 맨 위로 온다(M5-04a의 draftUpdatedAt).

const API_POSTS = '/api/admin/posts';
const FLOW_TIMEOUT_MS = 15_000;
const SCHEDULED_AT = '2031-01-01T00:00:00.000Z';

interface PostDetail {
  post: { id: number; version: number };
}

const card = (page: Page, name: string) =>
  page
    .locator('section')
    .filter({ has: page.getByRole('heading', { level: 2, name, exact: true }) });

async function createDraft(api: APIRequestContext, title: string, slug: string) {
  const response = await api.post(API_POSTS, {
    headers: CSRF_HEADERS,
    data: { title, slug, contentMd: '본문', tags: [] },
  });
  expect(response.status(), `${title} 만들기`).toBe(201);
  return ((await response.json()) as PostDetail).post;
}

async function publish(
  api: APIRequestContext,
  post: { id: number; version: number },
  publishedAt?: string,
) {
  const response = await api.post(`${API_POSTS}/${post.id}/publish`, {
    headers: CSRF_HEADERS,
    data: { expectedVersion: post.version, ...(publishedAt ? { publishedAt } : {}) },
  });
  expect(response.status(), '발행').toBe(200);
  return ((await response.json()) as PostDetail).post;
}

test.beforeEach(async ({ context }) => {
  await resetFullstackData(context.request);
  await loginAsTestAdmin(context.request);
});

test('작업본을 마지막에 저장한 글이 맨 위이고, 예약 글과 반영 상태가 실제 값으로 바뀐다', async ({
  page,
  context,
}) => {
  const api = context.request;
  const published = await publish(api, await createDraft(api, '고치는 발행 글', 'dash-editing'));
  await publish(api, await createDraft(api, '예약한 글', 'dash-scheduled'), SCHEDULED_AT);
  await createDraft(api, '새 초안', 'dash-draft');
  const saved = await api.put(`${API_POSTS}/${published.id}/draft`, {
    headers: CSRF_HEADERS,
    data: {
      expectedPostVersion: published.version,
      title: '고치는 발행 글',
      contentMd: '고친 본문',
      tags: [],
    },
  });
  expect(saved.status(), '작업본 저장').toBe(200);
  await runBackendJobs(api);

  await page.goto('/admin');

  const rows = card(page, '이어 쓸 글').getByRole('listitem');
  await expect(rows.first()).toContainText('고치는 발행 글', { timeout: FLOW_TIMEOUT_MS });
  await expect(rows.first()).toContainText('편집 중');
  await expect(rows.nth(1)).toContainText('새 초안');
  await expect(card(page, '예약 글').getByRole('link', { name: /예약한 글/ })).toBeVisible();
  await expect(card(page, '공개 사이트 반영')).toContainText('모두 반영됨');
  await expect(card(page, '공개 사이트 반영')).toContainText('마지막 반영');
  await expect(page.getByRole('link', { name: '편집 중 1', exact: true })).toBeVisible();

  await rows.first().getByRole('link').click();
  await page.waitForURL((url) => url.pathname === `/admin/posts/${published.id}`);
});
