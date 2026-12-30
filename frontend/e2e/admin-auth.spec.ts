import {
  expect,
  test,
  type APIRequestContext,
  type APIResponse,
  type BrowserContext,
  type Page,
} from '@playwright/test';
import {
  ACCESS_COOKIE,
  ADMIN_JWT_ACCESS_DUMMY_FIXTURE,
  accessClaims,
  encodeJwt,
  signAccessJwt,
} from './fixtures/admin-auth';
import { ADMIN_FIXTURE_ME } from './fixtures/server';

// M3-10 ① 선작성: 관리자 1차 관문·로그인 페이지 (prod 프로젝트, 픽스처 API, 프록시 주소).
// 프론트 서버의 JWT_ACCESS_SECRET은 ADMIN_JWT_ACCESS_DUMMY_FIXTURE와 같아야 한다(playwright.config.ts envOf, devops).
// 픽스처 API는 jb_at이 "있는지"만 보고, refresh는 항상 401이다(e2e/fixtures/server.ts).

const TEMPORARY_REDIRECT = 307;
const OK = 200;
const LOGIN_PATH = '/admin/login';
const REFRESH_PATH = '/api/auth/refresh';
const GITHUB_LOGIN_HREF = '/api/auth/github';
const GITHUB_LINK_NAME = 'GitHub로 로그인';
const ROBOTS_VALUE = 'noindex, nofollow';
const NOT_ALLOWED_TEXT = '허용되지 않은 계정입니다.';
const FAILED_TEXT = '로그인에 실패했습니다. 다시 시도해 주세요.';
const OTHER_SIGNING_DUMMY = 'e2e-dummy-other-signing-0123456789abcdef';
// M3-11 규약 1: 관리자 첫 화면은 글 목록이다. 목록 화면이 그려졌는지는 "새 글" 링크로 본다.
const POSTS_PATH = '/admin/posts';
const NEW_POST_LINK = '새 글';
// 관리자 셸에만 있는 문구. 미인증 응답 HTML에 있으면 안 된다(접근 통제 04 §1.4).
const SHELL_ONLY_TEXTS = ['로그아웃', '모든 기기에서 로그아웃', '모두 로그아웃'];

const validToken = () => signAccessJwt(accessClaims(), ADMIN_JWT_ACCESS_DUMMY_FIXTURE);

const INVALID_TOKENS: Array<[string, () => string]> = [
  ['형식 오류', () => 'not-a-jwt'],
  ['만료', () => signAccessJwt(accessClaims({ exp: 1 }), ADMIN_JWT_ACCESS_DUMMY_FIXTURE)],
  ['다른 서명 값', () => signAccessJwt(accessClaims(), OTHER_SIGNING_DUMMY)],
  [
    'alg=none',
    () => {
      const [header, payload] = encodeJwt({
        header: { alg: 'none', typ: 'JWT' },
        payload: accessClaims(),
        signingValue: ADMIN_JWT_ACCESS_DUMMY_FIXTURE,
      }).split('.');
      return `${header}.${payload}.`;
    },
  ],
  [
    '서명 변조',
    () => {
      const token = validToken();
      return `${token.slice(0, -2)}${token.endsWith('AA') ? 'BB' : 'AA'}`;
    },
  ],
  [
    'sid 누락',
    () => {
      const claims: Record<string, unknown> = { ...accessClaims() };
      delete claims.sid;
      return signAccessJwt(claims, ADMIN_JWT_ACCESS_DUMMY_FIXTURE);
    },
  ],
];

async function getWithoutRedirect(
  request: APIRequestContext,
  path: string,
  token?: string,
): Promise<APIResponse> {
  const headers: Record<string, string> =
    token === undefined ? {} : { cookie: `${ACCESS_COOKIE}=${token}` };
  return request.get(path, { headers, maxRedirects: 0 });
}

function expectAdminHeaders(response: APIResponse) {
  const headers = response.headers();
  expect(headers['x-robots-tag']).toBe(ROBOTS_VALUE);
  expect(headers['cache-control']).toContain('no-store');
}

function expectLoginRedirect(response: APIResponse, expectedNext: string, baseURL: string) {
  expect(response.status()).toBe(TEMPORARY_REDIRECT);
  const target = new URL(response.headers()['location'] ?? '', baseURL);
  // 브라우저가 보는 주소(프록시)와 같은 호스트여야 쿠키가 따라간다. 내부 Next 주소로 보내면 안 된다.
  expect(target.host).toBe(new URL(baseURL).host);
  expect(target.pathname).toBe(LOGIN_PATH);
  expect(target.searchParams.get('next')).toBe(expectedNext);
}

async function addAccessCookie(context: BrowserContext, baseURL: string, token: string) {
  await context.addCookies([
    { name: ACCESS_COOKIE, value: token, url: baseURL, httpOnly: true, sameSite: 'Lax' },
  ]);
}

/** 페이지가 보낸 POST /api/auth/refresh 수를 센다. */
function countRefreshRequests(page: Page): () => number {
  let count = 0;
  page.on('request', (request) => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === REFRESH_PATH) count += 1;
  });
  return () => count;
}

test.describe('1차 관문 proxy: 쿠키 없음·무효 → 로그인으로 307', () => {
  for (const path of [
    '/admin',
    '/admin/settings/security',
    '/admin/settings/security?tab=sessions',
  ]) {
    test(`쿠키 없이 ${path} → /admin/login?next=${path}`, async ({ request, baseURL }) => {
      const response = await getWithoutRedirect(request, path);

      expectLoginRedirect(response, path, baseURL!);
    });
  }

  test('리다이렉트 응답에 noindex·no-store 헤더가 있고 관리자 셸 HTML은 없다', async ({
    request,
  }) => {
    const response = await getWithoutRedirect(request, '/admin/settings/security');
    const body = await response.text();

    expectAdminHeaders(response);
    for (const text of SHELL_ONLY_TEXTS) expect(body).not.toContain(text);
  });

  for (const [name, makeToken] of INVALID_TOKENS) {
    test(`jb_at이 ${name}이면 307 로그인`, async ({ request, baseURL }) => {
      const response = await getWithoutRedirect(request, '/admin', makeToken());

      expectLoginRedirect(response, '/admin', baseURL!);
      expectAdminHeaders(response);
    });
  }
});

test.describe('1차 관문 proxy: 유효한 jb_at → 통과', () => {
  // M3-11 규약 1: /admin 은 글 목록으로 서버 리다이렉트하므로 200 확인은 /admin/posts 로 한다.
  for (const path of [POSTS_PATH, '/admin/settings/security']) {
    test(`${path} 는 200이고 noindex·no-store 헤더가 있다`, async ({ request }) => {
      const response = await getWithoutRedirect(request, path, validToken());

      expect(response.status()).toBe(OK);
      expectAdminHeaders(response);
    });
  }

  test('/admin 은 글 목록(/admin/posts)으로 임시 리다이렉트하고 noindex·no-store 헤더가 있다 (M3-11 규약 1)', async ({
    request,
    baseURL,
  }) => {
    const response = await getWithoutRedirect(request, '/admin', validToken());

    expect([307, 303, 302]).toContain(response.status());
    const target = new URL(response.headers()['location'] ?? '', baseURL);
    expect(target.pathname).toBe(POSTS_PATH);
    expect(target.origin).toBe(new URL(baseURL!).origin);
    expectAdminHeaders(response);
  });
});

test.describe('/admin/login 응답', () => {
  test('쿠키 없이 200이고 noindex·no-store 헤더와 robots noindex 메타가 있다', async ({
    request,
  }) => {
    const response = await getWithoutRedirect(request, LOGIN_PATH);
    const html = await response.text();

    expect(response.status()).toBe(OK);
    expectAdminHeaders(response);
    expect(html).toMatch(/<meta[^>]+name="robots"[^>]+content="[^"]*noindex[^"]*"/);
  });

  test('무효한 jb_at이 있어도 로그인 페이지는 리다이렉트하지 않는다(반복 없음)', async ({
    request,
  }) => {
    const response = await getWithoutRedirect(request, `${LOGIN_PATH}?next=%2Fadmin`, 'not-a-jwt');

    expect(response.status()).toBe(OK);
  });
});

test.describe('로그인 페이지 화면', () => {
  for (const [code, text] of [
    ['not_allowed', NOT_ALLOWED_TEXT],
    ['failed', FAILED_TEXT],
  ] as const) {
    test(`?error=${code} → "${text}" 와 GitHub 로그인 링크, 조용한 refresh 없음`, async ({
      page,
    }) => {
      const refreshCount = countRefreshRequests(page);

      await page.goto(`${LOGIN_PATH}?error=${code}`);

      await expect(page.getByText(text)).toBeVisible();
      await expect(page.getByRole('link', { name: GITHUB_LINK_NAME })).toHaveAttribute(
        'href',
        GITHUB_LOGIN_HREF,
      );
      await page.waitForLoadState('networkidle');
      expect(refreshCount()).toBe(0);
    });
  }

  test('refresh가 401이면 refresh 1번 뒤 GitHub 로그인 링크를 보이고 로그인 페이지에 머문다', async ({
    page,
  }) => {
    const refreshCount = countRefreshRequests(page);

    await page.goto(`${LOGIN_PATH}?next=%2Fadmin%2Fsettings%2Fsecurity`);

    await expect(page.getByRole('link', { name: GITHUB_LINK_NAME })).toHaveAttribute(
      'href',
      GITHUB_LOGIN_HREF,
    );
    await page.waitForLoadState('networkidle');
    expect(refreshCount()).toBe(1);
    expect(new URL(page.url()).pathname).toBe(LOGIN_PATH);
  });

  test('쿠키 없이 /admin/settings/security 로 가면 로그인 페이지(next 유지)에서 GitHub 링크를 본다', async ({
    page,
  }) => {
    await page.goto('/admin/settings/security');

    const url = new URL(page.url());
    expect(url.pathname).toBe(LOGIN_PATH);
    expect(url.searchParams.get('next')).toBe('/admin/settings/security');
    await expect(page.getByRole('link', { name: GITHUB_LINK_NAME })).toBeVisible();
  });
});

test.describe('유효한 jb_at으로 관리자 화면', () => {
  test('/admin → 글 목록: h1, GitHub 로그인 이름, 현재 위치 "글" (M3-11 규약 1)', async ({
    page,
    context,
    baseURL,
  }) => {
    await addAccessCookie(context, baseURL!, validToken());

    await page.goto('/admin');

    await page.waitForURL((url) => url.pathname === POSTS_PATH);
    await expect(page.getByRole('link', { name: NEW_POST_LINK, exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByText(ADMIN_FIXTURE_ME.githubLogin).first()).toBeVisible();
    await expect(
      page.getByRole('navigation').getByRole('link', { name: '글', exact: true }).first(),
    ).toHaveAttribute('aria-current', 'page');
    await expect(page.getByRole('navigation').getByRole('link', { name: '홈' })).toHaveCount(0);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  });

  test('/admin/settings/security: 로그인 기록과 현재 세션을 보인다', async ({
    page,
    context,
    baseURL,
  }) => {
    await addAccessCookie(context, baseURL!, validToken());

    await page.goto('/admin/settings/security');

    await expect(page.getByText('fixture-intruder')).toBeVisible();
    await expect(page.getByText('현재 세션')).toBeVisible();
    await expect(page.getByRole('button', { name: '폐기' })).toHaveCount(1);
    // M4-U9a 규약 9·12: 새 이름과 순서(활성 세션 → 최근 로그인 기록 → 모든 기기에서 로그아웃).
    await expect(page.getByRole('button', { name: '모두 로그아웃' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2 })).toHaveText([
      '활성 세션',
      '최근 로그인 기록',
      '모든 기기에서 로그아웃',
    ]);
  });

  test('토큰은 HTML·document.cookie·localStorage·sessionStorage 어디에도 없다', async ({
    page,
    context,
    baseURL,
  }) => {
    const token = validToken();
    await addAccessCookie(context, baseURL!, token);

    await page.goto(POSTS_PATH);
    await expect(page.getByRole('link', { name: NEW_POST_LINK, exact: true })).toBeVisible();

    const exposed = await page.evaluate(() => ({
      cookie: document.cookie,
      local: JSON.stringify({ ...localStorage }),
      session: JSON.stringify({ ...sessionStorage }),
    }));
    expect(exposed.cookie).not.toContain(token);
    expect(exposed.local).not.toContain(token);
    expect(exposed.session).not.toContain(token);
    expect(await page.content()).not.toContain(token);
  });
});

test.describe('JWT_ACCESS_SECRET은 브라우저에 보내지 않는다', () => {
  test('로그인·관리자 페이지의 HTML과 모든 스크립트에 서명 값이 없다', async ({
    page,
    context,
    baseURL,
  }) => {
    const scriptBodies: Promise<string>[] = [];
    page.on('response', (response) => {
      if (response.request().resourceType() === 'script') scriptBodies.push(response.text());
    });
    await addAccessCookie(context, baseURL!, validToken());

    await page.goto(LOGIN_PATH);
    await page.waitForLoadState('networkidle');
    const loginHtml = await page.content();
    await page.goto(POSTS_PATH);
    await expect(page.getByRole('link', { name: NEW_POST_LINK, exact: true })).toBeVisible();
    await page.waitForLoadState('networkidle');

    const bodies = await Promise.all(scriptBodies);
    expect(bodies.length).toBeGreaterThan(0);
    for (const body of [loginHtml, await page.content(), ...bodies]) {
      expect(body).not.toContain(ADMIN_JWT_ACCESS_DUMMY_FIXTURE);
    }
  });
});
