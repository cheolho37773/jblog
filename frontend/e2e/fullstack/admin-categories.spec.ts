import { randomBytes } from 'node:crypto';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import {
  CSRF_HEADERS,
  loginAsTestAdmin,
  resetFullstackData,
  runBackendJobs,
  SEED,
} from './helpers';

// M3-18 ① 선작성: 관리자 카테고리 화면을 진짜 백엔드(NODE_ENV=test)·PostgreSQL과 함께 확인한다 (지시서 HTTP(풀스택 E2E) ①~④).
// ① 화면에서 생성 → 편집 → 순서 바꾸기 → 삭제(참조 없음)
// ② 글이 있는 카테고리 비활성: 확인창 → 공개 Blog 칩·Footer Category·목록·검색에서 빠짐, /blog?category=<slug>·글 상세 404 → 다시 켜면 돌아옴
// ③ 글 처리 3가지 삭제(UNSET·MOVE·DELETE_POSTS) 각 1회  ④ 에디터에서 비활성 카테고리 "(비활성)" 표시·안내
// 테스트가 자기 카테고리·글을 만들어 쓰고 시드(FS 개발·FS 일상)는 바꾸지 않는다. 테스트마다 reset으로 끝난다.
// 공개 화면 확인은 jobs/run으로 캐시 갱신 이벤트를 처리한 뒤 폴링한다(M3-11·13a와 같은 방식). fullstack 프로젝트는 worker 1개·직렬이다.

const CATEGORIES_UI_PATH = '/admin/categories';
const API_CATEGORIES = '/api/admin/categories';
const API_POSTS = '/api/admin/posts';
const OK = 200;
const CREATED = 201;
const NOT_FOUND = 404;
const FLOW_TIMEOUT_MS = 15_000;
const REFLECT_TIMEOUT_MS = 20_000;
const POLL_INTERVALS_MS = [250, 500, 1_000];
const SEED_NAMES = ['FS 개발', 'FS 일상'];
const SUFFIX_BYTES = 3;
const INACTIVE_HINT = '이 카테고리는 비활성이라 발행해도 공개 사이트에 보이지 않습니다.';

interface ApiCategory {
  id: number;
  name: string;
  slug: string;
  sortOrder: number;
  isActive: boolean;
  postCount: number;
  draftOnlyCount: number;
}

const unique = () => randomBytes(SUFFIX_BYTES).toString('hex');

test.beforeEach(async ({ request, context }) => {
  await resetFullstackData(request);
  await loginAsTestAdmin(context.request);
});

// ---------- 관리자 API (준비·확인용) ----------

async function listCategories(api: APIRequestContext): Promise<ApiCategory[]> {
  const response = await api.get(API_CATEGORIES);
  expect(response.status(), '관리자 카테고리 목록').toBe(OK);
  return (await response.json()) as ApiCategory[];
}

async function createCategoryApi(
  api: APIRequestContext,
  { name, slug, isActive = true }: { name: string; slug: string; isActive?: boolean },
): Promise<ApiCategory> {
  const response = await api.post(API_CATEGORIES, {
    headers: CSRF_HEADERS,
    data: { name, slug, isActive },
  });
  expect(response.status(), `${name} 카테고리 만들기`).toBe(CREATED);
  return (await response.json()) as ApiCategory;
}

interface PublishedPost {
  id: number;
  slug: string;
  title: string;
}

/** 카테고리를 단 글을 만들어 발행한다. */
async function publishPostIn(
  api: APIRequestContext,
  categoryId: number,
  label: string,
): Promise<PublishedPost> {
  const slug = `fs-m318-${label}-${unique()}`;
  const title = `M318 ${label} 글 ${unique()}`;
  const created = await api.post(API_POSTS, {
    headers: CSRF_HEADERS,
    data: {
      title,
      slug,
      contentMd: `## 본문\n\nM318-${label}`,
      excerpt: 'M318 요약',
      tags: [],
      categoryId,
    },
  });
  expect(created.status(), '글 만들기').toBe(CREATED);
  const { post } = (await created.json()) as { post: { id: number; version: number } };
  const published = await api.post(`${API_POSTS}/${post.id}/publish`, {
    headers: CSRF_HEADERS,
    data: { expectedVersion: post.version },
  });
  expect(published.status(), '발행').toBe(OK);
  return { id: post.id, slug, title };
}

async function postState(api: APIRequestContext, id: number) {
  const response = await api.get(`${API_POSTS}/${id}`);
  if (response.status() === NOT_FOUND) return { exists: false as const, categoryId: null };
  expect(response.status(), '글 상세').toBe(OK);
  const { post } = (await response.json()) as { post: { categoryId: number | null } };
  return { exists: true as const, categoryId: post.categoryId };
}

// ---------- 화면 도구 ----------

const table = (page: Page) => page.getByRole('table');
const rowOf = (page: Page, name: string) =>
  table(page)
    .getByRole('row')
    .filter({ has: page.getByText(name, { exact: true }) });
const polite = (page: Page) => page.locator('[aria-live="polite"]');
const dialogOf = (page: Page, title: string) => page.getByRole('dialog', { name: title });

async function openCategories(page: Page) {
  await page.goto(CATEGORIES_UI_PATH);
  await expect(page.getByRole('heading', { level: 1, name: '카테고리' })).toBeVisible({
    timeout: FLOW_TIMEOUT_MS,
  });
  await expect(table(page)).toBeVisible({ timeout: FLOW_TIMEOUT_MS });
}

const rowNames = (page: Page): Promise<string[]> =>
  table(page)
    .getByRole('row')
    .evaluateAll((rows) =>
      // 칸 번호·칸 글자에 기대지 않고 "<이름> 편집" 버튼의 이름에서 읽는다(M4-U5: 이름 칸이 이름+slug 두 줄).
      rows
        .slice(1)
        .map((row) =>
          (
            row.querySelector('button[aria-label$=" 편집"]')?.getAttribute('aria-label') ?? ''
          ).replace(/ 편집$/, ''),
        ),
    );

async function pickAction(page: Page, categoryName: string, radioName: string) {
  await page.getByRole('button', { name: `${categoryName} 삭제` }).click();
  const dialog = dialogOf(page, '카테고리 삭제');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('radio', { name: radioName }).check();
  return dialog;
}

// ---------- 공개 화면 ----------

interface PublicTarget {
  category: { name: string; slug: string };
  post: PublishedPost;
}

async function settleCaches(request: APIRequestContext) {
  await runBackendJobs(request);
}

const chipLinks = (page: Page, name: string) =>
  page.getByRole('navigation', { name: '카테고리' }).getByRole('link', { name, exact: true });
const footerLinks = (page: Page, name: string) =>
  page.getByRole('contentinfo').getByRole('link', { name, exact: true });

async function expectPublicVisibility(
  { page, request }: { page: Page; request: APIRequestContext },
  { category, post }: PublicTarget,
  visible: boolean,
) {
  await settleCaches(request);
  const poll = (message: string, read: () => Promise<unknown>, expected: unknown) =>
    expect
      .poll(read, { timeout: REFLECT_TIMEOUT_MS, intervals: POLL_INTERVALS_MS, message })
      .toEqual(expected);
  const count = visible ? 1 : 0;

  await poll(
    `Blog 칩 "${category.name}" ${visible ? '보임' : '안 보임'}`,
    async () => {
      await page.goto('/blog');
      return chipLinks(page, category.name).count();
    },
    count,
  );
  await poll(
    `Footer Category "${category.name}" ${visible ? '보임' : '안 보임'}`,
    async () => {
      await page.goto('/blog');
      return footerLinks(page, category.name).count();
    },
    count,
  );
  await poll(
    `/blog?category=${category.slug} 상태`,
    async () => (await request.get(`/blog?category=${category.slug}`)).status(),
    visible ? OK : NOT_FOUND,
  );
  await poll(
    `/blog/${post.slug} 상태`,
    async () => (await request.get(`/blog/${post.slug}`)).status(),
    visible ? OK : NOT_FOUND,
  );
  await poll(
    '/blog 목록에 글이 있는지',
    async () => (await (await request.get('/blog')).text()).includes(`/blog/${post.slug}`),
    visible,
  );
  await poll(
    '검색 결과에 글이 있는지',
    async () =>
      (await (await request.get(`/search?q=${encodeURIComponent(post.title)}`)).text()).includes(
        `/blog/${post.slug}`,
      ),
    visible,
  );
}

// ---------- 시나리오 ----------

test('① 화면에서 생성 → 편집 → 순서 바꾸기 → 삭제(참조 없음)', async ({ page, context }) => {
  const api = context.request;
  const name = `FS M318 새 분류 ${unique()}`;
  const renamed = `${name} 수정`;
  await openCategories(page);
  expect(await rowNames(page)).toEqual(expect.arrayContaining(SEED_NAMES));
  const seedOrder = (await listCategories(api)).map((item) => item.id);

  // 생성(slug 비움 → 서버가 이름으로 만든다)
  await page.getByRole('button', { name: '새 카테고리' }).click();
  const createDialog = dialogOf(page, '새 카테고리');
  await createDialog.getByRole('textbox', { name: '이름' }).fill(name);
  await createDialog.getByRole('button', { name: '저장' }).click();
  await expect(createDialog).toBeHidden({ timeout: FLOW_TIMEOUT_MS });
  await expect(polite(page).filter({ hasText: '카테고리를 만들었습니다.' })).toBeVisible();
  await expect(rowOf(page, name)).toBeVisible();
  const created = (await listCategories(api)).find((item) => item.name === name);
  expect(created, '만든 카테고리').toBeDefined();
  expect(created!.slug).not.toBe('');
  expect(created!.isActive).toBe(true);

  // 편집(이름만 바꾸면 slug는 그대로)
  await page.getByRole('button', { name: `${name} 편집` }).click();
  const editDialog = dialogOf(page, '카테고리 편집');
  await editDialog.getByRole('textbox', { name: '이름' }).fill(renamed);
  await editDialog.getByRole('button', { name: '저장' }).click();
  await expect(editDialog).toBeHidden({ timeout: FLOW_TIMEOUT_MS });
  await expect(rowOf(page, renamed)).toBeVisible();
  const edited = (await listCategories(api)).find((item) => item.id === created!.id);
  expect(edited).toMatchObject({ name: renamed, slug: created!.slug });

  // 순서: 위로 한 칸 → 서버 순서가 바뀌고, 아래로 되돌려 시드 순서를 그대로 둔다
  await page.getByRole('button', { name: `${renamed} 위로 이동` }).click();
  await expect
    .poll(async () => (await listCategories(api)).map((item) => item.id), {
      timeout: FLOW_TIMEOUT_MS,
    })
    .toEqual([...seedOrder.slice(0, -1), created!.id, seedOrder.at(-1)]);
  await page.getByRole('button', { name: `${renamed} 아래로 이동` }).click();
  await expect
    .poll(async () => (await listCategories(api)).map((item) => item.id), {
      timeout: FLOW_TIMEOUT_MS,
    })
    .toEqual([...seedOrder, created!.id]);

  // 삭제(참조 없음): 확인 한 번
  await page.getByRole('button', { name: `${renamed} 삭제` }).click();
  await dialogOf(page, '카테고리를 삭제할까요?').getByRole('button', { name: '확인' }).click();
  await expect(polite(page).filter({ hasText: '카테고리를 삭제했습니다.' })).toBeVisible({
    timeout: FLOW_TIMEOUT_MS,
  });
  await expect(table(page).getByText(renamed, { exact: true })).toHaveCount(0);
  expect((await listCategories(api)).map((item) => item.id)).toEqual(seedOrder);
});

test('② 글이 있는 카테고리를 비활성으로 바꾸면 공개 칩·Footer·목록·상세·검색에서 빠지고, 다시 켜면 돌아온다', async ({
  page,
  request,
  context,
}) => {
  const api = context.request;
  const name = `FS M318 숨김 ${unique()}`;
  const category = await createCategoryApi(api, { name, slug: `fs-m318-hide-${unique()}` });
  const post = await publishPostIn(api, category.id, 'hide');
  const target: PublicTarget = { category: { name, slug: category.slug }, post };
  await expectPublicVisibility({ page, request }, target, true);
  await openCategories(page);
  const toggle = page.getByRole('switch', { name: `${name} 활성` });
  await expect(toggle).toHaveAttribute('aria-checked', 'true');

  await toggle.click();
  const confirm = dialogOf(page, '카테고리를 비활성으로 바꿀까요?');
  await expect(confirm).toContainText('글 1개가 공개 사이트에서 숨겨집니다. 다시 켜면 돌아옵니다.');
  await confirm.getByRole('button', { name: '확인' }).click();

  await expect(toggle).toHaveAttribute('aria-checked', 'false', { timeout: FLOW_TIMEOUT_MS });
  await expect(polite(page).filter({ hasText: '비활성으로 바꿨습니다.' })).toBeVisible();
  await expectPublicVisibility({ page, request }, target, false);

  // 공개 화면 확인으로 page가 /blog 쪽으로 옮겨졌으므로 관리자 화면으로 돌아와 다시 켠다.
  await openCategories(page);
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'true', { timeout: FLOW_TIMEOUT_MS });
  await expect(polite(page).filter({ hasText: '활성으로 바꿨습니다.' })).toBeVisible();
  await expectPublicVisibility({ page, request }, target, true);
});

test.describe('③ 삭제할 때 글 처리 3가지', () => {
  test('UNSET: 글은 남고 카테고리가 비워진다', async ({ page, context }) => {
    const api = context.request;
    const name = `FS M318 비움 ${unique()}`;
    const category = await createCategoryApi(api, { name, slug: `fs-m318-unset-${unique()}` });
    const post = await publishPostIn(api, category.id, 'unset');
    await openCategories(page);

    const dialog = await pickAction(page, name, '카테고리 없음으로');
    await expect(dialog.getByRole('button', { name: '삭제', exact: true })).toBeEnabled();
    await dialog.getByRole('button', { name: '삭제', exact: true }).click();

    await expect(dialog).toBeHidden({ timeout: FLOW_TIMEOUT_MS });
    await expect(polite(page).filter({ hasText: '카테고리를 삭제했습니다.' })).toBeVisible();
    expect(await postState(api, post.id)).toEqual({ exists: true, categoryId: null });
    expect((await listCategories(api)).some((item) => item.id === category.id)).toBe(false);
  });

  test('MOVE: 글이 고른 카테고리로 옮겨진다', async ({ page, context }) => {
    const api = context.request;
    const name = `FS M318 이동 ${unique()}`;
    const category = await createCategoryApi(api, { name, slug: `fs-m318-move-${unique()}` });
    const post = await publishPostIn(api, category.id, 'move');
    const target = (await listCategories(api)).find((item) => item.name === SEED_NAMES[0])!;
    await openCategories(page);

    const dialog = await pickAction(page, name, '다른 카테고리로 이동');
    const deleteButton = dialog.getByRole('button', { name: '삭제', exact: true });
    await expect(deleteButton).toBeDisabled();
    await dialog
      .getByRole('combobox', { name: '옮길 카테고리' })
      .selectOption({ label: target.name });
    await deleteButton.click();

    await expect(dialog).toBeHidden({ timeout: FLOW_TIMEOUT_MS });
    expect(await postState(api, post.id)).toEqual({ exists: true, categoryId: target.id });
    expect((await listCategories(api)).some((item) => item.id === category.id)).toBe(false);
  });

  test('DELETE_POSTS: 이름을 입력하기 전에는 삭제할 수 없고, 입력하면 글까지 삭제된다', async ({
    page,
    context,
  }) => {
    const api = context.request;
    const name = `FS M318 글삭제 ${unique()}`;
    const category = await createCategoryApi(api, { name, slug: `fs-m318-purge-${unique()}` });
    const post = await publishPostIn(api, category.id, 'purge');
    await openCategories(page);

    const dialog = await pickAction(page, name, '글까지 삭제');
    const deleteButton = dialog.getByRole('button', { name: '삭제', exact: true });
    await expect(dialog.getByText('글 1개가 함께 삭제됩니다. 되돌릴 수 없습니다.')).toBeVisible();
    await expect(deleteButton).toBeDisabled();
    const input = dialog.getByRole('textbox', { name: '확인을 위해 카테고리 이름을 입력하세요' });
    await input.fill(name.toLowerCase());
    await expect(deleteButton).toBeDisabled();
    await input.fill(name);
    await expect(deleteButton).toBeEnabled();
    await deleteButton.click();

    await expect(dialog).toBeHidden({ timeout: FLOW_TIMEOUT_MS });
    expect((await postState(api, post.id)).exists).toBe(false);
    expect((await listCategories(api)).some((item) => item.id === category.id)).toBe(false);
  });
});

test('④ 에디터에서 비활성 카테고리는 "(비활성)"으로 보이고, 고르면 안내가 보인다', async ({
  page,
  context,
}) => {
  const api = context.request;
  const name = `FS M318 에디터 ${unique()}`;
  await createCategoryApi(api, { name, slug: `fs-m318-editor-${unique()}`, isActive: false });
  const list = await api.get(`${API_POSTS}?q=${encodeURIComponent(SEED.draft.title)}`);
  expect(list.status(), '관리자 글 목록').toBe(OK);
  const draftId = (
    (await list.json()) as { items: Array<{ id: number; title: string }> }
  ).items.find((item) => item.title === SEED.draft.title)!.id;

  await page.goto(`/admin/posts/${draftId}`);
  const select = page.getByRole('combobox', { name: '카테고리' });
  await expect(select).toBeVisible({ timeout: FLOW_TIMEOUT_MS });
  await expect(select.getByRole('option', { name: `${name} (비활성)` })).toHaveCount(1);
  await select.selectOption({ label: `${name} (비활성)` });

  const hint = page.getByText(INACTIVE_HINT);
  await expect(hint).toBeVisible();
  const hintId = await hint.getAttribute('id');
  expect(hintId).toBeTruthy();
  expect((await select.getAttribute('aria-describedby'))?.split(/\s+/)).toContain(hintId);
  await select.selectOption({ label: SEED_NAMES[0]! });
  await expect(hint).toHaveCount(0);
});
