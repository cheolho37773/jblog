import { randomUUID } from 'node:crypto';
import {
  expect,
  request as playwrightRequest,
  test,
  type APIRequestContext,
  type BrowserContext,
  type Page,
  type Response,
} from '@playwright/test';
import {
  ACCESS_COOKIE,
  FULLSTACK_JWT_ACCESS_DUMMY,
  accessClaims,
  signAccessJwt,
} from '../fixtures/admin-auth';
import { CSRF_HEADERS, loginAsTestAdmin, ME_PATH, resetFullstackData } from './helpers';

// M3-10 ① 선작성: 관리자 인증 화면을 진짜 백엔드(NODE_ENV=test)·PostgreSQL과 함께 확인한다.
// 브라우저 세션은 POST /api/test-auth/session을 context.request로 불러 만든다(쿠키가 브라우저 컨텍스트에 담긴다).
// fullstack 프로젝트는 worker 1개·직렬이고, 테스트마다 reset으로 세션·로그인 기록을 비운다.

const LOGIN_PATH = '/admin/login';
// M3-11 규약 1: /admin 은 글 목록으로 리다이렉트한다. 목록이 그려졌는지는 "새 글" 링크로 본다.
const POSTS_PATH = '/admin/posts';
const NEW_POST_LINK = '새 글';
const SECURITY_PAGE = '/admin/settings/security';
const SECURITY_API = '/api/admin/security';
const REFRESH_PATH = '/api/auth/refresh';
const SESSION_API_PREFIX = '/api/admin/security/sessions/';
const GITHUB_CALLBACK_PATH = '/api/auth/github/callback';
const GITHUB_LINK_NAME = 'GitHub로 로그인';
const CURRENT_SESSION_LABEL = '현재 세션';
const UNAUTHORIZED = 401;
const NO_CONTENT = 204;
const FOUND = 302;
// 화면 전환·재시도가 끝나기를 기다리는 상한. 실패하면 이 시간 안에 원인 메시지와 함께 끝난다.
const FLOW_TIMEOUT_MS = 15_000;
// 두 탭의 401 응답이 페이지 스크립트에 전달될 여유. 그 뒤에 refresh 응답을 풀어 "401 이후 갱신" 순서를 확정한다.
const SCRIPT_DELIVERY_MARGIN_MS = 300;

interface MeBody {
  id: string;
  githubLogin: string;
}
interface SecurityBody {
  loginAudits: Array<{ result: string; githubLogin: string | null; userAgent: string | null }>;
  sessions: Array<{ id: string; current: boolean }>;
}

const pathOf = (url: string) => new URL(url).pathname;

async function meOf(api: APIRequestContext): Promise<MeBody> {
  const response = await api.get(ME_PATH);
  expect(response.status(), 'me 응답').toBe(200);
  return (await response.json()) as MeBody;
}

async function overviewOf(api: APIRequestContext): Promise<SecurityBody> {
  const response = await api.get(SECURITY_API);
  expect(response.status(), '보안 API 응답').toBe(200);
  return (await response.json()) as SecurityBody;
}

/** 다른 기기(별도 쿠키 저장소)의 관리자 세션. 끝나면 dispose 한다. */
async function otherDevice(baseURL: string): Promise<APIRequestContext> {
  const device = await playwrightRequest.newContext({ baseURL });
  await loginAsTestAdmin(device);
  return device;
}

/** POST /api/auth/refresh 요청 수를 컨텍스트 전체(모든 탭)에서 센다. */
function countContextRefreshes(context: BrowserContext): () => number {
  let count = 0;
  context.on('request', (request) => {
    if (request.method() === 'POST' && pathOf(request.url()) === REFRESH_PATH) count += 1;
  });
  return () => count;
}

/**
 * API가 거부하는 access로 바꾼다: 서명·만료는 정상이라 proxy(1차 관문)는 통과하지만 tv가 DB와 달라 API는 401이다
 * (접근 통제 04 §1.4 "tokenVersion 폐기는 첫 API 호출의 401로 처리"). jb_rt는 그대로라 refresh는 성공한다.
 */
async function replaceWithApiRejectedAccess(context: BrowserContext, baseURL: string, me: MeBody) {
  const staleTokenVersion = -1;
  const token = signAccessJwt(
    accessClaims({ sub: me.id, tv: staleTokenVersion, sid: randomUUID() }),
    FULLSTACK_JWT_ACCESS_DUMMY,
  );
  await context.clearCookies({ name: ACCESS_COOKIE });
  await context.addCookies([
    { name: ACCESS_COOKIE, value: token, url: baseURL, httpOnly: true, sameSite: 'Lax' },
  ]);
}

const isSessionDelete = (response: Response, status: number) =>
  response.request().method() === 'DELETE' &&
  pathOf(response.url()).startsWith(SESSION_API_PREFIX) &&
  response.status() === status;

async function confirmInDialog(page: Page) {
  await page.getByRole('dialog').getByRole('button', { name: '확인' }).click();
}

test.beforeEach(async ({ request, context }) => {
  await resetFullstackData(request);
  await loginAsTestAdmin(context.request);
});

test('실제 세션으로 /admin 진입 → 글 목록: GitHub 로그인 이름, 현재 위치 "글" (M3-11 규약 1)', async ({
  page,
  context,
}) => {
  const me = await meOf(context.request);

  await page.goto('/admin');

  await page.waitForURL((url) => url.pathname === POSTS_PATH, { timeout: FLOW_TIMEOUT_MS });
  await expect(page.getByRole('link', { name: NEW_POST_LINK, exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByText(me.githubLogin).first()).toBeVisible();
  await expect(
    page.getByRole('navigation').getByRole('link', { name: '글', exact: true }).first(),
  ).toHaveAttribute('aria-current', 'page');
});

test('토큰은 document.cookie·localStorage·sessionStorage·HTML에 없다', async ({
  page,
  context,
}) => {
  await page.goto(POSTS_PATH);
  await expect(page.getByRole('link', { name: NEW_POST_LINK, exact: true })).toBeVisible();

  const cookies = await context.cookies();
  const tokens = cookies.filter((cookie) => cookie.name.startsWith('jb_')).map((c) => c.value);
  expect(tokens.length).toBeGreaterThan(0);
  const exposed = await page.evaluate(() =>
    [
      document.cookie,
      JSON.stringify({ ...localStorage }),
      JSON.stringify({ ...sessionStorage }),
    ].join('\n'),
  );
  const html = await page.content();
  for (const token of tokens) {
    expect(exposed).not.toContain(token);
    expect(html).not.toContain(token);
  }
});

test('보안 화면: 로그인 기록(ERROR, 로그인 "-", User-Agent)과 현재 세션·다른 세션', async ({
  page,
  request,
  baseURL,
}) => {
  const userAgent = `jblog-e2e-audit-probe-${randomUUID()}`;
  // state 쿠키 없는 콜백 → 백엔드가 ERROR 로그인 기록을 남기고 ?error=failed 로 돌려보낸다.
  const callback = await request.get(`${GITHUB_CALLBACK_PATH}?code=dummy&state=dummy`, {
    headers: { 'User-Agent': userAgent },
    maxRedirects: 0,
  });
  expect(callback.status()).toBe(FOUND);
  expect(callback.headers()['location']).toContain(`${LOGIN_PATH}?error=failed`);
  const device = await otherDevice(baseURL!);

  try {
    await page.goto(SECURITY_PAGE);

    await expect(page.getByText(userAgent)).toBeVisible();
    await expect(page.getByText('-', { exact: true }).first()).toBeVisible();
    await expect(page.getByText(CURRENT_SESSION_LABEL)).toBeVisible();
    await expect(page.getByRole('button', { name: '폐기' })).toHaveCount(1);
  } finally {
    await device.dispose();
  }
});

test('백엔드 콜백 실패(?error=failed)로 돌아오면 실패 문구를 보인다', async ({ page }) => {
  await page.goto(`${LOGIN_PATH}?error=failed`);

  await expect(page.getByText('로그인에 실패했습니다. 다시 시도해 주세요.')).toBeVisible();
  await expect(page.getByRole('link', { name: GITHUB_LINK_NAME })).toBeVisible();
});

test('다른 세션 폐기: 확인창(포커스 이동·Esc 닫기) → 확인 → 목록에서 사라지고 그 기기의 refresh는 401', async ({
  page,
  baseURL,
}) => {
  const device = await otherDevice(baseURL!);
  const deletes: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'DELETE') deletes.push(request.url());
  });

  try {
    await page.goto(SECURITY_PAGE);
    const revoke = page.getByRole('button', { name: '폐기' });
    await expect(revoke).toHaveCount(1);

    await revoke.click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => Boolean(document.activeElement?.closest('dialog'))))
      .toBe(true);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
    expect(deletes).toEqual([]);

    await revoke.click();
    const revoked = page.waitForResponse((response) => isSessionDelete(response, NO_CONTENT));
    await confirmInDialog(page);
    await revoked;

    await expect(page.getByRole('button', { name: '폐기' })).toHaveCount(0);
    await expect(page.getByText(CURRENT_SESSION_LABEL)).toBeVisible();
    // M4-U9a 규약 13: 누른 버튼이 사라지면 포커스는 h2 "활성 세션"으로 간다.
    await expect(page.getByRole('heading', { level: 2, name: '활성 세션' })).toBeFocused();
    const refresh = await device.post(REFRESH_PATH, { headers: CSRF_HEADERS });
    expect(refresh.status()).toBe(UNAUTHORIZED);
  } finally {
    await device.dispose();
  }
});

test('로그아웃 → /admin/login, 다시 /admin 으로 가면 로그인 페이지(next=/admin)', async ({
  page,
}) => {
  await page.goto(POSTS_PATH);
  await expect(page.getByRole('link', { name: NEW_POST_LINK, exact: true })).toBeVisible();

  await page.getByRole('button', { name: '로그아웃' }).first().click();

  await page.waitForURL((url) => url.pathname === LOGIN_PATH, { timeout: FLOW_TIMEOUT_MS });
  await expect(page.getByRole('link', { name: GITHUB_LINK_NAME })).toBeVisible();

  await page.goto('/admin');
  const url = new URL(page.url());
  expect(url.pathname).toBe(LOGIN_PATH);
  expect(url.searchParams.get('next')).toBe('/admin');
  await expect(page.getByRole('link', { name: GITHUB_LINK_NAME })).toBeVisible();
});

test('jb_at만 없고 jb_rt가 있으면 로그인 페이지의 조용한 refresh 1번으로 next에 돌아온다', async ({
  page,
  context,
}) => {
  const refreshCount = countContextRefreshes(context);
  await context.clearCookies({ name: ACCESS_COOKIE });

  await page.goto(`${SECURITY_PAGE}?tab=sessions`);

  await page.waitForURL((url) => url.pathname === SECURITY_PAGE, { timeout: FLOW_TIMEOUT_MS });
  expect(new URL(page.url()).searchParams.get('tab')).toBe('sessions');
  await expect(page.getByText(CURRENT_SESSION_LABEL)).toBeVisible();
  expect(refreshCount()).toBe(1);
});

test('API가 거부한 access(tv 불일치, proxy는 통과)로 /admin 에 가도 refresh 1번 뒤 관리자 화면이 열린다', async ({
  page,
  context,
  baseURL,
}) => {
  const me = await meOf(context.request);
  await replaceWithApiRejectedAccess(context, baseURL!, me);
  const refreshCount = countContextRefreshes(context);

  await page.goto('/admin');

  await expect(page.getByText(me.githubLogin).first()).toBeVisible({ timeout: FLOW_TIMEOUT_MS });
  // M3-11 규약 1: /admin 은 글 목록으로 리다이렉트한다.
  expect(pathOf(page.url())).toBe(POSTS_PATH);
  expect(refreshCount()).toBe(1);
});

test('같은 브라우저 컨텍스트의 탭 2개가 거부된 access로 동시에 관리자 API를 불러도 refresh 요청·회전은 1번(204)', async ({
  context,
  baseURL,
}) => {
  const devices = [await otherDevice(baseURL!), await otherDevice(baseURL!)];
  const me = await meOf(context.request);
  const [tabA, tabB] = [await context.newPage(), await context.newPage()];
  const refreshStatuses: number[] = [];
  let refreshRequests = 0;
  let releaseRefresh: () => void = () => {};
  const refreshGate = new Promise<void>((resolve) => (releaseRefresh = resolve));

  try {
    for (const tab of [tabA, tabB]) {
      await tab.goto(SECURITY_PAGE);
      await expect(tab.getByRole('button', { name: '폐기' })).toHaveCount(2);
      tab.on('response', (response) => {
        if (pathOf(response.url()) === REFRESH_PATH) refreshStatuses.push(response.status());
      });
    }
    await replaceWithApiRejectedAccess(context, baseURL!, me);
    // 첫 refresh 요청은 두 탭이 모두 401을 받을 때까지 붙잡아 둔다. 두 번째 refresh가 오면 그대로 보낸다(실패를 드러내기 위해).
    await context.route(`**${REFRESH_PATH}`, async (route) => {
      refreshRequests += 1;
      if (refreshRequests === 1) await refreshGate;
      await route.continue();
    });

    const unauthorized = [tabA, tabB].map((tab) =>
      tab.waitForResponse((response) => isSessionDelete(response, UNAUTHORIZED)),
    );
    const retried = [tabA, tabB].map((tab) =>
      tab.waitForResponse((response) => isSessionDelete(response, NO_CONTENT), {
        timeout: FLOW_TIMEOUT_MS,
      }),
    );
    await tabA.getByRole('button', { name: '폐기' }).nth(0).click();
    await tabB.getByRole('button', { name: '폐기' }).nth(1).click();
    await Promise.all([confirmInDialog(tabA), confirmInDialog(tabB)]);

    await Promise.all(unauthorized);
    await tabA.waitForTimeout(SCRIPT_DELIVERY_MARGIN_MS);
    releaseRefresh();
    await Promise.all(retried);

    // 규약 7 개정(Codex r1, 프론트 v0.6.1 §7.1): 잠금을 기다린 탭은 refresh 전에 me로 확인하므로 결정적이다.
    // 409 허용 완화(④)는 틀린 전제였다 — 새 refresh 쿠키로 보낸 두 번째 refresh는 서버가 다시 회전(204)한다.
    expect(refreshRequests, 'POST /api/auth/refresh 요청 수(두 탭 합계)').toBe(1);
    expect(refreshStatuses).toEqual([NO_CONTENT]);
    // 회전 1번: 원래 세션이 새 세션 하나로 바뀌고, 폐기한 두 세션은 없다(활성 세션은 지금 세션 하나).
    const { sessions } = await overviewOf(context.request);
    expect(sessions).toHaveLength(1);
    expect(sessions[0]?.current).toBe(true);
  } finally {
    releaseRefresh();
    await Promise.all(devices.map((device) => device.dispose()));
  }
});

test('"모두 로그아웃" 버튼(카드 "모든 기기에서 로그아웃") → /admin/login 으로 가고 다른 기기의 세션도 401', async ({
  page,
  context,
  baseURL,
}) => {
  const device = await otherDevice(baseURL!);

  try {
    await page.goto(SECURITY_PAGE);
    await page.getByRole('button', { name: '모두 로그아웃' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await confirmInDialog(page);

    await page.waitForURL((url) => url.pathname === LOGIN_PATH, { timeout: FLOW_TIMEOUT_MS });
    expect((await device.get(ME_PATH)).status()).toBe(UNAUTHORIZED);
    expect((await device.post(REFRESH_PATH, { headers: CSRF_HEADERS })).status()).toBe(
      UNAUTHORIZED,
    );
    expect((await context.request.get(ME_PATH)).status()).toBe(UNAUTHORIZED);
  } finally {
    await device.dispose();
  }
});
