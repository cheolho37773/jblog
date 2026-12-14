import {
  expect,
  test,
  type APIRequestContext,
  type BrowserContext,
  type Page,
  type Response,
} from '@playwright/test';
import {
  CSRF_HEADERS,
  loginAsTestAdmin,
  resetFullstackData,
  runBackendJobs,
  SEED,
} from './helpers';

// M3-12b1 ① 선작성: 에디터 저장 충돌 확인창을 진짜 백엔드(NODE_ENV=test)·PostgreSQL과 함께 확인한다(지시서 "HTTP (풀스택 E2E)").
// 같은 브라우저 컨텍스트의 두 page(탭 A·B)로 같은 발행 글을 편집해 실제 서버가 내는 충돌 409(+latest)를 만든다.
//   A 편집·저장(작업본 생성) → B 편집·저장 → DRAFT_EXISTS 확인창 → [내 버전 적용] 확인 → 저장 성공
//   → A 저장 → VERSION_CONFLICT 확인창 → [서버 버전 불러오기] → B 내용 표시·복원 안내
// 이어서 작업본이 있는 상태에서 테스트가 API(PATCH .../featured: Post.version+1, 작업본 유지)로 공개본만 바꾸고(화면은 M3-12b2),
//   에디터 [수정사항 발행] → DRAFT_BASE_OUTDATED 강제 확인창 → [그래도 발행] → 공개 상세에 내 내용.
// fullstack 프로젝트는 worker 1개·직렬이고 테스트마다 reset으로 데이터를 시드만 남긴다.

const POSTS_PATH = '/admin/posts';
const API_POSTS = '/api/admin/posts';
const OK = 200;
const CONFLICT = 409;
const FLOW_TIMEOUT_MS = 15_000;
const REFLECT_TIMEOUT_MS = 15_000;
const POLL_INTERVALS_MS = [250, 500, 1_000];
const BACKUP_NOTICE = '저장되지 않은 내용이 있습니다';
const NO_DRAFT_BAR = '공개본을 편집합니다. 저장하면 작업본이 만들어집니다';
const SAVED_PATTERN = /저장됨 · \d{2}:\d{2}/;

const sourceEditor = (page: Page) => page.locator('.cm-content');
const titleBox = (page: Page) => page.getByRole('textbox', { name: '제목', exact: true });
const saveButton = (page: Page) => page.getByRole('button', { name: '임시저장' });
const dialogNamed = (page: Page, name: string) => page.getByRole('dialog', { name });

interface PostDetail {
  post: { id: number; title: string; version: number; isFeatured: boolean; contentMd: string };
  draft: { draftId: string; version: number; title: string; contentMd: string } | null;
}

const isApi = (response: Response, expected: { method: string; path: string; status: number }) =>
  response.request().method() === expected.method &&
  new URL(response.url()).pathname === expected.path &&
  response.status() === expected.status;

async function appendToSource(page: Page, text: string) {
  await sourceEditor(page).click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.insertText(text);
}

async function openEditor(page: Page, id: number) {
  await page.goto(`${POSTS_PATH}/${id}`);
  await expect(sourceEditor(page)).toBeVisible({ timeout: FLOW_TIMEOUT_MS });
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

/** 이벤트 처리를 끝낸 뒤 공개 페이지에 needle이 보일 때까지 기다린다. */
async function expectPublicShows(request: APIRequestContext, path: string, needle: string) {
  await runBackendJobs(request);
  await expect
    .poll(() => textOf(request, path), {
      timeout: REFLECT_TIMEOUT_MS,
      intervals: POLL_INTERVALS_MS,
      message: `${path} 에서 ${needle} 보임`,
    })
    .toContain(needle);
}

/** 수정사항 발행에 확인창이 있으면 [확인]을 누른다(충돌·강제 발행 확인창에는 [확인]이 없다). */
async function confirmIfAsked(page: Page) {
  const confirm = page.getByRole('dialog').getByRole('button', { name: '확인', exact: true });
  await confirm.click({ timeout: 1_500 }).catch(() => undefined);
}

async function saveAndWait(page: Page, id: number, status: number) {
  const response = page.waitForResponse((candidate) =>
    isApi(candidate, { method: 'PUT', path: `${API_POSTS}/${id}/draft`, status }),
  );
  await saveButton(page).click();
  await response;
}

/** 공개본만 바꾼다(Post.version+1, 작업본 유지). 화면(즉시 반영 필드)은 M3-12b2라 API로 직접 부른다. */
async function changePublicVersion(
  context: BrowserContext,
  id: number,
  change: { expectedVersion: number; isFeatured: boolean },
) {
  const response = await context.request.patch(`${API_POSTS}/${id}/featured`, {
    headers: CSRF_HEADERS,
    data: change,
  });
  expect(response.status(), 'PATCH .../featured 응답').toBe(OK);
}

test.beforeEach(async ({ request, context }) => {
  await resetFullstackData(request);
  await loginAsTestAdmin(context.request);
});

test('① 두 탭 충돌: DRAFT_EXISTS → [내 버전 적용] 저장 성공 → 낡은 탭의 저장은 VERSION_CONFLICT → [서버 버전 불러오기]로 B 내용 + 복원 안내', async ({
  page: tabA,
  context,
}) => {
  const { title } = SEED.publishedFirst;
  const id = await postIdByTitle(context.request, title);
  const tabB = await context.newPage();
  await openEditor(tabA, id);
  await openEditor(tabB, id);

  // A: 편집·저장 → 서버에 작업본이 만들어진다.
  await titleBox(tabA).fill('탭 A 제목');
  await appendToSource(tabA, '\n\nFS-CONFLICT-A');
  await saveAndWait(tabA, id, OK);
  const created = await getDetail(context.request, id);
  expect(created.draft).toMatchObject({ title: '탭 A 제목', version: 1 });

  // B: 편집·저장 → 작업본이 이미 있어 DRAFT_EXISTS(409).
  await titleBox(tabB).fill('탭 B 제목');
  await appendToSource(tabB, '\n\nFS-CONFLICT-B');
  await saveAndWait(tabB, id, CONFLICT);

  const exists = dialogNamed(tabB, '이미 작업본이 있습니다');
  await expect(exists).toBeVisible();
  await expect(exists.getByText('다른 곳에서 이 글의 작업본을 먼저 만들었습니다.')).toBeVisible();
  await expect(exists.getByRole('region', { name: '변경 비교' })).toContainText('탭 A 제목');
  await expect(exists.getByRole('region', { name: '변경 비교' })).toContainText('탭 B 제목');
  await expect(exists.getByRole('button', { name: '서버 버전 불러오기' })).toBeFocused();

  // B: [내 버전 적용] → 확인 → 서버 작업본의 draftId·version으로 저장 성공.
  await exists.getByRole('button', { name: '내 버전 적용' }).click();
  const applied = tabB.waitForResponse((response) =>
    isApi(response, { method: 'PUT', path: `${API_POSTS}/${id}/draft`, status: OK }),
  );
  const appliedRequest = tabB.waitForRequest(
    (sent) =>
      sent.method() === 'PUT' && new URL(sent.url()).pathname === `${API_POSTS}/${id}/draft`,
  );
  await dialogNamed(tabB, '내 버전으로 덮어쓸까요?').getByRole('button', { name: '확인' }).click();
  await applied;
  expect((await appliedRequest).postDataJSON()).toMatchObject({
    draftId: created.draft!.draftId,
    expectedVersion: created.draft!.version,
    title: '탭 B 제목',
  });
  await expect(tabB.getByText(SAVED_PATTERN)).toBeVisible();
  const afterApply = await getDetail(context.request, id);
  expect(afterApply.draft).toMatchObject({ title: '탭 B 제목', version: 2 });
  expect(afterApply.draft!.contentMd).toContain('FS-CONFLICT-B');

  // A: 낡은 작업본 버전으로 저장 → VERSION_CONFLICT(409).
  await appendToSource(tabA, ' A-또-편집');
  await saveAndWait(tabA, id, CONFLICT);
  const stale = dialogNamed(tabA, '다른 곳에서 먼저 저장했습니다');
  await expect(stale).toBeVisible();

  // A: [서버 버전 불러오기] → B 내용이 보이고 복원 안내가 뜬다.
  await stale.getByRole('button', { name: '서버 버전 불러오기' }).click();
  await expect(tabA.getByRole('dialog')).toHaveCount(0);
  await expect(titleBox(tabA)).toHaveValue('탭 B 제목');
  await expect(sourceEditor(tabA)).toContainText('FS-CONFLICT-B');
  await expect(sourceEditor(tabA)).not.toContainText('FS-CONFLICT-A');
  await expect(tabA.getByText(BACKUP_NOTICE)).toBeVisible();
});

test('② 공개본이 바뀐 뒤 수정사항 발행: DRAFT_BASE_OUTDATED 강제 확인창 → [그래도 발행] → 공개 상세에 내 내용', async ({
  page,
  request,
  context,
}) => {
  const { slug, title } = SEED.publishedFirst;
  const marker = 'FS-FORCE-PUBLISH-MARKER';
  const id = await postIdByTitle(context.request, title);
  await openEditor(page, id);
  await titleBox(page).fill(`${title} (강제 발행)`);
  await appendToSource(page, `\n\n${marker}`);
  await saveAndWait(page, id, OK);
  const before = await getDetail(context.request, id);
  expect(before.draft).not.toBeNull();

  // 테스트가 API로 공개본만 바꾼다: Post.version+1, 작업본 유지(공개본 기준 버전이 어긋난다).
  await changePublicVersion(context, id, {
    expectedVersion: before.post.version,
    isFeatured: true,
  });
  const afterBump = await getDetail(context.request, id);
  expect(afterBump.post.version).toBe(before.post.version + 1);
  expect(afterBump.draft).toMatchObject({ draftId: before.draft!.draftId });

  const firstTry = page.waitForResponse((response) =>
    isApi(response, { method: 'POST', path: `${API_POSTS}/${id}/draft/publish`, status: CONFLICT }),
  );
  await page.getByRole('button', { name: '수정사항 발행' }).click();
  await confirmIfAsked(page);
  await firstTry;

  const dialog = dialogNamed(page, '공개본이 바뀌었습니다');
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByText(
      '작업본을 만든 뒤 공개된 글이 바뀌었습니다. 발행하면 아래 공개본이 내 작업본으로 바뀝니다.',
    ),
  ).toBeVisible();
  await expect(dialog.getByRole('region', { name: '변경 비교' })).toContainText(title);
  await expect(dialog.getByRole('region', { name: '변경 비교' })).toContainText(marker);

  const forcedRequest = page.waitForRequest(
    (sent) =>
      sent.method() === 'POST' &&
      new URL(sent.url()).pathname === `${API_POSTS}/${id}/draft/publish` &&
      sent.postDataJSON()?.force === true,
  );
  const forced = page.waitForResponse((response) =>
    isApi(response, { method: 'POST', path: `${API_POSTS}/${id}/draft/publish`, status: OK }),
  );
  await dialog.getByRole('button', { name: '그래도 발행' }).click();
  await forced;
  expect((await forcedRequest).postDataJSON()).toEqual({
    draftId: before.draft!.draftId,
    expectedVersion: before.draft!.version,
    force: true,
    confirmedPostVersion: afterBump.post.version,
  });

  await expect(page.getByText(NO_DRAFT_BAR)).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expectPublicShows(request, `/blog/${slug}`, marker);
  expect(await textOf(request, `/blog/${slug}`)).toContain(`${title} (강제 발행)`);
  const published = await getDetail(context.request, id);
  expect(published.draft).toBeNull();
  expect(published.post.isFeatured).toBe(true);
});

test('③ 확인창을 연 뒤 공개본이 또 바뀌면 재확인을 받고, 다시 [그래도 발행]하면 발행된다', async ({
  page,
  request,
  context,
}) => {
  const { slug, title } = SEED.publishedFirst;
  const marker = 'FS-FORCE-RETRY-MARKER';
  const id = await postIdByTitle(context.request, title);
  await openEditor(page, id);
  await appendToSource(page, `\n\n${marker}`);
  await saveAndWait(page, id, OK);
  const before = await getDetail(context.request, id);
  await changePublicVersion(context, id, {
    expectedVersion: before.post.version,
    isFeatured: true,
  });

  await page.getByRole('button', { name: '수정사항 발행' }).click();
  await confirmIfAsked(page);
  const dialog = dialogNamed(page, '공개본이 바뀌었습니다');
  await expect(dialog).toBeVisible();

  // 확인창이 떠 있는 동안 공개본이 또 바뀐다 → 낡은 confirmedPostVersion은 거부된다.
  await changePublicVersion(context, id, {
    expectedVersion: before.post.version + 1,
    isFeatured: false,
  });
  const secondConflict = page.waitForResponse((response) =>
    isApi(response, { method: 'POST', path: `${API_POSTS}/${id}/draft/publish`, status: CONFLICT }),
  );
  await dialog.getByRole('button', { name: '그래도 발행' }).click();
  await secondConflict;

  await expect(dialogNamed(page, '공개본이 바뀌었습니다').getByRole('alert')).toHaveText(
    '그사이 공개본이 또 바뀌었습니다. 다시 확인해 주세요.',
  );
  expect((await getDetail(context.request, id)).draft).not.toBeNull();

  const forced = page.waitForResponse((response) =>
    isApi(response, { method: 'POST', path: `${API_POSTS}/${id}/draft/publish`, status: OK }),
  );
  await dialogNamed(page, '공개본이 바뀌었습니다')
    .getByRole('button', { name: '그래도 발행' })
    .click();
  await forced;

  await expect(page.getByText(NO_DRAFT_BAR)).toBeVisible();
  await expectPublicShows(request, `/blog/${slug}`, marker);
});
