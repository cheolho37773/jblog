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
import {
  ADMIN_LIST_IDS,
  ADMIN_LIST_ROWS,
  ADMIN_LIST_SEARCH_QUERY,
  ADMIN_SEED_PATH,
} from './fixtures/server';
import { FIXTURE_API_ORIGIN } from './helpers/post';

// M3-11 ① 선작성: 글 목록·에디터·자동저장·미리보기 (prod 프로젝트, 픽스처 API, 프록시 주소).
// 픽스처 API(e2e/fixtures/server.ts)의 관리자 글 흉내: 목록은 고정 25행, 에디터용 글은 테스트마다 시험 도구로 새로 만든다.
// 프론트 서버의 JWT_ACCESS_SECRET은 ADMIN_JWT_ACCESS_DUMMY_FIXTURE다(playwright.config.ts envOf). 미리보기 서버 액션이 이 값으로 jb_at을 본다.

const POSTS_PATH = '/admin/posts';
const API_POSTS = '/api/admin/posts';
const AUTOSAVE_MS = 30_000;
const BACKUP_DEBOUNCE_MS = 2_000;
const SAVED_PATTERN = /저장됨 · \d{2}:\d{2}/;
const NEW_POST_LINK = '새 글';

type SeedState = 'DRAFT' | 'PUBLISHED' | 'SCHEDULED';
interface SeededPost {
  post: { id: number; title: string; version: number; contentMd: string };
  draft: { draftId: string; version: number; contentMd: string } | null;
}

const row = (id: number) => ADMIN_LIST_ROWS.find((candidate) => candidate.id === id)!;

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
const listCalls = (calls: ApiCall[]) => callsTo(calls, 'GET', API_POSTS);

const sourceEditor = (page: Page) => page.locator('.cm-content');
const titleBox = (page: Page) => page.getByRole('textbox', { name: '제목', exact: true });

/** CodeMirror 본문 끝에 글자를 넣는다. */
async function appendToSource(page: Page, text: string) {
  await sourceEditor(page).click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.insertText(text);
}

async function openEditor(page: Page, id: number | 'new') {
  await page.goto(`${POSTS_PATH}/${id}`);
  await expect(sourceEditor(page)).toBeVisible();
}

// 판정 7: Next 경로 안내 요소(#__next-route-announcer__, role="alert")와 겹치지 않게 409 안내 글자로 좁힌다
// (규약 5 예시 "다른 곳에서 글이 바뀌었습니다…").
const conflictAlert = (page: Page) => page.getByRole('alert').filter({ hasText: /다른 곳에서/ });

const rowOf = (page: Page, title: string) =>
  page.getByRole('row').filter({ has: page.getByRole('link', { name: title, exact: true }) });

test.describe('글 목록 /admin/posts', () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await signIn(context, baseURL!);
  });

  test('목록을 GET /api/admin/posts 로 불러 20행을 보이고 "새 글" 링크가 있다', async ({
    page,
  }) => {
    const calls = recordAdminApi(page);

    await page.goto(POSTS_PATH);

    await expect(
      page.getByRole('link', { name: ADMIN_LIST_ROWS[0]!.title, exact: true }),
    ).toBeVisible();
    expect(listCalls(calls).length).toBeGreaterThan(0);
    await expect(page.getByRole('link', { name: NEW_POST_LINK, exact: true })).toHaveAttribute(
      'href',
      `${POSTS_PATH}/new`,
    );
    await expect(page.getByRole('link', { name: '편집', exact: true })).toHaveCount(20);
  });

  test('탭 "초안" → API·URL에 status=draft, 새로고침해도 유지된다', async ({ page }) => {
    const calls = recordAdminApi(page);
    await page.goto(POSTS_PATH);
    await expect(page.getByRole('tab', { name: '전체' })).toHaveAttribute('aria-selected', 'true');

    await page.getByRole('tab', { name: '초안' }).click();

    await expect.poll(() => listCalls(calls).at(-1)?.query.get('status')).toBe('draft');
    await page.waitForURL((url) => url.searchParams.get('status') === 'draft');
    calls.length = 0;
    await page.reload();
    await expect(page.getByRole('tab', { name: '초안' })).toHaveAttribute('aria-selected', 'true');
    await expect.poll(() => listCalls(calls)[0]?.query.get('status')).toBe('draft');
    await expect(page.getByRole('link', { name: row(ADMIN_LIST_IDS.published).title })).toHaveCount(
      0,
    );
  });

  test('제목 검색(제출) → API·URL에 q, 편집 화면에 갔다가 뒤로 가기하면 조건이 유지된다', async ({
    page,
  }) => {
    const calls = recordAdminApi(page);
    await page.goto(`${POSTS_PATH}?status=draft`);
    await expect(page.getByRole('tab', { name: '초안' })).toHaveAttribute('aria-selected', 'true');

    await page.getByLabel('제목 검색').fill(ADMIN_LIST_SEARCH_QUERY);
    await page.getByLabel('제목 검색').press('Enter');

    await expect.poll(() => listCalls(calls).at(-1)?.query.get('q')).toBe(ADMIN_LIST_SEARCH_QUERY);
    await page.waitForURL((url) => url.searchParams.get('q') === ADMIN_LIST_SEARCH_QUERY);
    const searchable = row(ADMIN_LIST_IDS.searchable);
    await expect(page.getByRole('link', { name: searchable.title })).toBeVisible();
    await expect(page.getByRole('link', { name: '편집', exact: true })).toHaveCount(1);

    await page.getByRole('link', { name: '편집', exact: true }).click();
    await page.waitForURL((url) => url.pathname === `${POSTS_PATH}/${searchable.id}`);
    calls.length = 0;
    await page.goBack();

    await page.waitForURL((url) => url.pathname === POSTS_PATH);
    expect(new URL(page.url()).searchParams.get('q')).toBe(ADMIN_LIST_SEARCH_QUERY);
    expect(new URL(page.url()).searchParams.get('status')).toBe('draft');
    await expect(page.getByRole('tab', { name: '초안' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByLabel('제목 검색')).toHaveValue(ADMIN_LIST_SEARCH_QUERY);
    await expect(page.getByRole('link', { name: '편집', exact: true })).toHaveCount(1);
  });

  test('다음 페이지 → API·URL에 page=2, 나머지 5행', async ({ page }) => {
    const calls = recordAdminApi(page);
    await page.goto(POSTS_PATH);
    await expect(page.getByRole('link', { name: '편집', exact: true })).toHaveCount(20);

    const pager = page
      .getByRole('link', { name: /^(2|다음.*)$/ })
      .or(page.getByRole('button', { name: /^(2|다음.*)$/ }));
    await pager.first().click();

    await expect.poll(() => listCalls(calls).at(-1)?.query.get('page')).toBe('2');
    await page.waitForURL((url) => url.searchParams.get('page') === '2');
    await expect(page.getByRole('link', { name: '편집', exact: true })).toHaveCount(5);
  });

  test('행 액션 요청 모양: 발행·비공개·삭제(expectedVersion), 성공 뒤 목록 재조회', async ({
    page,
  }) => {
    const calls = recordAdminApi(page);
    await page.goto(POSTS_PATH);
    const draft = row(ADMIN_LIST_IDS.draft);
    const published = row(ADMIN_LIST_IDS.published);
    await expect(rowOf(page, draft.title)).toBeVisible();

    const confirm = () => page.getByRole('dialog').getByRole('button', { name: '확인' }).click();
    const listsBefore = listCalls(calls).length;
    await rowOf(page, draft.title).getByRole('button', { name: '발행', exact: true }).click();
    await confirm();
    await expect
      .poll(() => callsTo(calls, 'POST', `${API_POSTS}/${draft.id}/publish`).length)
      .toBe(1);
    expect(callsTo(calls, 'POST', `${API_POSTS}/${draft.id}/publish`)[0]!.body).toEqual({
      expectedVersion: draft.version,
    });
    await expect.poll(() => listCalls(calls).length).toBeGreaterThan(listsBefore);

    await rowOf(page, published.title).getByRole('button', { name: '비공개' }).click();
    await confirm();
    await expect
      .poll(() => callsTo(calls, 'POST', `${API_POSTS}/${published.id}/unpublish`).length)
      .toBe(1);
    expect(callsTo(calls, 'POST', `${API_POSTS}/${published.id}/unpublish`)[0]!.body).toEqual({
      expectedVersion: published.version,
    });

    await rowOf(page, draft.title).getByRole('button', { name: '삭제' }).click();
    await expect(page.getByRole('dialog')).toContainText('되돌릴 수 없습니다');
    await confirm();
    await expect.poll(() => callsTo(calls, 'DELETE', `${API_POSTS}/${draft.id}`).length).toBe(1);
    expect(
      callsTo(calls, 'DELETE', `${API_POSTS}/${draft.id}`)[0]!.query.get('expectedVersion'),
    ).toBe(String(draft.version));
  });

  // M3-12b2: 작업본 있는 글에도 [비공개]를 보인다(선택 확인창 흐름은 admin-post-instant.spec.ts).
  test('작업본 있는 발행 글에도 비공개가 있고, 409는 알림 후 재시도하지 않는다', async ({
    page,
  }) => {
    const calls = recordAdminApi(page);
    await page.goto(POSTS_PATH);
    const editing = row(ADMIN_LIST_IDS.editing);
    const conflict = row(ADMIN_LIST_IDS.conflict);
    await expect(rowOf(page, editing.title)).toBeVisible();
    await expect(rowOf(page, editing.title).getByText('편집 중', { exact: true })).toBeVisible();
    await expect(rowOf(page, editing.title).getByRole('button', { name: '비공개' })).toHaveCount(1);

    await rowOf(page, conflict.title).getByRole('button', { name: '삭제' }).click();
    await page.getByRole('dialog').getByRole('button', { name: '확인' }).click();

    await expect(conflictAlert(page)).toBeVisible();
    await page.waitForTimeout(500);
    expect(callsTo(calls, 'DELETE', `${API_POSTS}/${conflict.id}`)).toHaveLength(1);
  });
});

test.describe('에디터: 저장 요청', () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await signIn(context, baseURL!);
  });

  test('초안: [임시저장] → PATCH { contentMd, expectedVersion } → "저장됨 · hh:mm"', async ({
    page,
    request,
  }) => {
    const seeded = await seedPost(request, 'DRAFT');
    const calls = recordAdminApi(page);
    await openEditor(page, seeded.post.id);
    await expect(titleBox(page)).toHaveValue(seeded.post.title);

    await appendToSource(page, '\n\nM311-FIXTURE-PATCH');
    await page.getByRole('button', { name: '임시저장' }).click();

    await expect
      .poll(() => callsTo(calls, 'PATCH', `${API_POSTS}/${seeded.post.id}`).length)
      .toBe(1);
    const [patch] = callsTo(calls, 'PATCH', `${API_POSTS}/${seeded.post.id}`);
    expect(patch!.body?.expectedVersion).toBe(seeded.post.version);
    expect(String(patch!.body?.contentMd)).toContain('M311-FIXTURE-PATCH');
    expect(Object.keys(patch!.body ?? {}).sort()).toEqual(['contentMd', 'expectedVersion']);
    await expect(page.getByText(SAVED_PATTERN)).toBeVisible();
  });

  test('자동저장: 변경 뒤 30초가 되기 전에는 보내지 않고 30초에 PATCH 한다(Playwright 시계)', async ({
    page,
    request,
  }) => {
    const seeded = await seedPost(request, 'DRAFT');
    const calls = recordAdminApi(page);
    await page.clock.install();
    await openEditor(page, seeded.post.id);
    await expect(titleBox(page)).toHaveValue(seeded.post.title);

    await titleBox(page).fill('시계로 확인하는 자동저장');
    await page.clock.runFor(AUTOSAVE_MS - 2_000);
    expect(callsTo(calls, 'PATCH', `${API_POSTS}/${seeded.post.id}`)).toHaveLength(0);

    await page.clock.runFor(3_000);
    await expect
      .poll(() => callsTo(calls, 'PATCH', `${API_POSTS}/${seeded.post.id}`).length)
      .toBe(1);
    expect(callsTo(calls, 'PATCH', `${API_POSTS}/${seeded.post.id}`)[0]!.body).toEqual({
      title: '시계로 확인하는 자동저장',
      expectedVersion: seeded.post.version,
    });
  });

  test('Ctrl/Cmd+S는 바로 저장한다', async ({ page, request }) => {
    const seeded = await seedPost(request, 'DRAFT');
    const calls = recordAdminApi(page);
    await openEditor(page, seeded.post.id);

    await appendToSource(page, ' 단축키');
    await page.keyboard.press('ControlOrMeta+s');

    await expect
      .poll(() => callsTo(calls, 'PATCH', `${API_POSTS}/${seeded.post.id}`).length)
      .toBe(1);
  });

  test('새 글: 제목 입력 → [임시저장] → POST /api/admin/posts 1번 → 편집 주소로 바뀐다', async ({
    page,
  }) => {
    const calls = recordAdminApi(page);
    await openEditor(page, 'new');

    await titleBox(page).fill('픽스처 E2E 새 글');
    await appendToSource(page, '새 글 본문');
    await page.getByRole('button', { name: '임시저장' }).click();

    await page.waitForURL((url) => /^\/admin\/posts\/\d+$/.test(url.pathname));
    expect(callsTo(calls, 'POST', API_POSTS)).toHaveLength(1);
    expect(callsTo(calls, 'POST', API_POSTS)[0]!.body).toMatchObject({
      title: '픽스처 E2E 새 글',
      contentMd: '새 글 본문',
    });
  });

  test('새 글 첫 저장 뒤 관리자 내비게이션: 글 목록으로 갔다가 뒤로 가면 생성된 글 편집 화면이 정상으로 열린다 (M3-12a Codex r7)', async ({
    page,
  }) => {
    const calls = recordAdminApi(page);
    await openEditor(page, 'new');
    await titleBox(page).fill('내비게이션 확인 글');
    await appendToSource(page, '내비게이션 본문');
    await page.getByRole('button', { name: '임시저장' }).click();
    await page.waitForURL((url) => /^\/admin\/posts\/\d+$/.test(url.pathname));
    const editUrl = page.url();
    await expect(page.getByRole('textbox', { name: '제목', exact: true })).toHaveValue(
      '내비게이션 확인 글',
    );

    await page
      .getByRole('navigation', { name: '관리자 메뉴' })
      .getByRole('link', { name: '글' })
      .click();
    await page.waitForURL((url) => url.pathname === POSTS_PATH);
    await page.goBack();

    await page.waitForURL(editUrl);
    await expect(sourceEditor(page)).toBeVisible();
    await expect(page.getByRole('textbox', { name: '제목', exact: true })).toHaveValue(
      '내비게이션 확인 글',
    );
    await expect(sourceEditor(page)).toContainText('내비게이션 본문');
    expect(callsTo(calls, 'POST', API_POSTS)).toHaveLength(1);
  });

  test('발행 글: 작업본 첫 저장(expectedPostVersion) → 재저장(draftId+expectedVersion) → 수정사항 발행', async ({
    page,
    request,
  }) => {
    const seeded = await seedPost(request, 'PUBLISHED');
    const calls = recordAdminApi(page);
    const draftPath = `${API_POSTS}/${seeded.post.id}/draft`;
    await openEditor(page, seeded.post.id);
    await expect(
      page.getByText('공개본을 편집합니다. 저장하면 작업본이 만들어집니다'),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: '수정사항 발행' })).toBeDisabled();

    await appendToSource(page, '\n\n첫 작업본');
    await page.getByRole('button', { name: '임시저장' }).click();
    await expect.poll(() => callsTo(calls, 'PUT', draftPath).length).toBe(1);
    const first = callsTo(calls, 'PUT', draftPath)[0]!.body!;
    expect(first.expectedPostVersion).toBe(seeded.post.version);
    expect(first).not.toHaveProperty('draftId');
    expect(first).not.toHaveProperty('isFeatured');
    expect(first).not.toHaveProperty('slug');
    await expect(
      page.getByText(/공개본과 다른 작업본을 편집 중입니다 · 마지막 저장 \d{2}:\d{2}/),
    ).toBeVisible();

    await appendToSource(page, ' 둘째');
    await page.getByRole('button', { name: '임시저장' }).click();
    await expect.poll(() => callsTo(calls, 'PUT', draftPath).length).toBe(2);
    const second = callsTo(calls, 'PUT', draftPath)[1]!.body!;
    expect(typeof second.draftId).toBe('string');
    expect(second.expectedVersion).toBe(1);

    await page.getByRole('button', { name: '수정사항 발행' }).click();
    // 수정사항 발행에 확인창을 두는지는 구현이 정한다(Ctrl+Enter는 확인창을 연다). 열리면 확인한다.
    const dialog = page.getByRole('dialog');
    if (
      await dialog.waitFor({ timeout: 1_500 }).then(
        () => true,
        () => false,
      )
    ) {
      await dialog.getByRole('button', { name: '확인' }).click();
    }
    await expect.poll(() => callsTo(calls, 'POST', `${draftPath}/publish`).length).toBe(1);
    expect(callsTo(calls, 'POST', `${draftPath}/publish`)[0]!.body).toEqual({
      draftId: second.draftId,
      expectedVersion: 2,
    });
    await expect(
      page.getByText('공개본을 편집합니다. 저장하면 작업본이 만들어집니다'),
    ).toBeVisible();
  });

  // M3-12b1: 충돌 409(본문에 latest)는 문구 알림 대신 충돌 확인창을 연다. 자동저장 멈춤·재시도 없음은 그대로다.
  test('다른 곳에서 글이 바뀌어 409면 충돌 확인창을 열고 자동저장을 멈춘다(재시도 없음)', async ({
    page,
    request,
    baseURL,
  }) => {
    const seeded = await seedPost(request, 'DRAFT');
    const calls = recordAdminApi(page);
    await page.clock.install();
    await openEditor(page, seeded.post.id);
    // 다른 탭이 먼저 저장한 것처럼 버전을 올린다.
    const token = signAccessJwt(accessClaims(), ADMIN_JWT_ACCESS_DUMMY_FIXTURE);
    const other = await request.patch(`${baseURL}${API_POSTS}/${seeded.post.id}`, {
      headers: { cookie: `${ACCESS_COOKIE}=${token}`, 'X-Requested-With': 'jblog' },
      data: { expectedVersion: seeded.post.version, title: '다른 곳에서 바꾼 제목' },
    });
    expect(other.status()).toBe(200);

    await titleBox(page).fill('내 변경');
    await page.clock.runFor(AUTOSAVE_MS + 1_000);
    await expect(page.getByRole('dialog', { name: '다른 곳에서 먼저 저장했습니다' })).toBeVisible();
    await page.clock.runFor(AUTOSAVE_MS * 3);

    expect(callsTo(calls, 'PATCH', `${API_POSTS}/${seeded.post.id}`)).toHaveLength(1);
  });
});

test.describe('에디터: 이탈 경고·단축키·백업', () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await signIn(context, baseURL!);
  });

  test('저장 안 된 변경이 있으면 beforeunload 대화상자가 뜬다', async ({ page, request }) => {
    const seeded = await seedPost(request, 'DRAFT');
    await openEditor(page, seeded.post.id);
    await appendToSource(page, ' 저장 안 함');
    const dialogs: string[] = [];
    page.on('dialog', async (dialog) => {
      dialogs.push(dialog.type());
      await dialog.accept();
    });

    await page.close({ runBeforeUnload: true });

    await expect.poll(() => dialogs).toEqual(['beforeunload']);
  });

  test('저장이 끝나면 이탈 경고가 풀린다', async ({ page, request }) => {
    const seeded = await seedPost(request, 'DRAFT');
    await openEditor(page, seeded.post.id);
    await appendToSource(page, ' 저장함');
    await page.getByRole('button', { name: '임시저장' }).click();
    await expect(page.getByText(SAVED_PATTERN)).toBeVisible();
    const dialogs: string[] = [];
    page.on('dialog', async (dialog) => {
      dialogs.push(dialog.type());
      await dialog.accept();
    });

    const closed = page.waitForEvent('close');
    await page.close({ runBeforeUnload: true });
    await closed;

    expect(dialogs).toEqual([]);
  });

  test('CodeMirror에서 Ctrl/Cmd+B는 선택한 글자를 **로 감싼다', async ({ page, request }) => {
    const seeded = await seedPost(request, 'DRAFT', {});
    await openEditor(page, seeded.post.id);
    await appendToSource(page, '\n\nboldword');
    for (let index = 0; index < 'boldword'.length; index += 1) {
      await page.keyboard.press('Shift+ArrowLeft');
    }

    await page.keyboard.press('ControlOrMeta+b');

    await expect(sourceEditor(page)).toContainText('**boldword**');
  });

  test('로컬 백업(draft:<id>)에 토큰이 없고, 주소에도 토큰이 없다', async ({
    page,
    request,
    context,
    baseURL,
  }) => {
    const token = await signIn(context, baseURL!);
    const seeded = await seedPost(request, 'DRAFT');
    await openEditor(page, seeded.post.id);

    await appendToSource(page, ' 백업 확인');
    await page.waitForTimeout(BACKUP_DEBOUNCE_MS + 1_000);

    const stored = await page.evaluate(
      (key) => window.localStorage.getItem(key),
      `draft:${seeded.post.id}`,
    );
    expect(stored).not.toBeNull();
    expect(stored).toContain('백업 확인');
    const everything = await page.evaluate(() => JSON.stringify({ ...window.localStorage }));
    expect(everything).not.toContain(token);
    expect(page.url()).not.toContain(token);
  });
});

test.describe('미리보기', () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await signIn(context, baseURL!);
  });

  test('Preview 모드는 서버 액션으로 렌더하고 <script>·on* 속성은 없다', async ({
    page,
    request,
  }) => {
    const seeded = await seedPost(request, 'DRAFT');
    const actionRequests: string[] = [];
    page.on('request', (sent) => {
      if (sent.method() === 'POST' && sent.headers()['next-action'])
        actionRequests.push(sent.url());
    });
    await openEditor(page, seeded.post.id);

    await appendToSource(
      page,
      '\n\n<script>window.__m311Xss = 1</script>\n\n<img src="/x.png" onerror="window.__m311Xss = 2">\n\n미리보기 안전 문단 M311',
    );
    await page.getByRole('tab', { name: 'Preview' }).click();

    await expect(page.locator('.prose-jblog').first()).toContainText('미리보기 안전 문단 M311');
    expect(actionRequests.length).toBeGreaterThan(0);
    await expect(page.locator('.prose-jblog script')).toHaveCount(0);
    await expect(page.locator('.prose-jblog [onerror]')).toHaveCount(0);
    expect(
      await page.evaluate(() => (window as unknown as { __m311Xss?: number }).__m311Xss),
    ).toBeUndefined();
  });

  // M3-13b 규약 8 재현: 코드 블록이 든 글의 미리보기(서버 액션·/admin/preview)가 운영 빌드에서 실패한다.
  const CODE_BODY = '## 코드 미리보기\n\n```ts\nconst answer = 42;\n```\n\n코드 뒤 문단';

  async function seedPostWithCode(request: APIRequestContext, withDraft: boolean) {
    const response = await request.post(`${FIXTURE_API_ORIGIN}${ADMIN_SEED_PATH}`, {
      data: { state: 'PUBLISHED', withDraft, contentMd: CODE_BODY },
    });
    expect(response.status(), '시험 글 만들기').toBe(201);
    return ((await response.json()) as SeededPost).post.id;
  }

  async function expectCodeBlockRendered(page: Page) {
    const prose = page.locator('.prose-jblog').first();
    await expect(prose.locator('pre')).toBeVisible();
    await expect(prose.getByRole('button', { name: '코드 복사' })).toBeVisible();
    await expect(prose).toContainText('코드 뒤 문단');
  }

  test('Preview 탭: 코드 블록이 든 글은 코드 블록과 복사 버튼을 보인다', async ({
    page,
    request,
  }) => {
    const id = await seedPostWithCode(request, false);
    await openEditor(page, id);

    await page.getByRole('tab', { name: 'Preview' }).click();

    await expectCodeBlockRendered(page);
  });

  test('/admin/preview/[id]: 공개본의 코드 블록과 복사 버튼을 보인다', async ({
    page,
    request,
  }) => {
    const id = await seedPostWithCode(request, false);

    await page.goto(`/admin/preview/${id}`);

    await expect(page.getByText(/미리보기\s*·\s*공개본/)).toBeVisible();
    await expectCodeBlockRendered(page);
  });

  test('/admin/preview/[id]: 작업본의 코드 블록과 복사 버튼을 보인다', async ({
    page,
    request,
  }) => {
    const id = await seedPostWithCode(request, true);

    await page.goto(`/admin/preview/${id}`);

    await expect(page.getByText(/미리보기\s*·\s*작업본/)).toBeVisible();
    await expectCodeBlockRendered(page);
  });

  test('/admin/preview/[id]: 작업본이 있으면 작업본 내용과 "미리보기 · 작업본"을 보인다', async ({
    page,
    request,
  }) => {
    const seeded = await seedPost(request, 'PUBLISHED', { withDraft: true });

    await page.goto(`/admin/preview/${seeded.post.id}`);

    await expect(page.getByText(/미리보기\s*·\s*작업본/)).toBeVisible();
    await expect(page.locator('.prose-jblog').first()).toContainText('작업본에만 있는 문단입니다.');
    await expect(page.locator('.content-protected')).toHaveCount(0);
  });

  test('/admin/preview/[id]: 작업본이 없으면 "미리보기 · 공개본", 없는 글은 안내 문구', async ({
    page,
    request,
  }) => {
    const seeded = await seedPost(request, 'PUBLISHED');

    await page.goto(`/admin/preview/${seeded.post.id}`);
    await expect(page.getByText(/미리보기\s*·\s*공개본/)).toBeVisible();
    await expect(page.locator('.prose-jblog').first()).toContainText('픽스처 에디터 본문입니다.');

    await page.goto('/admin/preview/999999');
    await expect(page.getByText(/찾을 수 없|없는 글|없습니다/)).toBeVisible();
  });
});
