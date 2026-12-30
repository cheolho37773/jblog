import { expect, test, type APIRequestContext, type Page, type Response } from '@playwright/test';
import {
  CSRF_HEADERS,
  loginAsTestAdmin,
  resetFullstackData,
  runBackendJobs,
  SEED,
} from './helpers';
import { chooseEditorAction } from '../helpers/post-editor';

// M3-12b2 ① 선작성: 즉시 반영 필드(Featured·주소·예약 시각)와 비공개 전환을 진짜 백엔드(NODE_ENV=test)·PostgreSQL과 함께 확인한다
// (지시서 "HTTP (풀스택 E2E)"). 공개 페이지 확인은 M3-09·M3-11과 같은 방식이다: runBackendJobs(jobs/run)로 이벤트(outbox → 웹훅 → 태그 만료)를
// 처리한 뒤, 상한 안에서 폴링한다.
//   ① 발행 글 편집 → Featured 켬 → /blog 맨 위 카드가 그 글 → [주소 변경] → 새 주소 200·이전 주소 영구 이동
//      → 다른 글의 쓰인 주소로 변경 시도(SLUG_RESERVED 제안) → 본문 수정(작업본) → [비공개로 전환] [합치고 비공개]
//      → 초안 모드·본문에 수정 반영·공개 상세 404
//   ② 예약 글 [예약 변경] → 관리자 상세의 예약 시각 갱신
//   ③ 다른 곳이 먼저 공개본을 바꾸면 Featured 변경은 VERSION_CONFLICT 안내(실제 서버의 409 + latest)
// fullstack 프로젝트는 worker 1개·직렬이고 테스트마다 reset으로 데이터를 시드만 남긴다.

const POSTS_PATH = '/admin/posts';
const API_POSTS = '/api/admin/posts';
const OK = 200;
const CREATED = 201;
const NOT_FOUND = 404;
const FLOW_TIMEOUT_MS = 15_000;
const REFLECT_TIMEOUT_MS = 15_000;
const POLL_INTERVALS_MS = [250, 500, 1_000];
const PERMANENT_REDIRECTS = [301, 308];
const LONG_TEST_TIMEOUT_MS = 120_000;
const NEW_SLUG = 'fs-instant-renamed';
const MARKER = 'FS-INSTANT-UNPUBLISH-MARKER';
const VERSION_CONFLICT_ALERT =
  '다른 곳에서 공개본이 바뀌어 최신 값으로 바꿨습니다. 다시 시도해 주세요.';

const sourceEditor = (page: Page) => page.locator('.cm-content');
const featuredBox = (page: Page) => page.getByRole('switch', { name: 'Featured', exact: true });
const panel = (page: Page) => page.getByRole('complementary', { name: '발행 설정' });
const dialogNamed = (page: Page, name: string) => page.getByRole('dialog', { name });

interface PostDetail {
  post: {
    id: number;
    slug: string;
    title: string;
    state: string;
    version: number;
    isFeatured: boolean;
    publishedAt: string | null;
    contentMd: string;
  };
  draft: { draftId: string; version: number; contentMd: string } | null;
}

const isApi = (response: Response, expected: { method: string; path: string; status: number }) =>
  response.request().method() === expected.method &&
  new URL(response.url()).pathname === expected.path &&
  response.status() === expected.status;

async function openEditor(page: Page, id: number) {
  await page.goto(`${POSTS_PATH}/${id}`);
  await expect(sourceEditor(page)).toBeVisible({ timeout: FLOW_TIMEOUT_MS });
}

async function appendToSource(page: Page, text: string) {
  await sourceEditor(page).click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.insertText(text);
}

async function postIdByTitle(api: APIRequestContext, title: string): Promise<number> {
  const response = await api.get(`${API_POSTS}?q=${encodeURIComponent(title)}`);
  expect(response.status(), '관리자 목록 응답').toBe(OK);
  const { items } = (await response.json()) as { items: Array<{ id: number; title: string }> };
  const found = items.find((item) => item.title === title);
  expect(found, `${title} 글`).toBeDefined();
  return found!.id;
}

async function getDetail(api: APIRequestContext, id: number): Promise<PostDetail> {
  const response = await api.get(`${API_POSTS}/${id}`);
  expect(response.status(), '글 상세 응답').toBe(OK);
  return (await response.json()) as PostDetail;
}

async function textOf(request: APIRequestContext, path: string): Promise<string> {
  const response = await request.get(path);
  expect(response.status(), `${path} 응답`).toBe(OK);
  return response.text();
}

/** /blog 맨 위 카드(첫 <article>)의 HTML. 추천 글이 있으면 그 글, 없으면 최신 글이다. */
async function topCardOf(request: APIRequestContext): Promise<string> {
  const html = await textOf(request, '/blog');
  return /<article[\s\S]*?<\/article>/.exec(html)?.[0] ?? '';
}

/** 이벤트 처리를 끝낸 뒤 /blog 맨 위 카드에 needle이 보일 때까지 기다린다. */
async function expectTopCardShows(request: APIRequestContext, needle: string) {
  await runBackendJobs(request);
  await expect
    .poll(() => topCardOf(request), {
      timeout: REFLECT_TIMEOUT_MS,
      intervals: POLL_INTERVALS_MS,
      message: `/blog 맨 위 카드에 ${needle}`,
    })
    .toContain(needle);
}

/** 이벤트 처리를 끝낸 뒤 path의 상태 코드(리다이렉트는 따라가지 않는다)가 expected가 될 때까지 기다린다. */
async function expectStatus(request: APIRequestContext, path: string, expected: number) {
  await runBackendJobs(request);
  await expect
    .poll(async () => (await request.get(path, { maxRedirects: 0 })).status(), {
      timeout: REFLECT_TIMEOUT_MS,
      intervals: POLL_INTERVALS_MS,
      message: `${path} 가 ${expected}`,
    })
    .toBe(expected);
}

async function createScheduledPost(api: APIRequestContext) {
  const created = await api.post(API_POSTS, {
    headers: CSRF_HEADERS,
    data: {
      slug: 'fs-instant-scheduled',
      title: 'M3-12b2 예약 글',
      contentMd: '## 본문\n\n예약 글 본문',
      tags: [],
    },
  });
  expect(created.status(), '초안 생성').toBe(CREATED);
  const { post } = (await created.json()) as PostDetail;
  const published = await api.post(`${API_POSTS}/${post.id}/publish`, {
    headers: CSRF_HEADERS,
    data: { expectedVersion: post.version, publishedAt: '2031-01-01T00:00:00.000Z' },
  });
  expect(published.status(), '예약 발행').toBe(OK);
  return (await published.json()) as PostDetail;
}

test.beforeEach(async ({ request, context }) => {
  await resetFullstackData(request);
  await loginAsTestAdmin(context.request);
});

test('① 발행 글: Featured → 주소 변경(이전 주소 이동·예약 거부) → 작업본 → 합치고 비공개 → 초안 모드·공개 404', async ({
  page,
  request,
  context,
}) => {
  test.setTimeout(LONG_TEST_TIMEOUT_MS);
  const first = SEED.publishedFirst;
  const second = SEED.publishedSecond;
  const id = await postIdByTitle(context.request, first.title);
  const before = await getDetail(context.request, id);
  // 캐시를 채워 둔다: 추천 글이 없으면 /blog 맨 위는 더 최근에 발행한 글이다.
  expect(await topCardOf(request)).toContain(second.title);
  await openEditor(page, id);

  // Featured: 켜면 즉시 PATCH → 공개 /blog 맨 위 카드가 이 글이 된다.
  const featured = page.waitForResponse((response) =>
    isApi(response, { method: 'PATCH', path: `${API_POSTS}/${id}/featured`, status: OK }),
  );
  await featuredBox(page).click();
  await featured;
  await expect(page.getByText('Featured를 바꿨습니다.')).toBeVisible();
  const afterFeatured = await getDetail(context.request, id);
  expect(afterFeatured.post).toMatchObject({ isFeatured: true, version: before.post.version + 1 });
  expect(afterFeatured.draft).toBeNull();
  await expectTopCardShows(request, first.title);

  // 주소 변경: 새 주소 200, 이전 주소는 새 주소로 이동한다.
  await page.getByRole('button', { name: '주소 변경' }).click();
  const slugDialog = dialogNamed(page, '주소 변경');
  await slugDialog.getByRole('textbox', { name: '새 주소' }).fill(NEW_SLUG);
  const renamed = page.waitForResponse((response) =>
    isApi(response, { method: 'POST', path: `${API_POSTS}/${id}/slug`, status: OK }),
  );
  await slugDialog.getByRole('button', { name: '변경' }).click();
  await renamed;
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(panel(page).getByText(`/blog/${NEW_SLUG}`)).toBeVisible();
  await expect(page.getByText('주소를 바꿨습니다.')).toBeVisible();
  await expectStatus(request, `/blog/${NEW_SLUG}`, OK);
  expect(await textOf(request, `/blog/${NEW_SLUG}`)).toContain(first.title);
  const oldAddress = await request.get(`/blog/${first.slug}`, { maxRedirects: 0 });
  expect(PERMANENT_REDIRECTS).toContain(oldAddress.status());
  expect(new URL(oldAddress.headers().location!, 'http://localhost').pathname).toBe(
    `/blog/${NEW_SLUG}`,
  );

  // 다른 글의 쓰인 주소로 바꾸면 SLUG_RESERVED: 알림과 제안이 보이고, 제안을 눌러도 요청은 가지 않는다.
  await page.getByRole('button', { name: '주소 변경' }).click();
  const reservedDialog = dialogNamed(page, '주소 변경');
  await reservedDialog.getByRole('textbox', { name: '새 주소' }).fill(second.slug);
  const reserved = page.waitForResponse((response) =>
    isApi(response, { method: 'POST', path: `${API_POSTS}/${id}/slug`, status: 409 }),
  );
  await reservedDialog.getByRole('button', { name: '변경' }).click();
  await reserved;
  await expect(reservedDialog.getByRole('alert')).toContainText('이미 쓰였거나 예약된 주소입니다.');
  const suggestion = reservedDialog.getByRole('button', { name: `${second.slug}-2`, exact: true });
  await expect(suggestion).toBeVisible();
  await suggestion.click();
  await expect(reservedDialog.getByRole('textbox', { name: '새 주소' })).toHaveValue(
    `${second.slug}-2`,
  );
  expect((await getDetail(context.request, id)).post.slug).toBe(NEW_SLUG);
  await reservedDialog.getByRole('button', { name: '취소' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // 본문 수정 → 작업본 저장(공개본은 그대로).
  await appendToSource(page, `\n\n${MARKER}`);
  const saved = page.waitForResponse((response) =>
    isApi(response, { method: 'PUT', path: `${API_POSTS}/${id}/draft`, status: OK }),
  );
  await page.getByRole('button', { name: '임시저장' }).click();
  await saved;
  const withDraft = await getDetail(context.request, id);
  expect(withDraft.draft!.contentMd).toContain(MARKER);
  expect(withDraft.post.contentMd).not.toContain(MARKER);

  // [비공개로 전환] → [작업본을 본문에 합치고 비공개] → 초안 모드, 본문에 수정이 남고, 공개 상세는 404.
  await chooseEditorAction(page, '비공개로 전환');
  const unpublishDialog = dialogNamed(page, '글을 비공개로 바꿀까요?');
  await expect(unpublishDialog.getByRole('button', { name: '비공개로 전환' })).toBeDisabled();
  await unpublishDialog.getByRole('radio', { name: '작업본을 본문에 합치고 비공개' }).check();
  const unpublished = page.waitForResponse((response) =>
    isApi(response, { method: 'POST', path: `${API_POSTS}/${id}/unpublish`, status: OK }),
  );
  await unpublishDialog.getByRole('button', { name: '비공개로 전환' }).click();
  await unpublished;

  await expect(page.getByRole('textbox', { name: '주소(slug)' })).toHaveValue(NEW_SLUG);
  await expect(sourceEditor(page)).toContainText(MARKER);
  await expect(page.getByText('글을 비공개로 바꿨습니다.')).toBeVisible();
  const after = await getDetail(context.request, id);
  expect(after.post.state).toBe('DRAFT');
  expect(after.post.contentMd).toContain(MARKER);
  expect(after.draft).toBeNull();
  await expectStatus(request, `/blog/${NEW_SLUG}`, NOT_FOUND);
});

test('② 예약 글: [예약 변경]으로 새 미래 시각을 고르면 관리자 상세의 예약 시각이 바뀌고, 과거 시각은 막힌다', async ({
  page,
  context,
}) => {
  const scheduled = await createScheduledPost(context.request);
  const id = scheduled.post.id;
  await openEditor(page, id);

  await page.getByRole('button', { name: '예약 변경' }).click();
  const dialog = dialogNamed(page, '예약 시각 변경');
  const input = dialog.getByLabel('예약 시각');
  await input.fill('2020-01-01T09:00');
  await expect(dialog.getByText('지금보다 뒤의 시각을 고르세요.')).toBeVisible();
  await expect(dialog.getByRole('button', { name: '변경' })).toBeDisabled();
  await input.fill('2032-04-05T10:30');
  const expected = await page.evaluate(() => new Date('2032-04-05T10:30').toISOString());
  const changed = page.waitForResponse((response) =>
    isApi(response, { method: 'POST', path: `${API_POSTS}/${id}/schedule`, status: OK }),
  );
  await dialog.getByRole('button', { name: '변경' }).click();
  await changed;

  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText('예약 시각을 바꿨습니다.')).toBeVisible();
  const after = await getDetail(context.request, id);
  expect(after.post).toMatchObject({
    state: 'SCHEDULED',
    publishedAt: expected,
    version: scheduled.post.version + 1,
  });
});

test('③ 다른 곳이 먼저 공개본을 바꾸면 Featured는 VERSION_CONFLICT 안내와 함께 서버의 최신 값으로 맞춰진다', async ({
  page,
  context,
}) => {
  const id = await postIdByTitle(context.request, SEED.publishedFirst.title);
  await openEditor(page, id);
  const current = await getDetail(context.request, id);
  const other = await context.request.patch(`${API_POSTS}/${id}/featured`, {
    headers: CSRF_HEADERS,
    data: { expectedVersion: current.post.version, isFeatured: true },
  });
  expect(other.status(), '다른 곳의 Featured 변경').toBe(OK);

  const conflict = page.waitForResponse((response) =>
    isApi(response, { method: 'PATCH', path: `${API_POSTS}/${id}/featured`, status: 409 }),
  );
  await featuredBox(page).click();
  await conflict;

  await expect(page.getByRole('alert').filter({ hasText: VERSION_CONFLICT_ALERT })).toBeVisible();
  await expect(featuredBox(page)).toBeChecked();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const after = await getDetail(context.request, id);
  expect(after.post.version).toBe(current.post.version + 1);
});
