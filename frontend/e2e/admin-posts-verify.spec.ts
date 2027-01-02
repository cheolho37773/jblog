import fs from 'node:fs';
import path from 'node:path';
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
import { buildOutput, PROD_BUILD } from './fixtures/build-output';
import { ADMIN_SEED_PATH, EXCERPT_ONLY_QUERY, FEATURED_SLUG } from './fixtures/server';
import { FIXTURE_API_ORIGIN } from './helpers/post';
import { chooseEditorAction } from './helpers/post-editor';

// M3-11 ④ 독립 검증: 테스트 대상 표 밖 경로의 거부 조건 (prod 프로젝트, 픽스처 API, 프록시 주소).
// - 미리보기 서버 액션(renderPreview)을 다른 경로(공개 페이지·로그인 페이지)에 action id로 직접 POST 해도
//   jb_at 쿠키가 없거나 무효면 본문이 렌더되지 않는다(쿠키가 유효한 대조군은 렌더된다 — 거짓 통과 방지).
// - new 모드에서 생성 요청이 진행되는 동안 Ctrl/Cmd+S 연타·[임시저장]·자동저장이 겹쳐도 글은 1번만 만들어진다.
// - 저장 응답 413 → "글이 너무 깁니다. 본문을 줄여 주세요"(role="alert"), 자동 재시도 없음(판정 5).

const POSTS_PATH = '/admin/posts';
const API_POSTS = '/api/admin/posts';
const AUTOSAVE_MS = 30_000;
// 생성 응답을 늦춰 겹친 저장 시도가 모두 "생성 진행 중"에 들어오게 한다(실제 시간, 페이지 시계와 무관).
const SLOW_CREATE_MS = 1_500;
const RAPID_SAVE_PRESSES = 5;
const TOO_LONG_TEXT = '글이 너무 깁니다. 본문을 줄여 주세요';
const REPLAY_MARKER = 'M311 액션 재생 표지';
// 서명 값이 다른 토큰(무효 쿠키 대조). 비밀이 아닌 테스트용 더미다.
const OTHER_SIGNING_DUMMY = 'm311-other-dummy-signing-0123456789abcdef';

async function signIn(context: BrowserContext, baseURL: string): Promise<string> {
  const token = signAccessJwt(accessClaims(), ADMIN_JWT_ACCESS_DUMMY_FIXTURE);
  await context.addCookies([
    { name: ACCESS_COOKIE, value: token, url: baseURL, httpOnly: true, sameSite: 'Lax' },
  ]);
  return token;
}

const sourceEditor = (page: Page) => page.locator('.cm-content');
const titleBox = (page: Page) => page.getByRole('textbox', { name: '제목', exact: true });

async function appendToSource(page: Page, text: string) {
  await sourceEditor(page).click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.insertText(text);
}

/** 브라우저가 보낸 미리보기 서버 액션 요청에서 다시 보낼 헤더를 고른다(쿠키·길이·호스트는 뺀다). */
function replayHeadersOf(sent: Request): Record<string, string> {
  const dropped = new Set(['cookie', 'content-length', 'host', 'connection']);
  return Object.fromEntries(
    Object.entries(sent.headers()).filter(([name]) => !dropped.has(name.toLowerCase())),
  );
}

async function captureActionRequest(page: Page, request: APIRequestContext) {
  const seeded = await seedDraft(request);
  const captured = page.waitForRequest(
    (sent) => sent.method() === 'POST' && Boolean(sent.headers()['next-action']),
  );
  await page.goto(`${POSTS_PATH}/${seeded}`);
  await expect(sourceEditor(page)).toBeVisible();
  await page.getByRole('tab', { name: '미리보기', exact: true }).click();
  return captured;
}

async function seedDraft(request: APIRequestContext): Promise<number> {
  const response = await request.post(`${FIXTURE_API_ORIGIN}${ADMIN_SEED_PATH}`, {
    data: { state: 'DRAFT', withDraft: false },
  });
  expect(response.status(), '시험 글 만들기').toBe(201);
  return ((await response.json()) as { post: { id: number } }).post.id;
}

test.describe('renderPreview 액션 직접 호출 (④ 추가 확인 a)', () => {
  test('action id로 공개 페이지·로그인 페이지에 POST 해도 쿠키가 없거나 무효면 렌더하지 않고, 유효하면 렌더한다(대조)', async ({
    page,
    context,
    baseURL,
    request,
    playwright,
  }) => {
    await signIn(context, baseURL!);
    const sent = await captureActionRequest(page, request);
    const headers = replayHeadersOf(sent);
    expect(headers['next-action']).toBeTruthy();
    const actionArgs = JSON.stringify([
      `# 재생\n\n${REPLAY_MARKER}\n\n<script>window.__m311 = 1</script>`,
    ]);

    const anonymous = await playwright.request.newContext({ baseURL });
    const forged = signAccessJwt(accessClaims(), OTHER_SIGNING_DUMMY);
    try {
      for (const target of ['/', '/blog', '/search', '/admin/login']) {
        const withoutCookie = await anonymous.post(target, {
          headers,
          data: actionArgs,
          maxRedirects: 0,
        });
        expect(await withoutCookie.text(), `쿠키 없음 ${target}`).not.toContain(REPLAY_MARKER);

        const withForged = await anonymous.post(target, {
          headers: { ...headers, cookie: `${ACCESS_COOKIE}=${forged}` },
          data: actionArgs,
          maxRedirects: 0,
        });
        expect(await withForged.text(), `무효 쿠키 ${target}`).not.toContain(REPLAY_MARKER);
      }

      // 대조군: 같은 요청을 유효한 쿠키로 보내면 렌더된다(위 거부가 요청 형식 오류 때문이 아님을 보인다).
      const signedIn = await page.request.post('/', { headers, data: actionArgs, maxRedirects: 0 });
      const rendered = await signedIn.text();
      expect(rendered).toContain(REPLAY_MARKER);
      expect(rendered).not.toContain('<script');
    } finally {
      await anonymous.dispose();
    }
  });
});

test.describe('new 모드 저장 겹침 (④ 추가 확인 b)', () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await signIn(context, baseURL!);
  });

  test('생성 요청이 진행되는 동안 Ctrl/Cmd+S 연타·[임시저장]·자동저장이 겹쳐도 POST /api/admin/posts는 1번이다', async ({
    page,
  }) => {
    const creates: string[] = [];
    await page.route(`**${API_POSTS}`, async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      creates.push(route.request().postData() ?? '');
      await new Promise((resolve) => setTimeout(resolve, SLOW_CREATE_MS));
      return route.continue();
    });
    await page.clock.install();
    await page.goto(`${POSTS_PATH}/new`);
    await expect(sourceEditor(page)).toBeVisible();

    await titleBox(page).fill('연타 저장 새 글');
    await appendToSource(page, '연타 본문');
    for (let press = 0; press < RAPID_SAVE_PRESSES; press += 1) {
      await page.keyboard.press('ControlOrMeta+s');
    }
    await page.getByRole('button', { name: '임시저장' }).click();
    await page.clock.runFor(AUTOSAVE_MS + 1_000);

    await page.waitForURL((url) => /^\/admin\/posts\/\d+$/.test(url.pathname));
    await expect(sourceEditor(page)).toBeVisible();
    await page.clock.runFor(AUTOSAVE_MS * 2);

    expect(creates).toHaveLength(1);
    expect(JSON.parse(creates[0]!)).toMatchObject({ title: '연타 저장 새 글' });
  });
});

test.describe('저장 413 안내 (④ 추가 확인 c)', () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await signIn(context, baseURL!);
  });

  test('초안 PATCH가 413이면 "글이 너무 깁니다" 알림, 바로 재시도하지 않고 다음 변경 때 다시 보낸다', async ({
    page,
    request,
  }) => {
    const postId = await seedDraft(request);
    const patches: number[] = [];
    await page.route(`**${API_POSTS}/${postId}`, async (route) => {
      if (route.request().method() !== 'PATCH') return route.continue();
      patches.push(Date.now());
      if (patches.length > 1) return route.continue();
      return route.fulfill({
        status: 413,
        contentType: 'application/json',
        body: JSON.stringify({
          statusCode: 413,
          code: 'PAYLOAD_TOO_LARGE',
          message: 'request entity too large',
        }),
      });
    });
    await page.clock.install();
    await page.goto(`${POSTS_PATH}/${postId}`);
    await expect(sourceEditor(page)).toBeVisible();

    await appendToSource(page, ' 아주 긴 본문(가정)');
    await page.getByRole('button', { name: '임시저장' }).click();
    await expect(page.getByRole('alert').filter({ hasText: TOO_LONG_TEXT })).toBeVisible();
    await page.clock.runFor(AUTOSAVE_MS * 3);
    expect(patches).toHaveLength(1);

    await appendToSource(page, ' 줄임');
    await page.clock.runFor(AUTOSAVE_MS + 1_000);
    await expect.poll(() => patches.length).toBe(2);
  });
});

// 공개 화면 번들에 미리보기 서버 액션 참조가 없는지를 이름('renderPreview', admin-public-bundle.spec.ts)이 아니라
// 빌드가 정한 action id로도 본다. id는 압축·이름 제거와 무관하게 클라이언트 참조에 그대로 남는다(대조군으로 확인).
// prod 서버의 빌드 산출물(playwright.config.ts PROD_SERVER)에서 id를 읽는다.
const SERVER_REFERENCE_MANIFEST = path.resolve(
  buildOutput(PROD_BUILD),
  'server/server-reference-manifest.json',
);
const PUBLIC_PATHS = [
  '/',
  '/blog',
  `/blog/${FEATURED_SLUG}`,
  `/search?q=${encodeURIComponent(EXCERPT_ONLY_QUERY)}`,
];

function renderPreviewActionIds(): string[] {
  const manifest = JSON.parse(fs.readFileSync(SERVER_REFERENCE_MANIFEST, 'utf8')) as {
    node?: Record<string, { exportedName?: string }>;
  };
  return Object.entries(manifest.node ?? {})
    .filter(([, entry]) => entry.exportedName === 'renderPreview')
    .map(([id]) => id);
}

function collectScripts(page: Page): () => Promise<Array<{ url: string; body: string }>> {
  const pending: Array<Promise<{ url: string; body: string }>> = [];
  page.on('response', (response) => {
    if (response.request().resourceType() !== 'script') return;
    pending.push(response.text().then((body) => ({ url: response.url(), body })));
  });
  return () => Promise.all(pending);
}

test.describe('공개 번들에 미리보기 서버 액션 id가 없다 (④ 독립 검증)', () => {
  test('공개 화면 4곳의 스크립트에 renderPreview action id가 없고, 에디터 화면은 받는다(대조)', async ({
    page,
    context,
    baseURL,
  }) => {
    const actionIds = renderPreviewActionIds();
    expect(actionIds.length, 'renderPreview action id').toBeGreaterThan(0);

    for (const target of PUBLIC_PATHS) {
      const scripts = collectScripts(page);
      await page.goto(target);
      await page.waitForLoadState('networkidle');
      const loaded = await scripts();
      expect(loaded.length, `${target} 스크립트 수`).toBeGreaterThan(0);
      for (const actionId of actionIds) {
        const offenders = loaded
          .filter(({ body }) => body.includes(actionId))
          .map(({ url }) => url);
        expect(offenders, `${target}: action id가 든 스크립트`).toEqual([]);
      }
    }

    await signIn(context, baseURL!);
    const editorScripts = collectScripts(page);
    await page.goto(`${POSTS_PATH}/new`);
    await expect(sourceEditor(page)).toBeVisible();
    await page.waitForLoadState('networkidle');
    const editorBodies = (await editorScripts()).map(({ body }) => body).join('\n');
    expect(actionIds.some((actionId) => editorBodies.includes(actionId))).toBe(true);
  });
});

// Codex r1 판정 8: 작업본 폐기·발행 요청 중에는 실제 CodeMirror도 읽기 전용이다. 입력·서식 단축키(Cmd/Ctrl+B)가
// 문서를 바꾸지 않는다(컴포넌트 테스트는 textarea 모의라 CodeMirror keymap을 여기서 본다).
const SLOW_DISCARD_MS = 2_500;
const DRAFT_ONLY_PARAGRAPH = '작업본에만 있는 문단입니다.';

test.describe('작업본 폐기 중 편집 잠금 (Codex r1 판정 8)', () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await signIn(context, baseURL!);
  });

  test('폐기 요청이 끝나기 전에는 제목·CodeMirror 입력과 Ctrl/Cmd+B가 문서를 바꾸지 않고 "작업본 폐기 중…"을 보인다', async ({
    page,
    request,
  }) => {
    const response = await request.post(`${FIXTURE_API_ORIGIN}${ADMIN_SEED_PATH}`, {
      data: { state: 'PUBLISHED', withDraft: true },
    });
    expect(response.status(), '시험 글 만들기').toBe(201);
    const postId = ((await response.json()) as { post: { id: number } }).post.id;
    await page.route(
      (url) => url.pathname === `${API_POSTS}/${postId}/draft`,
      async (route) => {
        if (route.request().method() !== 'DELETE') return route.continue();
        await new Promise((resolve) => setTimeout(resolve, SLOW_DISCARD_MS));
        return route.continue();
      },
    );
    await page.goto(`${POSTS_PATH}/${postId}`);
    await expect(sourceEditor(page)).toContainText(DRAFT_ONLY_PARAGRAPH);
    const titleBefore = await titleBox(page).inputValue();
    const sourceBefore = await sourceEditor(page).innerText();

    await chooseEditorAction(page, '작업본 폐기');
    await page.getByRole('dialog').getByRole('button', { name: '확인' }).click();
    await expect(page.getByText('작업본 폐기 중…')).toBeVisible();

    await expect(titleBox(page)).not.toBeEditable();
    await sourceEditor(page).click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('ControlOrMeta+b');
    await page.keyboard.insertText('잠금 중 입력');
    expect(await sourceEditor(page).innerText()).toBe(sourceBefore);
    expect(await titleBox(page).inputValue()).toBe(titleBefore);

    await expect(sourceEditor(page)).not.toContainText(DRAFT_ONLY_PARAGRAPH);
    await expect(titleBox(page)).toBeEditable();
  });
});
