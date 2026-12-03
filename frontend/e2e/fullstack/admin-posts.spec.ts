import { expect, test, type APIRequestContext, type Page, type Response } from '@playwright/test';
import { loginAsTestAdmin, resetFullstackData, runBackendJobs, SEED } from './helpers';

// M3-11 ① 선작성: 글 작성·편집·발행을 진짜 백엔드(NODE_ENV=test)·PostgreSQL과 함께 확인한다(지시서 HTTP(풀스택) ①~⑥).
// 핵심은 M3 완료 기준 ①: 발행 글의 작업본을 저장해도 "이벤트 처리를 기다린 뒤에도" 공개 상세·목록은 바뀌지 않고,
// [수정사항 발행] 뒤에만 새 요청에 새 내용이 보인다. 이벤트 처리는 runBackendJobs(jobs/run)로 결정적으로 끝낸다.
// fullstack 프로젝트는 worker 1개·직렬이고 테스트마다 reset으로 데이터를 시드만 남긴다.

const POSTS_PATH = '/admin/posts';
const API_POSTS = '/api/admin/posts';
const OK = 200;
const CREATED = 201;
const NO_CONTENT = 204;
const AUTOSAVE_MS = 30_000;
const FLOW_TIMEOUT_MS = 15_000;
// 웹훅·캐시 갱신이 늦게 반영되는 경우를 위한 폴링 상한(M3-09와 같은 값).
const REFLECT_TIMEOUT_MS = 15_000;
const POLL_INTERVALS_MS = [250, 500, 1_000];
const SEED_BODY_TEXT = '풀스택 E2E 시드 본문입니다.';
// reset 시드(backend test-support.seed.ts)의 카테고리 이름.
const SEED_CATEGORY_NAME = 'FS 개발';
const OTHER_SEED_CATEGORY_NAME = 'FS 일상';
const NO_DRAFT_BAR = '공개본을 편집합니다. 저장하면 작업본이 만들어집니다';

const sourceEditor = (page: Page) => page.locator('.cm-content');
const titleBox = (page: Page) => page.getByRole('textbox', { name: '제목', exact: true });
const rowOf = (page: Page, title: string) =>
  page.getByRole('row').filter({ has: page.getByRole('link', { name: title, exact: true }) });

interface ExpectedApi {
  method: string;
  path: string;
  status: number;
}

const isApi = (response: Response, { method, path, status }: ExpectedApi) =>
  response.request().method() === method &&
  new URL(response.url()).pathname === path &&
  response.status() === status;

async function appendToSource(page: Page, text: string) {
  await sourceEditor(page).click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.insertText(text);
}

async function textOf(request: APIRequestContext, path: string): Promise<string> {
  const response = await request.get(path);
  expect(response.status(), `${path} 응답`).toBe(OK);
  return response.text();
}

/** 관리자 API로 제목이 같은 글의 id를 찾는다. */
async function postIdByTitle(api: APIRequestContext, title: string): Promise<number> {
  const response = await api.get(`${API_POSTS}?q=${encodeURIComponent(title)}`);
  expect(response.status(), '관리자 목록 응답').toBe(OK);
  const { items } = (await response.json()) as { items: Array<{ id: number; title: string }> };
  const found = items.find((item) => item.title === title);
  expect(found, `${title} 글`).toBeDefined();
  return found!.id;
}

/** 관리자 카테고리 목록(에디터 카테고리 선택의 원천). */
async function adminCategories(
  api: APIRequestContext,
): Promise<Array<{ id: number; name: string; slug: string }>> {
  const response = await api.get('/api/admin/categories');
  expect(response.status(), '관리자 카테고리 응답').toBe(OK);
  return (await response.json()) as Array<{ id: number; name: string; slug: string }>;
}

async function openEditor(page: Page, id: number | 'new') {
  await page.goto(`${POSTS_PATH}/${id}`);
  await expect(sourceEditor(page)).toBeVisible({ timeout: FLOW_TIMEOUT_MS });
}

/** 확인창이 열리면 "확인"을 누른다(수정사항 발행에 확인창을 두는지는 구현이 정한다). */
async function confirmIfAsked(page: Page) {
  const dialog = page.getByRole('dialog');
  if (
    await dialog.waitFor({ timeout: 1_500 }).then(
      () => true,
      () => false,
    )
  ) {
    await dialog.getByRole('button', { name: '확인' }).click();
  }
}

/** 이벤트 처리를 끝낸 뒤, 새 요청의 응답에 needle이 보일(또는 보이지 않을) 때까지 기다린다. */
interface Reflection {
  path: string;
  needle: string;
  visible: boolean;
}

async function expectReflected(request: APIRequestContext, { path, needle, visible }: Reflection) {
  await runBackendJobs(request);
  const poll = expect.poll(() => textOf(request, path), {
    timeout: REFLECT_TIMEOUT_MS,
    intervals: POLL_INTERVALS_MS,
    message: `${path} 에서 ${needle} ${visible ? '보임' : '안 보임'}`,
  });
  await (visible ? poll.toContain(needle) : poll.not.toContain(needle));
}

test.beforeEach(async ({ request, context }) => {
  await resetFullstackData(request);
  await loginAsTestAdmin(context.request);
});

test('① 새 글: 제목·본문·카테고리 → 자동저장으로 생성 → 목록 "초안"에 보임 → 발행 → 공개 상세에 보임', async ({
  page,
  request,
  context,
}) => {
  const title = 'FS M3-11 새 글';
  const slug = 'fs-m311-new-post';
  const marker = 'M311-FULLSTACK-NEW-BODY';
  await page.clock.install();
  await openEditor(page, 'new');

  // 카테고리는 관리자 카테고리 API(GET /api/admin/categories, 판정 1·3)의 id로 고른다. 시드 "FS 개발"·"FS 일상".
  const categories = await adminCategories(context.request);
  const category = categories.find((item) => item.name === SEED_CATEGORY_NAME);
  expect(category, `${SEED_CATEGORY_NAME} 카테고리`).toBeDefined();
  await titleBox(page).fill(title);
  await page.getByRole('textbox', { name: '주소(slug)' }).fill(slug);
  const categorySelect = page.getByRole('combobox', { name: '카테고리' });
  await expect(categorySelect.getByRole('option', { name: OTHER_SEED_CATEGORY_NAME })).toHaveCount(
    1,
  );
  await categorySelect.selectOption({ label: SEED_CATEGORY_NAME });
  await appendToSource(page, `## 본문\n\n${marker}`);
  const createRequest = page.waitForRequest(
    (sent) => sent.method() === 'POST' && new URL(sent.url()).pathname === API_POSTS,
  );
  const created = page.waitForResponse((response) =>
    isApi(response, { method: 'POST', path: API_POSTS, status: CREATED }),
  );
  await page.clock.runFor(AUTOSAVE_MS + 1_000);
  await created;
  await page.waitForURL((url) => /^\/admin\/posts\/\d+$/.test(url.pathname), {
    timeout: FLOW_TIMEOUT_MS,
  });
  const id = Number(new URL(page.url()).pathname.split('/').at(-1));
  expect((await createRequest).postDataJSON()).toMatchObject({ categoryId: category!.id });

  await page.goto(POSTS_PATH);
  await page.getByRole('tab', { name: '초안' }).click();
  await expect(rowOf(page, title)).toBeVisible();
  await expect(rowOf(page, title).getByText('초안', { exact: true })).toBeVisible();

  await openEditor(page, id);
  const published = page.waitForResponse((response) =>
    isApi(response, { method: 'POST', path: `${API_POSTS}/${id}/publish`, status: OK }),
  );
  await page.getByRole('button', { name: '발행', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: '확인' }).click();
  await published;

  await expectReflected(request, { path: `/blog/${slug}`, needle: marker, visible: true });
  const detail = await textOf(request, `/blog/${slug}`);
  expect(detail).toContain(title);
  expect(detail).toContain(SEED_CATEGORY_NAME);
});

test('② 발행 글 편집: 작업본 자동저장 → 이벤트 처리 뒤에도 공개 상세·목록 불변 → 수정사항 발행 뒤 새 내용', async ({
  page,
  request,
  context,
}) => {
  const { slug, title } = SEED.publishedFirst;
  const newTitle = `${title} (수정)`;
  const marker = 'M311-FULLSTACK-REVISION';
  const id = await postIdByTitle(context.request, title);
  // 캐시를 채워 둔다(무효화 없이는 바뀐 내용이 보이지 않는 상태).
  await textOf(request, `/blog/${slug}`);
  await textOf(request, '/blog');
  await page.clock.install();
  await openEditor(page, id);
  await expect(page.getByText(NO_DRAFT_BAR)).toBeVisible();

  await titleBox(page).fill(newTitle);
  await appendToSource(page, `\n\n${marker}`);
  const draftSaved = page.waitForResponse((response) =>
    isApi(response, { method: 'PUT', path: `${API_POSTS}/${id}/draft`, status: OK }),
  );
  await page.clock.runFor(AUTOSAVE_MS + 1_000);
  await draftSaved;
  await expect(
    page.getByText(/공개본과 다른 작업본을 편집 중입니다 · 마지막 저장 \d{2}:\d{2}/),
  ).toBeVisible();

  // 거부: 이벤트 처리를 끝낸 뒤에도 공개 상세·목록은 이전 내용이다.
  await runBackendJobs(request);
  const detailBefore = await textOf(request, `/blog/${slug}`);
  expect(detailBefore).not.toContain(marker);
  expect(detailBefore).not.toContain(newTitle);
  expect(detailBefore).toContain(title);
  expect(await textOf(request, '/blog')).not.toContain(newTitle);
  const apiDetail = await request.get(`/api/posts/${slug}`);
  expect(JSON.stringify(await apiDetail.json())).not.toContain(marker);

  const publishedDraft = page.waitForResponse((response) =>
    isApi(response, { method: 'POST', path: `${API_POSTS}/${id}/draft/publish`, status: OK }),
  );
  await page.getByRole('button', { name: '수정사항 발행' }).click();
  await confirmIfAsked(page);
  await publishedDraft;
  await expect(page.getByText(NO_DRAFT_BAR)).toBeVisible();

  await expectReflected(request, { path: `/blog/${slug}`, needle: marker, visible: true });
  expect(await textOf(request, `/blog/${slug}`)).toContain(newTitle);
  await expectReflected(request, { path: '/blog', needle: newTitle, visible: true });
});

test('③ 작업본 폐기: 에디터가 공개본 내용으로 돌아가고 공개 상세는 그대로다', async ({
  page,
  request,
  context,
}) => {
  const { slug, title } = SEED.publishedFirst;
  const marker = 'M311-FULLSTACK-DISCARD';
  const id = await postIdByTitle(context.request, title);
  await openEditor(page, id);

  await titleBox(page).fill(`${title} 버릴 수정`);
  await appendToSource(page, `\n\n${marker}`);
  const draftSaved = page.waitForResponse((response) =>
    isApi(response, { method: 'PUT', path: `${API_POSTS}/${id}/draft`, status: OK }),
  );
  await page.getByRole('button', { name: '임시저장' }).click();
  await draftSaved;

  const discarded = page.waitForResponse((response) =>
    isApi(response, { method: 'DELETE', path: `${API_POSTS}/${id}/draft`, status: OK }),
  );
  await page.getByRole('button', { name: '작업본 폐기' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '확인' }).click();
  await discarded;

  await expect(titleBox(page)).toHaveValue(title);
  await expect(sourceEditor(page)).toContainText(SEED_BODY_TEXT);
  await expect(sourceEditor(page)).not.toContainText(marker);
  await expect(page.getByText(NO_DRAFT_BAR)).toBeVisible();
  expect(await page.evaluate((key) => window.localStorage.getItem(key), `draft:${id}`)).toBeNull();
  await runBackendJobs(request);
  expect(await textOf(request, `/blog/${slug}`)).not.toContain(marker);
});

test('④ 미리보기 페이지는 작업본 내용을 보여 주고 공개 상세는 그대로다', async ({
  page,
  request,
  context,
}) => {
  const { slug, title } = SEED.publishedFirst;
  const marker = 'M311-FULLSTACK-PREVIEW';
  const id = await postIdByTitle(context.request, title);
  await openEditor(page, id);
  await appendToSource(page, `\n\n${marker}`);
  const draftSaved = page.waitForResponse((response) =>
    isApi(response, { method: 'PUT', path: `${API_POSTS}/${id}/draft`, status: OK }),
  );
  await page.getByRole('button', { name: '임시저장' }).click();
  await draftSaved;

  await page.goto(`/admin/preview/${id}`);

  await expect(page.getByText(/미리보기\s*·\s*작업본/)).toBeVisible({ timeout: FLOW_TIMEOUT_MS });
  await expect(page.locator('.prose-jblog').first()).toContainText(marker);
  await expect(page.locator('.content-protected')).toHaveCount(0);
  await runBackendJobs(request);
  expect(await textOf(request, `/blog/${slug}`)).not.toContain(marker);
});

test('⑤ 서버에 저장하기 전에 떠나면 beforeunload 대화상자가 뜬다', async ({ page }) => {
  const creates: string[] = [];
  page.on('request', (sent) => {
    if (sent.method() === 'POST' && new URL(sent.url()).pathname === API_POSTS) {
      creates.push(sent.url());
    }
  });
  await openEditor(page, 'new');
  await appendToSource(page, '저장 전 본문 M311');
  const dialogs: string[] = [];
  page.on('dialog', async (dialog) => {
    dialogs.push(dialog.type());
    await dialog.accept();
  });

  await page.close({ runBeforeUnload: true });

  await expect.poll(() => dialogs).toEqual(['beforeunload']);
  expect(creates).toEqual([]);
});

test('⑥ 초안 삭제 → 확인 → 목록에서 사라진다', async ({ page, context }) => {
  const { title } = SEED.draft;
  const id = await postIdByTitle(context.request, title);
  await page.goto(`${POSTS_PATH}?status=draft`);
  await expect(rowOf(page, title)).toBeVisible({ timeout: FLOW_TIMEOUT_MS });

  const deleted = page.waitForResponse((response) =>
    isApi(response, { method: 'DELETE', path: `${API_POSTS}/${id}`, status: NO_CONTENT }),
  );
  await rowOf(page, title).getByRole('button', { name: '삭제' }).click();
  await expect(page.getByRole('dialog')).toContainText('되돌릴 수 없습니다');
  await page.getByRole('dialog').getByRole('button', { name: '확인' }).click();
  await deleted;

  await expect(rowOf(page, title)).toHaveCount(0);
  const remaining = await context.request.get(`${API_POSTS}?q=${encodeURIComponent(title)}`);
  const { items } = (await remaining.json()) as { items: Array<{ title: string }> };
  expect(items.filter((item) => item.title === title)).toEqual([]);
});
