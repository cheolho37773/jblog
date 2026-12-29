import AxeBuilder from '@axe-core/playwright';
import {
  expect,
  test,
  type APIRequestContext,
  type BrowserContext,
  type Locator,
  type Page,
  type Request,
} from '@playwright/test';
import {
  ACCESS_COOKIE,
  ADMIN_JWT_ACCESS_DUMMY_FIXTURE,
  accessClaims,
  signAccessJwt,
} from './fixtures/admin-auth';
import { ADMIN_SEED_PATH } from './fixtures/server';
import { FIXTURE_API_ORIGIN } from './helpers/post';
import { chooseEditorAction, expectEditorStates } from './helpers/post-editor';

// M3-12b1 ① 선작성: 에디터 저장 충돌 확인창 (prod 프로젝트, 픽스처 API, 프록시 주소).
// 픽스처 API의 관리자 글 흉내는 충돌 409에 계약대로 `latest`(그 시점 AdminPostDetail)를 싣는다.
// 충돌은 같은 브라우저 컨텍스트의 새 page(두 번째 탭)에서 같은 글을 저장하는 실제 흐름으로 만든다.
// "공개본만 바뀐" 상황(POST_CHANGED·DRAFT_BASE_OUTDATED)은 테스트가 API(PATCH .../featured: Post.version+1, 작업본 유지)로 직접 만든다.

const POSTS_PATH = '/admin/posts';
const API_POSTS = '/api/admin/posts';
const SAVED_PATTERN = /저장됨 · \d{2}:\d{2}/;
const BACKUP_NOTICE = '저장되지 않은 내용이 있습니다';
const CSRF = { 'X-Requested-With': 'jblog' } as const;
const BLOCKING_IMPACTS = ['serious', 'critical'];

const TITLE = {
  VERSION_CONFLICT: '다른 곳에서 먼저 저장했습니다',
  DRAFT_REPLACED: '작업본이 새로 만들어졌습니다',
  DRAFT_EXISTS: '이미 작업본이 있습니다',
  POST_CHANGED: '공개본이 바뀌었습니다',
  FORCE: '공개본이 바뀌었습니다',
  CONFIRM: '내 버전으로 덮어쓸까요?',
} as const;
const LATER_ALERT = '저장 충돌을 해결해야 저장할 수 있습니다.';
const RETRIED_ALERT = '그사이 공개본이 또 바뀌었습니다. 다시 확인해 주세요.';

type SeedState = 'DRAFT' | 'PUBLISHED' | 'SCHEDULED';
interface SeededPost {
  post: { id: number; title: string; version: number; contentMd: string };
  draft: { draftId: string; version: number; contentMd: string } | null;
}

async function signIn(context: BrowserContext, baseURL: string): Promise<string> {
  const token = signAccessJwt(accessClaims(), ADMIN_JWT_ACCESS_DUMMY_FIXTURE);
  await context.addCookies([
    { name: ACCESS_COOKIE, value: token, url: baseURL, httpOnly: true, sameSite: 'Lax' },
  ]);
  return token;
}

/** 에디터용 글을 픽스처 서버에 새로 만든다(테스트마다 따로라 병렬 실행에도 겹치지 않는다). */
async function seedPost(
  request: APIRequestContext,
  state: SeedState,
  options: { withDraft?: boolean } = {},
): Promise<SeededPost> {
  const response = await request.post(`${FIXTURE_API_ORIGIN}${ADMIN_SEED_PATH}`, {
    data: { state, withDraft: options.withDraft ?? false },
  });
  expect(response.status(), '시험 글 만들기').toBe(201);
  return (await response.json()) as SeededPost;
}

interface ApiCall {
  method: string;
  path: string;
  query: URLSearchParams;
  body: Record<string, unknown> | undefined;
}

/** 페이지가 보낸 관리자 글 API 요청을 모은다. */
function recordAdminApi(page: Page): ApiCall[] {
  const calls: ApiCall[] = [];
  page.on('request', (request: Request) => {
    const url = new URL(request.url());
    if (!url.pathname.startsWith(API_POSTS)) return;
    const raw = request.postData();
    calls.push({
      method: request.method(),
      path: url.pathname,
      query: url.searchParams,
      body: raw ? (JSON.parse(raw) as Record<string, unknown>) : undefined,
    });
  });
  return calls;
}

const callsTo = (calls: ApiCall[], method: string, path: string) =>
  calls.filter((call) => call.method === method && call.path === path);

const sourceEditor = (page: Page) => page.locator('.cm-content');
const titleBox = (page: Page) => page.getByRole('textbox', { name: '제목', exact: true });

async function appendToSource(page: Page, text: string) {
  await sourceEditor(page).click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.insertText(text);
}

async function openEditor(page: Page, id: number) {
  await page.goto(`${POSTS_PATH}/${id}`);
  await expect(sourceEditor(page)).toBeVisible();
}

const saveButton = (page: Page) => page.getByRole('button', { name: '임시저장' });
const dialogNamed = (page: Page, name: string) => page.getByRole('dialog', { name });
const compareRegion = (dialog: Locator) => dialog.getByRole('region', { name: '변경 비교' });

/** 탭 B가 하는 저장: 제목을 바꾸고 [임시저장]을 눌러 서버가 200으로 받을 때까지 기다린다. */
async function saveFromOtherTab(other: Page, id: number, title: string) {
  await openEditor(other, id);
  await titleBox(other).fill(title);
  const saved = other.waitForResponse(
    (response) =>
      ['PATCH', 'PUT'].includes(response.request().method()) &&
      new URL(response.url()).pathname.startsWith(`${API_POSTS}/${id}`) &&
      response.status() === 200,
  );
  await saveButton(other).click();
  await saved;
}

/** 내 탭(A)의 편집: 제목을 바꾸고 본문 끝에 표지를 붙인다. */
async function editInThisTab(page: Page, title: string, marker: string) {
  await titleBox(page).fill(title);
  await appendToSource(page, marker);
}

async function getDetail(context: BrowserContext, baseURL: string, id: number) {
  const response = await context.request.get(`${baseURL}${API_POSTS}/${id}`);
  expect(response.status(), '글 상세').toBe(200);
  return (await response.json()) as SeededPost;
}

/** 공개본만 바꾼다(Post.version+1, 작업본 유지). 화면(즉시 반영 필드)은 M3-12b2라 API로 직접 부른다. */
async function changePublicVersion(
  context: BrowserContext,
  baseURL: string,
  change: { id: number; expectedVersion: number; isFeatured: boolean },
) {
  const { id, ...featuredBody } = change;
  const response = await context.request.patch(`${baseURL}${API_POSTS}/${id}/featured`, {
    headers: CSRF,
    data: featuredBody,
  });
  expect(response.status(), '공개본 변경(featured)').toBe(200);
  return (await response.json()) as SeededPost;
}

async function blockingViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  return violations
    .filter((violation) => BLOCKING_IMPACTS.includes(violation.impact ?? ''))
    .map((violation) => violation.id);
}

/** 수정사항 발행에 확인창이 있으면 [확인]을 누른다(충돌·강제 발행 확인창에는 [확인]이 없다). */
async function confirmIfAsked(page: Page) {
  const confirm = page.getByRole('dialog').getByRole('button', { name: '확인', exact: true });
  await confirm.click({ timeout: 1_500 }).catch(() => undefined);
}

test.describe('에디터 저장 충돌 확인창', () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await signIn(context, baseURL!);
  });

  test('초안 VERSION_CONFLICT: 다른 탭이 먼저 저장하면 확인창(제목·설명·변경 비교)이 열리고 첫 버튼에 포커스가 가며 자동저장이 멈춘다', async ({
    page,
    context,
    request,
  }) => {
    const seeded = await seedPost(request, 'DRAFT');
    const id = seeded.post.id;
    const calls = recordAdminApi(page);
    await page.clock.install();
    await openEditor(page, id);
    await saveFromOtherTab(await context.newPage(), id, '탭 B가 먼저 저장한 제목');

    await editInThisTab(page, '탭 A의 제목', ' A-마커');
    await saveButton(page).click();

    const dialog = dialogNamed(page, TITLE.VERSION_CONFLICT);
    await expect(dialog).toBeVisible();
    await expect(
      dialog.getByText('이 글이 다른 탭이나 기기에서 저장되었습니다. 어느 내용을 쓸지 고르세요.'),
    ).toBeVisible();
    const region = compareRegion(dialog);
    await expect(region).toContainText('탭 B가 먼저 저장한 제목');
    await expect(region).toContainText('탭 A의 제목');
    await expect(region.locator('pre')).toContainText('- 픽스처 에디터 본문입니다.');
    await expect(region.locator('pre')).toContainText('+ 픽스처 에디터 본문입니다. A-마커');
    await expect(dialog.getByRole('button', { name: '서버 버전 불러오기' })).toBeFocused();
    await expect(dialog.getByRole('button', { name: '내 버전 적용' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: '나중에' })).toBeVisible();

    await page.clock.runFor(120_000);
    expect(callsTo(calls, 'PATCH', `${API_POSTS}/${id}`)).toHaveLength(1);
  });

  test('충돌 직후 내 편집이 로컬 백업(draft:<id>)에 즉시 기록된다(2초 debounce를 기다리지 않음)', async ({
    page,
    context,
    request,
  }) => {
    const seeded = await seedPost(request, 'DRAFT');
    const id = seeded.post.id;
    await page.clock.install();
    await openEditor(page, id);
    await saveFromOtherTab(await context.newPage(), id, '탭 B 제목');
    await editInThisTab(page, '백업될 내 제목', ' 백업-마커');
    await saveButton(page).click();

    await expect(dialogNamed(page, TITLE.VERSION_CONFLICT)).toBeVisible();

    const stored = await page.evaluate((key) => window.localStorage.getItem(key), `draft:${id}`);
    expect(stored).not.toBeNull();
    expect(JSON.parse(stored!).fields).toMatchObject({ title: '백업될 내 제목' });
    expect(JSON.parse(stored!).fields.contentMd).toContain('백업-마커');
  });

  test('[서버 버전 불러오기] → 서버(탭 B) 내용이 보이고 복원 안내가 뜨며 [복원]으로 내 편집을 되살린다', async ({
    page,
    context,
    request,
  }) => {
    const seeded = await seedPost(request, 'DRAFT');
    const id = seeded.post.id;
    await openEditor(page, id);
    await saveFromOtherTab(await context.newPage(), id, '탭 B 제목');
    await editInThisTab(page, '탭 A 제목', ' A-마커');
    await saveButton(page).click();

    await dialogNamed(page, TITLE.VERSION_CONFLICT)
      .getByRole('button', { name: '서버 버전 불러오기' })
      .click();

    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(titleBox(page)).toHaveValue('탭 B 제목');
    await expect(sourceEditor(page)).not.toContainText('A-마커');
    await expect(page.getByText(BACKUP_NOTICE)).toBeVisible();

    await page.getByRole('button', { name: '복원' }).click();

    await expect(titleBox(page)).toHaveValue('탭 A 제목');
    await expect(sourceEditor(page)).toContainText('A-마커');
  });

  test('[내 버전 적용] → 확인 단계 → 확인하면 최신 version으로 PATCH 해 저장되고, 취소하면 요청 없이 확인창으로 돌아간다', async ({
    page,
    context,
    request,
    baseURL,
  }) => {
    const seeded = await seedPost(request, 'DRAFT');
    const id = seeded.post.id;
    const calls = recordAdminApi(page);
    await openEditor(page, id);
    await saveFromOtherTab(await context.newPage(), id, '탭 B 제목');
    await editInThisTab(page, '탭 A 제목', ' A-마커');
    await saveButton(page).click();
    const dialog = dialogNamed(page, TITLE.VERSION_CONFLICT);
    await dialog.getByRole('button', { name: '내 버전 적용' }).click();

    const confirm = dialogNamed(page, TITLE.CONFIRM);
    await expect(confirm.getByText('서버의 변경 내용이 내 버전으로 바뀝니다.')).toBeVisible();
    await confirm.getByRole('button', { name: '취소' }).click();

    await expect(confirm).toHaveCount(0);
    await expect(dialog).toBeVisible();
    expect(callsTo(calls, 'PATCH', `${API_POSTS}/${id}`)).toHaveLength(1);

    await dialog.getByRole('button', { name: '내 버전 적용' }).click();
    await dialogNamed(page, TITLE.CONFIRM).getByRole('button', { name: '확인' }).click();

    await expect.poll(() => callsTo(calls, 'PATCH', `${API_POSTS}/${id}`).length).toBe(2);
    expect(callsTo(calls, 'PATCH', `${API_POSTS}/${id}`)[1]!.body).toMatchObject({
      title: '탭 A 제목',
      expectedVersion: seeded.post.version + 1,
    });
    await expect(page.getByText(SAVED_PATTERN)).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const stored = await getDetail(context, baseURL!, id);
    expect(stored.post.title).toBe('탭 A 제목');
    expect(stored.post.contentMd).toContain('A-마커');
  });

  test('[나중에]·Esc → 안내 + [충돌 다시 보기]로 다시 열리고 그동안 저장 요청이 없으며, 포커스가 문서 밖(body)으로 빠지지 않는다', async ({
    page,
    context,
    request,
  }) => {
    const seeded = await seedPost(request, 'DRAFT');
    const id = seeded.post.id;
    const calls = recordAdminApi(page);
    await page.clock.install();
    await openEditor(page, id);
    await saveFromOtherTab(await context.newPage(), id, '탭 B 제목');
    await editInThisTab(page, '탭 A 제목', ' A-마커');
    await saveButton(page).click();
    const dialog = dialogNamed(page, TITLE.VERSION_CONFLICT);
    await expect(dialog).toBeVisible();

    await page.keyboard.press('Escape');

    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('alert').filter({ hasText: LATER_ALERT })).toBeVisible();
    const bodyFocused = await page.evaluate(() => document.activeElement === document.body);
    expect(bodyFocused).toBe(false);
    await page.clock.runFor(120_000);
    await saveButton(page).click();
    expect(callsTo(calls, 'PATCH', `${API_POSTS}/${id}`)).toHaveLength(1);

    await page.getByRole('button', { name: '충돌 다시 보기' }).click();
    await expect(dialog).toBeVisible();

    await dialog.getByRole('button', { name: '나중에' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('button', { name: '충돌 다시 보기' })).toBeVisible();
    expect(callsTo(calls, 'PATCH', `${API_POSTS}/${id}`)).toHaveLength(1);
  });

  test('DRAFT_EXISTS: 다른 탭이 작업본을 먼저 만들면 확인창이 뜨고, [내 버전 적용]은 그 작업본의 draftId·version으로 PUT 한다', async ({
    page,
    context,
    request,
    baseURL,
  }) => {
    const seeded = await seedPost(request, 'PUBLISHED');
    const id = seeded.post.id;
    const calls = recordAdminApi(page);
    await openEditor(page, id);
    await saveFromOtherTab(await context.newPage(), id, '탭 B 작업본 제목');
    const created = await getDetail(context, baseURL!, id);
    await editInThisTab(page, '탭 A 작업본 제목', ' A-마커');
    await saveButton(page).click();

    const dialog = dialogNamed(page, TITLE.DRAFT_EXISTS);
    await expect(dialog.getByText('다른 곳에서 이 글의 작업본을 먼저 만들었습니다.')).toBeVisible();
    await expect(compareRegion(dialog)).toContainText('탭 B 작업본 제목');
    await dialog.getByRole('button', { name: '내 버전 적용' }).click();
    await dialogNamed(page, TITLE.CONFIRM).getByRole('button', { name: '확인' }).click();

    await expect.poll(() => callsTo(calls, 'PUT', `${API_POSTS}/${id}/draft`).length).toBe(2);
    expect(callsTo(calls, 'PUT', `${API_POSTS}/${id}/draft`)[1]!.body).toMatchObject({
      draftId: created.draft!.draftId,
      expectedVersion: created.draft!.version,
      title: '탭 A 작업본 제목',
    });
    await expect(page.getByText(SAVED_PATTERN)).toBeVisible();
    expect((await getDetail(context, baseURL!, id)).draft).toMatchObject({
      title: '탭 A 작업본 제목',
    });
  });

  test('POST_CHANGED: 편집 시작 뒤 공개본이 바뀌면 확인창이 뜨고, [내 버전 적용]은 최신 공개본 version(expectedPostVersion)으로 PUT 한다', async ({
    page,
    context,
    request,
    baseURL,
  }) => {
    const seeded = await seedPost(request, 'PUBLISHED');
    const id = seeded.post.id;
    const calls = recordAdminApi(page);
    await openEditor(page, id);
    await changePublicVersion(context, baseURL!, {
      id,
      expectedVersion: seeded.post.version,
      isFeatured: true,
    });
    await editInThisTab(page, '내 작업본 제목', ' A-마커');
    await saveButton(page).click();

    const dialog = dialogNamed(page, TITLE.POST_CHANGED);
    await expect(
      dialog.getByText(
        '편집을 시작한 뒤 공개된 글이 바뀌었습니다. 최신 공개본에 내 변경을 다시 적용할지 고르세요.',
      ),
    ).toBeVisible();
    // 발행 글의 즉시 반영 필드(Featured)는 서버 값이라 비교 목록에 나오지 않는다(자체 검사 1 판정). 제목·본문 차이는 그대로 나온다.
    await expect(compareRegion(dialog)).not.toContainText('Featured');
    await expect(compareRegion(dialog)).not.toContainText('주소');
    await expect(compareRegion(dialog)).toContainText('내 작업본 제목');
    await expect(compareRegion(dialog)).toContainText('A-마커');
    await expect(dialog.getByRole('button', { name: '그래도 발행' })).toHaveCount(0);
    await dialog.getByRole('button', { name: '내 버전 적용' }).click();
    await dialogNamed(page, TITLE.CONFIRM).getByRole('button', { name: '확인' }).click();

    await expect.poll(() => callsTo(calls, 'PUT', `${API_POSTS}/${id}/draft`).length).toBe(2);
    const applied = callsTo(calls, 'PUT', `${API_POSTS}/${id}/draft`)[1]!.body!;
    expect(applied).toMatchObject({
      expectedPostVersion: seeded.post.version + 1,
      title: '내 작업본 제목',
    });
    expect(applied).not.toHaveProperty('draftId');
    await expect(page.getByText(SAVED_PATTERN)).toBeVisible();
    // 적용 뒤에도 Featured는 서버 값(예)이다.
    await expect(page.getByRole('switch', { name: 'Featured', exact: true })).toBeChecked();
  });

  test('DRAFT_REPLACED: 작업본이 폐기·재생성되면 확인창이 뜬다', async ({
    page,
    context,
    request,
    baseURL,
  }) => {
    const seeded = await seedPost(request, 'PUBLISHED', { withDraft: true });
    const id = seeded.post.id;
    await openEditor(page, id);
    await replaceDraftFromOtherSide(context, baseURL!, seeded);
    await editInThisTab(page, '내 작업본 제목', ' A-마커');
    await saveButton(page).click();

    const dialog = dialogNamed(page, TITLE.DRAFT_REPLACED);
    await expect(
      dialog.getByText(
        '다른 곳에서 작업본이 폐기되고 새로 만들어졌습니다. 내 편집 내용은 이 브라우저에 보관했습니다.',
      ),
    ).toBeVisible();
    await expect(dialog.getByRole('button', { name: '내 버전 적용' })).toBeVisible();
  });

  test('작업본 폐기 중 충돌: 같은 확인창이 뜨되 [내 버전 적용]이 없다', async ({
    page,
    context,
    request,
    baseURL,
  }) => {
    const seeded = await seedPost(request, 'PUBLISHED', { withDraft: true });
    const id = seeded.post.id;
    const calls = recordAdminApi(page);
    await openEditor(page, id);
    await replaceDraftFromOtherSide(context, baseURL!, seeded);

    await chooseEditorAction(page, '작업본 폐기');
    await page.getByRole('dialog').getByRole('button', { name: '확인' }).click();

    const dialog = dialogNamed(page, TITLE.DRAFT_REPLACED);
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: '내 버전 적용' })).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: '서버 버전 불러오기' })).toBeVisible();
    expect(callsTo(calls, 'DELETE', `${API_POSTS}/${id}/draft`)).toHaveLength(1);
  });

  test('강제 발행: 공개본이 바뀐 뒤 수정사항 발행 → 확인창 → [그래도 발행]은 force·confirmedPostVersion으로 발행하고, 그사이 또 바뀌면 재확인을 받는다', async ({
    page,
    context,
    request,
    baseURL,
  }) => {
    const seeded = await seedPost(request, 'PUBLISHED', { withDraft: true });
    const id = seeded.post.id;
    const publishPath = `${API_POSTS}/${id}/draft/publish`;
    const calls = recordAdminApi(page);
    await openEditor(page, id);
    await changePublicVersion(context, baseURL!, {
      id,
      expectedVersion: seeded.post.version,
      isFeatured: true,
    });

    await page.getByRole('button', { name: '수정사항 발행' }).click();
    await confirmIfAsked(page);

    const dialog = dialogNamed(page, TITLE.FORCE);
    await expect(
      dialog.getByText(
        '작업본을 만든 뒤 공개된 글이 바뀌었습니다. 발행하면 아래 공개본이 내 작업본으로 바뀝니다.',
      ),
    ).toBeVisible();
    await expect(dialog.getByRole('button', { name: '그래도 발행' })).toBeFocused();
    await expect(compareRegion(dialog)).toContainText(seeded.post.title);
    await expect(compareRegion(dialog)).not.toContainText('Featured');
    expect(callsTo(calls, 'POST', publishPath)).toHaveLength(1);
    expect(callsTo(calls, 'POST', publishPath)[0]!.body).not.toHaveProperty('force');

    // 확인창을 연 뒤 공개본이 또 바뀐다.
    await changePublicVersion(context, baseURL!, {
      id,
      expectedVersion: seeded.post.version + 1,
      isFeatured: false,
    });
    await dialog.getByRole('button', { name: '그래도 발행' }).click();

    await expect.poll(() => callsTo(calls, 'POST', publishPath).length).toBe(2);
    expect(callsTo(calls, 'POST', publishPath)[1]!.body).toEqual({
      draftId: seeded.draft!.draftId,
      expectedVersion: seeded.draft!.version,
      force: true,
      confirmedPostVersion: seeded.post.version + 1,
    });
    await expect(dialogNamed(page, TITLE.FORCE).getByRole('alert')).toHaveText(RETRIED_ALERT);
    await page.waitForTimeout(500);
    expect(callsTo(calls, 'POST', publishPath)).toHaveLength(2);

    await dialogNamed(page, TITLE.FORCE).getByRole('button', { name: '그래도 발행' }).click();

    await expect.poll(() => callsTo(calls, 'POST', publishPath).length).toBe(3);
    expect(callsTo(calls, 'POST', publishPath)[2]!.body).toMatchObject({
      force: true,
      confirmedPostVersion: seeded.post.version + 2,
    });
    await expectEditorStates(page, ['발행']);
    const stored = await getDetail(context, baseURL!, id);
    expect(stored.draft).toBeNull();
    expect(stored.post.title).toContain('(작업본)');
  });

  test('강제 발행 확인창에서 [취소]·Esc는 발행하지 않고 닫기만 한다', async ({
    page,
    context,
    request,
    baseURL,
  }) => {
    const seeded = await seedPost(request, 'PUBLISHED', { withDraft: true });
    const id = seeded.post.id;
    const publishPath = `${API_POSTS}/${id}/draft/publish`;
    const calls = recordAdminApi(page);
    await openEditor(page, id);
    await changePublicVersion(context, baseURL!, {
      id,
      expectedVersion: seeded.post.version,
      isFeatured: true,
    });
    await page.getByRole('button', { name: '수정사항 발행' }).click();
    await confirmIfAsked(page);
    const dialog = dialogNamed(page, TITLE.FORCE);
    await expect(dialog).toBeVisible();

    await dialog.getByRole('button', { name: '취소' }).click();
    await expect(dialog).toHaveCount(0);
    await page.getByRole('button', { name: '수정사항 발행' }).click();
    await confirmIfAsked(page);
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);

    await page.waitForTimeout(500);
    const forced = callsTo(calls, 'POST', publishPath).filter((call) => call.body?.force === true);
    expect(forced).toEqual([]);
    expect((await getDetail(context, baseURL!, id)).draft).not.toBeNull();
  });

  test('axe: 충돌 확인창·강제 발행 확인창이 열린 상태에 serious·critical 위반이 없다', async ({
    page,
    context,
    request,
    baseURL,
  }) => {
    const draftPost = await seedPost(request, 'DRAFT');
    await openEditor(page, draftPost.post.id);
    await saveFromOtherTab(await context.newPage(), draftPost.post.id, '탭 B 제목');
    await editInThisTab(page, '탭 A 제목', ' A-마커');
    await saveButton(page).click();
    await expect(dialogNamed(page, TITLE.VERSION_CONFLICT)).toBeVisible();

    expect(await blockingViolations(page)).toEqual([]);

    await dialogNamed(page, TITLE.VERSION_CONFLICT)
      .getByRole('button', { name: '내 버전 적용' })
      .click();
    await expect(dialogNamed(page, TITLE.CONFIRM)).toBeVisible();
    expect(await blockingViolations(page)).toEqual([]);

    const forcePost = await seedPost(request, 'PUBLISHED', { withDraft: true });
    const second = await context.newPage();
    await openEditor(second, forcePost.post.id);
    await changePublicVersion(context, baseURL!, {
      id: forcePost.post.id,
      expectedVersion: forcePost.post.version,
      isFeatured: true,
    });
    await second.getByRole('button', { name: '수정사항 발행' }).click();
    await confirmIfAsked(second);
    await expect(dialogNamed(second, TITLE.FORCE)).toBeVisible();

    expect(await blockingViolations(second)).toEqual([]);
  });
});

/** 다른 곳에서 작업본을 폐기하고 새로 만든 것처럼 API로 직접 바꾼다(DRAFT_REPLACED를 만든다). */
async function replaceDraftFromOtherSide(
  context: BrowserContext,
  baseURL: string,
  seeded: SeededPost,
) {
  const { post, draft } = seeded;
  const discarded = await context.request.delete(
    `${baseURL}${API_POSTS}/${post.id}/draft?draftId=${draft!.draftId}&expectedVersion=${draft!.version}`,
    { headers: CSRF },
  );
  expect(discarded.status(), '작업본 폐기').toBe(200);
  const created = await context.request.put(`${baseURL}${API_POSTS}/${post.id}/draft`, {
    headers: CSRF,
    data: {
      title: '다른 곳에서 새로 만든 작업본',
      contentMd: '다른 곳에서 새로 만든 본문',
      tags: [],
      expectedPostVersion: post.version,
    },
  });
  expect(created.status(), '작업본 다시 만들기').toBe(200);
}

// M3-12b1 Codex r3: 새 글 발행 직전에 다른 탭이 방금 만든 글을 저장해 발행이 충돌하는 흐름.
// 글 id는 생성 뒤에야 알 수 있어, 발행 요청을 가로채는 순간(= 다른 탭이 저장한 것과 같은 시점)에 PATCH 하고 요청은 그대로 서버로 보낸다.
test.describe('새 글 발행 충돌 (Codex r3)', () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await signIn(context, baseURL!);
  });

  test('새 글 발행이 VERSION_CONFLICT면 주소만 /admin/posts/<id>로 바뀌고 충돌 확인창이 그대로 유지된다', async ({
    page,
    context,
    baseURL,
  }) => {
    await page.route(`**${API_POSTS}/*/publish`, async (route) => {
      const id = new URL(route.request().url()).pathname.split('/').at(-2);
      const saved = await context.request.patch(`${baseURL}${API_POSTS}/${id}`, {
        headers: CSRF,
        data: { title: '다른 탭이 먼저 저장한 제목', expectedVersion: 1 },
      });
      expect(saved.status(), '다른 탭의 저장').toBe(200);
      await route.continue();
    });
    const calls = recordAdminApi(page);
    await page.goto(`${POSTS_PATH}/new`);
    await expect(sourceEditor(page)).toBeVisible();
    await titleBox(page).fill('내가 발행하려던 새 글');
    await appendToSource(page, '내 본문');

    await page.getByRole('button', { name: '발행', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: '확인', exact: true }).click();

    await page.waitForURL((url) => /^\/admin\/posts\/\d+$/.test(url.pathname));
    const dialog = dialogNamed(page, TITLE.VERSION_CONFLICT);
    await expect(dialog).toBeVisible();
    await expect(compareRegion(dialog)).toContainText('다른 탭이 먼저 저장한 제목');
    await expect(compareRegion(dialog)).toContainText('내가 발행하려던 새 글');
    await expect(titleBox(page)).toHaveValue('내가 발행하려던 새 글');
    expect(callsTo(calls, 'POST', API_POSTS)).toHaveLength(1);
    expect(calls.filter((call) => call.path.endsWith('/publish'))).toHaveLength(1);

    await dialog.getByRole('button', { name: '서버 버전 불러오기' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(titleBox(page)).toHaveValue('다른 탭이 먼저 저장한 제목');
  });
});
