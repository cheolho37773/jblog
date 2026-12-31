import AxeBuilder from '@axe-core/playwright';
import {
  expect,
  test,
  type APIRequestContext,
  type BrowserContext,
  type Page,
  type Request,
} from '@playwright/test';
import {
  ACCESS_COOKIE,
  ADMIN_JWT_ACCESS_DUMMY_FIXTURE,
  accessClaims,
  signAccessJwt,
} from './fixtures/admin-auth';
import { ADMIN_LIST_IDS, ADMIN_LIST_ROWS, ADMIN_SEED_PATH } from './fixtures/server';
import { FIXTURE_API_ORIGIN } from './helpers/post';
import { chooseRowMenuItem } from './helpers/post-list-menu';
import { chooseEditorAction, editorMenuButton, expectEditorStates } from './helpers/post-editor';

// M3-12b2 ① 선작성: 즉시 반영 필드(Featured·주소·예약 시각)와 비공개 확인창 (prod 프로젝트, 픽스처 API, 프록시 주소).
// 픽스처 API의 slug·schedule·unpublish 흉내는 계약(본문·409 코드·latest·suggestions·mergeDraft/force 규칙)과 같다
// (test/fixture-server-post-instant.spec.ts가 흉내 자체를 확인한다). 에디터용 글은 테스트마다 시험 도구로 새로 만든다.

const POSTS_PATH = '/admin/posts';
const API_POSTS = '/api/admin/posts';
const CSRF = { 'X-Requested-With': 'jblog' } as const;
const BLOCKING_IMPACTS = ['serious', 'critical'];
const UNPUBLISH_TITLE = '글을 비공개로 바꿀까요?';
const MERGE = '작업본을 본문에 합치고 비공개';
const DISCARD = '작업본을 버리고 비공개';
const VERSION_CONFLICT_ALERT =
  '다른 곳에서 공개본이 바뀌어 최신 값으로 바꿨습니다. 다시 시도해 주세요.';

type SeedState = 'DRAFT' | 'PUBLISHED' | 'SCHEDULED';
interface Detail {
  post: {
    id: number;
    slug: string;
    title: string;
    state: string;
    version: number;
    contentMd: string;
    isFeatured: boolean;
    publishedAt: string | null;
  };
  draft: { draftId: string; version: number; contentMd: string } | null;
}

async function signIn(context: BrowserContext, baseURL: string): Promise<void> {
  const token = signAccessJwt(accessClaims(), ADMIN_JWT_ACCESS_DUMMY_FIXTURE);
  await context.addCookies([
    { name: ACCESS_COOKIE, value: token, url: baseURL, httpOnly: true, sameSite: 'Lax' },
  ]);
}

/** 에디터용 글을 픽스처 서버에 새로 만든다(테스트마다 따로라 병렬 실행에도 겹치지 않는다). */
async function seedPost(
  request: APIRequestContext,
  state: SeedState,
  options: { withDraft?: boolean } = {},
): Promise<Detail> {
  const response = await request.post(`${FIXTURE_API_ORIGIN}${ADMIN_SEED_PATH}`, {
    data: { state, withDraft: options.withDraft ?? false },
  });
  expect(response.status(), '시험 글 만들기').toBe(201);
  return (await response.json()) as Detail;
}

interface ApiCall {
  method: string;
  path: string;
  body: Record<string, unknown> | undefined;
}

/** 페이지가 보낸 관리자 글 API 요청을 모은다(요청 순서 그대로). */
function recordAdminApi(page: Page): ApiCall[] {
  const calls: ApiCall[] = [];
  page.on('request', (request: Request) => {
    const url = new URL(request.url());
    if (!url.pathname.startsWith(API_POSTS)) return;
    const raw = request.postData();
    calls.push({
      method: request.method(),
      path: url.pathname,
      body: raw ? (JSON.parse(raw) as Record<string, unknown>) : undefined,
    });
  });
  return calls;
}

const callsTo = (calls: ApiCall[], method: string, path: string) =>
  calls.filter((call) => call.method === method && call.path === path);

async function getDetail(context: BrowserContext, baseURL: string, id: number): Promise<Detail> {
  const response = await context.request.get(`${baseURL}${API_POSTS}/${id}`);
  expect(response.status(), '글 상세').toBe(200);
  return (await response.json()) as Detail;
}

const sourceEditor = (page: Page) => page.locator('.cm-content');
const panel = (page: Page) => page.getByRole('complementary', { name: '발행 설정' });
const featuredBox = (page: Page) => page.getByRole('switch', { name: 'Featured', exact: true });
const dialogNamed = (page: Page, name: string) => page.getByRole('dialog', { name });

async function openEditor(page: Page, id: number) {
  await page.goto(`${POSTS_PATH}/${id}`);
  await expect(sourceEditor(page)).toBeVisible();
}

async function appendToSource(page: Page, text: string) {
  await sourceEditor(page).click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.insertText(text);
}

async function blockingViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  return violations
    .filter((violation) => BLOCKING_IMPACTS.includes(violation.impact ?? ''))
    .map((violation) => violation.id);
}

async function chooseUnpublish(page: Page, choice: 'merge' | 'discard') {
  await chooseEditorAction(page, '비공개로 전환');
  const dialog = dialogNamed(page, UNPUBLISH_TITLE);
  await dialog.getByRole('radio', { name: choice === 'merge' ? MERGE : DISCARD }).check();
  await dialog.getByRole('button', { name: '비공개로 전환' }).click();
}

test.describe('즉시 반영 필드와 비공개 확인창', () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await signIn(context, baseURL!);
  });

  test('Featured: 체크하면 PATCH .../featured가 나가고 서버의 공개본만 바뀐다(작업본·편집 그대로), 성공 안내가 보인다', async ({
    page,
    context,
    request,
    baseURL,
  }) => {
    const seeded = await seedPost(request, 'PUBLISHED', { withDraft: true });
    const id = seeded.post.id;
    const calls = recordAdminApi(page);
    await openEditor(page, id);
    await expect(page.getByText('다른 글의 Featured는 해제됩니다.')).toBeVisible();

    await featuredBox(page).click();

    await expect(featuredBox(page)).toBeChecked();
    await expect(page.getByText('Featured를 바꿨습니다.')).toBeVisible();
    const [patch] = callsTo(calls, 'PATCH', `${API_POSTS}/${id}/featured`);
    expect(patch!.body).toEqual({ expectedVersion: seeded.post.version, isFeatured: true });
    const after = await getDetail(context, baseURL!, id);
    expect(after.post).toMatchObject({ isFeatured: true, version: seeded.post.version + 1 });
    expect(after.draft).toEqual(seeded.draft);
    expect(callsTo(calls, 'PUT', `${API_POSTS}/${id}/draft`)).toHaveLength(0);
  });

  test('Featured VERSION_CONFLICT: 다른 곳이 먼저 공개본을 바꾸면 최신 값으로 맞추고 안내하며 다시 보내지 않는다', async ({
    page,
    context,
    request,
    baseURL,
  }) => {
    const seeded = await seedPost(request, 'PUBLISHED');
    const id = seeded.post.id;
    const calls = recordAdminApi(page);
    await openEditor(page, id);
    const other = await context.request.patch(`${baseURL}${API_POSTS}/${id}/featured`, {
      headers: CSRF,
      data: { expectedVersion: seeded.post.version, isFeatured: true },
    });
    expect(other.status()).toBe(200);

    await featuredBox(page).click();

    await expect(page.getByRole('alert').filter({ hasText: VERSION_CONFLICT_ALERT })).toBeVisible();
    await expect(featuredBox(page)).toBeChecked();
    await page.waitForTimeout(500);
    expect(callsTo(calls, 'PATCH', `${API_POSTS}/${id}/featured`)).toHaveLength(1);
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('주소 변경: 예약된 주소는 제안을 보이고(누르면 채우기만), 제안 주소로 [변경]하면 성공한다', async ({
    page,
    context,
    request,
    baseURL,
  }) => {
    const mine = await seedPost(request, 'PUBLISHED');
    const other = await seedPost(request, 'PUBLISHED');
    const id = mine.post.id;
    const calls = recordAdminApi(page);
    await openEditor(page, id);
    await expect(panel(page).getByText(`/blog/${mine.post.slug}`)).toBeVisible();

    await page.getByRole('button', { name: '주소 변경' }).click();
    const dialog = dialogNamed(page, '주소 변경');
    await expect(
      dialog.getByText('이전 주소는 새 주소로 이동합니다. 사용한 주소는 다시 쓸 수 없습니다.'),
    ).toBeVisible();
    const input = dialog.getByRole('textbox', { name: '새 주소' });
    await expect(input).toHaveValue(mine.post.slug);
    await expect(input).toBeFocused();
    await expect(dialog.getByRole('button', { name: '변경' })).toBeDisabled();

    await input.fill('Bad Slug');
    await expect(dialog.getByText('영문 소문자, 숫자, -만 쓸 수 있습니다.')).toBeVisible();
    await expect(dialog.getByRole('button', { name: '변경' })).toBeDisabled();

    await input.fill(other.post.slug);
    await dialog.getByRole('button', { name: '변경' }).click();
    await expect(dialog.getByRole('alert')).toContainText('이미 쓰였거나 예약된 주소입니다.');
    const suggestion = `${other.post.slug}-2`;
    await dialog.getByRole('button', { name: suggestion, exact: true }).click();
    await page.waitForTimeout(300);
    expect(callsTo(calls, 'POST', `${API_POSTS}/${id}/slug`)).toHaveLength(1);
    await expect(input).toHaveValue(suggestion);

    await dialog.getByRole('button', { name: '변경' }).click();

    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(panel(page).getByText(`/blog/${suggestion}`)).toBeVisible();
    await expect(page.getByText('주소를 바꿨습니다.')).toBeVisible();
    await expect(page.getByRole('button', { name: '주소 변경' })).toBeFocused();
    const slugCalls = callsTo(calls, 'POST', `${API_POSTS}/${id}/slug`);
    expect(slugCalls).toHaveLength(2);
    expect(slugCalls[1]!.body).toEqual({ expectedVersion: mine.post.version, slug: suggestion });
    const after = await getDetail(context, baseURL!, id);
    expect(after.post).toMatchObject({ slug: suggestion, version: mine.post.version + 1 });
  });

  test('예약 변경: 예약 글에만 버튼이 있고, 미래 시각을 고르면 POST .../schedule로 서버의 예약 시각이 바뀐다', async ({
    page,
    context,
    request,
    baseURL,
  }) => {
    const scheduled = await seedPost(request, 'SCHEDULED');
    const published = await seedPost(request, 'PUBLISHED');
    const id = scheduled.post.id;
    const calls = recordAdminApi(page);
    await openEditor(page, published.post.id);
    await expect(page.getByRole('button', { name: '예약 변경' })).toHaveCount(0);
    await openEditor(page, id);

    await page.getByRole('button', { name: '예약 변경' }).click();
    const dialog = dialogNamed(page, '예약 시각 변경');
    const input = dialog.getByLabel('예약 시각');
    await expect(input).toBeFocused();
    await input.fill('2020-01-01T09:00');
    await expect(dialog.getByText('지금보다 뒤의 시각을 고르세요.')).toBeVisible();
    await expect(dialog.getByRole('button', { name: '변경' })).toBeDisabled();
    await input.fill('2030-05-05T10:00');
    const expected = await page.evaluate(() => new Date('2030-05-05T10:00').toISOString());
    await dialog.getByRole('button', { name: '변경' }).click();

    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByText('예약 시각을 바꿨습니다.')).toBeVisible();
    const [call] = callsTo(calls, 'POST', `${API_POSTS}/${id}/schedule`);
    expect(call!.body).toEqual({ expectedVersion: scheduled.post.version, publishedAt: expected });
    const after = await getDetail(context, baseURL!, id);
    expect(after.post).toMatchObject({
      publishedAt: expected,
      version: scheduled.post.version + 1,
    });
  });

  test('비공개(작업본 없음): 확인창 → { expectedVersion } → 에디터가 초안 모드(주소 입력 칸)로 바뀐다', async ({
    page,
    context,
    request,
    baseURL,
  }) => {
    const seeded = await seedPost(request, 'PUBLISHED');
    const id = seeded.post.id;
    const calls = recordAdminApi(page);
    await openEditor(page, id);

    await chooseEditorAction(page, '비공개로 전환');
    const dialog = dialogNamed(page, UNPUBLISH_TITLE);
    await expect(dialog.getByText('공개 사이트에서 내려가고 초안이 됩니다.')).toBeVisible();
    await dialog.getByRole('button', { name: '확인' }).click();

    await expect(page.getByRole('textbox', { name: '주소(slug)' })).toBeVisible();
    await expect(editorMenuButton(page)).toHaveCount(0);
    await expectEditorStates(page, ['초안']);
    await expect(page.getByText('글을 비공개로 바꿨습니다.')).toBeVisible();
    const [call] = callsTo(calls, 'POST', `${API_POSTS}/${id}/unpublish`);
    expect(call!.body).toEqual({ expectedVersion: seeded.post.version });
    expect((await getDetail(context, baseURL!, id)).post.state).toBe('DRAFT');
  });

  test('비공개(합침): 편집을 먼저 작업본에 저장한 뒤 mergeDraft로 보내고, 초안 본문에 편집이 남는다', async ({
    page,
    context,
    request,
    baseURL,
  }) => {
    const seeded = await seedPost(request, 'PUBLISHED', { withDraft: true });
    const id = seeded.post.id;
    const calls = recordAdminApi(page);
    await openEditor(page, id);
    await appendToSource(page, ' M312B2-MERGE');

    await expect(editorMenuButton(page)).toBeEnabled();
    await chooseUnpublish(page, 'merge');

    await expect(page.getByRole('textbox', { name: '주소(slug)' })).toBeVisible();
    await expect(sourceEditor(page)).toContainText('M312B2-MERGE');
    const sequence = calls
      .filter((call) => call.method !== 'GET')
      .map((call) => `${call.method} ${call.path}`);
    expect(sequence).toEqual([`PUT ${API_POSTS}/${id}/draft`, `POST ${API_POSTS}/${id}/unpublish`]);
    const [put] = callsTo(calls, 'PUT', `${API_POSTS}/${id}/draft`);
    const [unpublish] = callsTo(calls, 'POST', `${API_POSTS}/${id}/unpublish`);
    expect(unpublish!.body).toEqual({
      expectedVersion: seeded.post.version,
      mergeDraft: true,
      draftId: seeded.draft!.draftId,
      expectedDraftVersion: (put!.body as { expectedVersion: number }).expectedVersion + 1,
    });
    const after = await getDetail(context, baseURL!, id);
    expect(after.post.state).toBe('DRAFT');
    expect(after.post.contentMd).toContain('M312B2-MERGE');
    expect(after.draft).toBeNull();
  });

  test('비공개(버림): 저장 없이 mergeDraft:false로 보내고, 초안 본문은 마지막 공개본이다', async ({
    page,
    context,
    request,
    baseURL,
  }) => {
    const seeded = await seedPost(request, 'PUBLISHED', { withDraft: true });
    const id = seeded.post.id;
    const calls = recordAdminApi(page);
    await openEditor(page, id);
    await appendToSource(page, ' M312B2-DISCARD');

    await chooseUnpublish(page, 'discard');

    await expect(page.getByRole('textbox', { name: '주소(slug)' })).toBeVisible();
    await expect(sourceEditor(page)).not.toContainText('M312B2-DISCARD');
    await expect(sourceEditor(page)).not.toContainText('작업본에만 있는 문단입니다.');
    expect(callsTo(calls, 'PUT', `${API_POSTS}/${id}/draft`)).toHaveLength(0);
    const [unpublish] = callsTo(calls, 'POST', `${API_POSTS}/${id}/unpublish`);
    expect(unpublish!.body).toEqual({
      expectedVersion: seeded.post.version,
      mergeDraft: false,
      draftId: seeded.draft!.draftId,
      expectedDraftVersion: seeded.draft!.version,
    });
    const after = await getDetail(context, baseURL!, id);
    expect(after.post).toMatchObject({ state: 'DRAFT', contentMd: seeded.post.contentMd });
  });

  test('비공개 확인창에서 고르기 전에는 [비공개로 전환]이 비활성이고, 취소하면 요청이 없다', async ({
    page,
    request,
  }) => {
    const seeded = await seedPost(request, 'PUBLISHED', { withDraft: true });
    const calls = recordAdminApi(page);
    await openEditor(page, seeded.post.id);

    await chooseEditorAction(page, '비공개로 전환');
    const dialog = dialogNamed(page, UNPUBLISH_TITLE);
    const group = dialog.getByRole('radiogroup', { name: '작업본 처리' });
    await expect(group.getByRole('radio')).toHaveCount(2);
    await expect(group.getByRole('radio', { checked: true })).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: '비공개로 전환' })).toBeDisabled();
    await dialog.getByRole('button', { name: '취소' }).click();

    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(editorMenuButton(page)).toBeFocused();
    expect(calls.filter((call) => call.method !== 'GET')).toEqual([]);
  });

  test('합침이 거부되면(DRAFT_BASE_OUTDATED) 비공개용 강제 확인창 → [그래도 비공개]가 force·confirmedPostVersion으로 다시 보낸다', async ({
    page,
    context,
    request,
    baseURL,
  }) => {
    const seeded = await seedPost(request, 'PUBLISHED', { withDraft: true });
    const id = seeded.post.id;
    const calls = recordAdminApi(page);
    await openEditor(page, id);
    // 직접 Featured를 바꾸면 공개본 version이 작업본 기준보다 새로워져 서버가 합침을 거부한다.
    await featuredBox(page).click();
    await expect(page.getByText('Featured를 바꿨습니다.')).toBeVisible();

    await chooseUnpublish(page, 'merge');

    const force = dialogNamed(page, '공개본이 바뀌었습니다');
    await expect(
      force.getByText(
        '작업본을 만든 뒤 공개된 글이 바뀌었습니다. 비공개로 바꾸면 아래 공개본 대신 내 작업본이 초안 본문이 됩니다.',
      ),
    ).toBeVisible();
    await expect(force.getByRole('button', { name: '그래도 비공개' })).toBeVisible();
    await expect(force.getByRole('button', { name: '그래도 발행' })).toHaveCount(0);
    expect(callsTo(calls, 'POST', `${API_POSTS}/${id}/unpublish`)).toHaveLength(1);

    await force.getByRole('button', { name: '그래도 비공개' }).click();

    await expect(page.getByRole('textbox', { name: '주소(slug)' })).toBeVisible();
    const unpublishCalls = callsTo(calls, 'POST', `${API_POSTS}/${id}/unpublish`);
    expect(unpublishCalls).toHaveLength(2);
    expect(unpublishCalls[1]!.body).toMatchObject({
      mergeDraft: true,
      force: true,
      confirmedPostVersion: seeded.post.version + 1,
    });
    expect((await getDetail(context, baseURL!, id)).post.state).toBe('DRAFT');
  });

  test('비공개 중 다른 곳이 작업본을 폐기하고 새로 만들면(DRAFT_REPLACED) 충돌 확인창이 뜨고, 버림 흐름이므로 [내 버전 적용]이 없다', async ({
    page,
    context,
    request,
    baseURL,
  }) => {
    const seeded = await seedPost(request, 'PUBLISHED', { withDraft: true });
    const id = seeded.post.id;
    const calls = recordAdminApi(page);
    await openEditor(page, id);
    const discarded = await context.request.delete(
      `${baseURL}${API_POSTS}/${id}/draft?draftId=${seeded.draft!.draftId}&expectedVersion=${seeded.draft!.version}`,
      { headers: CSRF },
    );
    expect(discarded.status()).toBe(200);
    // 폐기만 하면 서버에는 작업본이 없어 400이 되므로, 새 작업본을 만들어 draftId가 바뀐 상황(DRAFT_REPLACED)을 만든다.
    const recreated = await context.request.put(`${baseURL}${API_POSTS}/${id}/draft`, {
      headers: CSRF,
      data: {
        title: '다른 곳에서 새로 만든 작업본',
        contentMd: '새 작업본 본문',
        expectedPostVersion: seeded.post.version,
      },
    });
    expect(recreated.status()).toBe(200);

    await chooseUnpublish(page, 'discard');

    const dialog = dialogNamed(page, '작업본이 새로 만들어졌습니다');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: '내 버전 적용' })).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: '서버 버전 불러오기' })).toBeVisible();
    await page.waitForTimeout(500);
    expect(callsTo(calls, 'POST', `${API_POSTS}/${id}/unpublish`)).toHaveLength(1);
  });

  test('접근성(axe): 주소 변경·예약 시각 변경·비공개 확인창을 열어도 serious·critical 위반이 없다', async ({
    page,
    request,
  }) => {
    const published = await seedPost(request, 'PUBLISHED', { withDraft: true });
    const scheduled = await seedPost(request, 'SCHEDULED');

    await openEditor(page, published.post.id);
    await page.getByRole('button', { name: '주소 변경' }).click();
    await expect(dialogNamed(page, '주소 변경')).toBeVisible();
    expect(await blockingViolations(page)).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await chooseEditorAction(page, '비공개로 전환');
    await expect(dialogNamed(page, UNPUBLISH_TITLE)).toBeVisible();
    expect(await blockingViolations(page)).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await openEditor(page, scheduled.post.id);
    await page.getByRole('button', { name: '예약 변경' }).click();
    await expect(dialogNamed(page, '예약 시각 변경')).toBeVisible();
    expect(await blockingViolations(page)).toEqual([]);
  });
});

test.describe('글 목록 비공개', () => {
  const editing = ADMIN_LIST_ROWS.find((row) => row.id === ADMIN_LIST_IDS.editing)!;

  test.beforeEach(async ({ context, baseURL }) => {
    await signIn(context, baseURL!);
  });

  const rowOf = (page: Page) =>
    page
      .getByRole('row')
      .filter({ has: page.getByRole('link', { name: editing.title, exact: true }) });

  test('작업본 있는 행도 [비공개]가 있고, 상세 조회 뒤 선택 확인창에서 합침·버림 요청 본문이 나간다', async ({
    page,
  }) => {
    const calls = recordAdminApi(page);
    await page.goto(POSTS_PATH);
    await expect(rowOf(page)).toBeVisible();
    const unpublishPath = `${API_POSTS}/${editing.id}/unpublish`;

    await chooseRowMenuItem(page, editing.title, '비공개로 전환');
    const dialog = dialogNamed(page, UNPUBLISH_TITLE);
    await expect(dialog.getByRole('button', { name: '비공개로 전환' })).toBeDisabled();
    expect(callsTo(calls, 'GET', `${API_POSTS}/${editing.id}`)).toHaveLength(1);
    await dialog.getByRole('radio', { name: MERGE }).check();
    await dialog.getByRole('button', { name: '비공개로 전환' }).click();
    await expect.poll(() => callsTo(calls, 'POST', unpublishPath).length).toBe(1);

    await chooseRowMenuItem(page, editing.title, '비공개로 전환');
    await dialogNamed(page, UNPUBLISH_TITLE).getByRole('radio', { name: DISCARD }).check();
    await dialogNamed(page, UNPUBLISH_TITLE).getByRole('button', { name: '비공개로 전환' }).click();
    await expect.poll(() => callsTo(calls, 'POST', unpublishPath).length).toBe(2);

    const [merge, discard] = callsTo(calls, 'POST', unpublishPath);
    expect(merge!.body).toMatchObject({
      expectedVersion: editing.version,
      mergeDraft: true,
      expectedDraftVersion: 1,
    });
    expect(typeof merge!.body!.draftId).toBe('string');
    expect(discard!.body).toMatchObject({
      expectedVersion: editing.version,
      mergeDraft: false,
      draftId: merge!.body!.draftId,
    });
    expect(calls.filter((call) => call.method === 'PUT')).toEqual([]);
  });

  test('선택 확인창을 취소하면 비공개 요청이 없다', async ({ page }) => {
    const calls = recordAdminApi(page);
    await page.goto(POSTS_PATH);

    await chooseRowMenuItem(page, editing.title, '비공개로 전환');
    await dialogNamed(page, UNPUBLISH_TITLE).getByRole('button', { name: '취소' }).click();

    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(calls.filter((call) => call.method !== 'GET')).toEqual([]);
  });
});
