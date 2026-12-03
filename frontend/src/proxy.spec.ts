// @vitest-environment node
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { accessClaims, encodeJwt, signAccessJwt } from '../e2e/fixtures/admin-auth';

/**
 * M3-10 ① 선작성: 관리자 1차 관문 proxy (지시서 동작 규약 2·2-a, Next.js 16의 middleware → proxy).
 * @/lib/env를 모의하고 NextRequest로 직접 불러 상태·location·헤더를 본다. API·DB는 부르지 않는다(fetch가 불리면 실패).
 */

vi.mock('server-only', () => ({}));
// 명백한 더미 서명 값(32자 이상). 실제 값이 아니다.
const SIGNING_DUMMY = vi.hoisted(() => 'unit-dummy-proxy-jwt-access-0123456789');
vi.mock('@/lib/env', () => ({
  env: {
    public: { NEXT_PUBLIC_SITE_URL: 'http://localhost:3000' },
    server: { JWT_ACCESS_SECRET: SIGNING_DUMMY },
  },
}));

const ORIGIN = 'http://localhost:3000';
const LOGIN_PATH = '/admin/login';
const TEMPORARY_REDIRECT = 307;
const OTHER_SIGNING_DUMMY = 'unit-dummy-other-signing-0123456789abcdef';
const ROBOTS_VALUE = 'noindex, nofollow';
const NO_STORE = 'no-store';

type ProxyModule = {
  proxy?: (request: NextRequest) => Response | Promise<Response>;
  config?: { matcher?: string | string[] };
};

async function loadProxy(): Promise<ProxyModule> {
  const path = './proxy';
  return (await import(/* @vite-ignore */ path)) as ProxyModule;
}

async function callProxy(path: string, accessCookie?: string): Promise<Response> {
  const { proxy } = await loadProxy();
  if (!proxy) throw new Error('proxy 함수가 없다');
  const headers = accessCookie === undefined ? undefined : { cookie: `jb_at=${accessCookie}` };
  return proxy(new NextRequest(`${ORIGIN}${path}`, { headers }));
}

const validToken = () => signAccessJwt(accessClaims(), SIGNING_DUMMY);

function redirectTarget(response: Response): URL {
  const location = response.headers.get('location');
  if (!location) throw new Error('location 헤더가 없다');
  return new URL(location, ORIGIN);
}

function expectLoginRedirect(response: Response, expectedNext: string) {
  expect(response.status).toBe(TEMPORARY_REDIRECT);
  const target = redirectTarget(response);
  expect(target.origin).toBe(ORIGIN);
  expect(target.pathname).toBe(LOGIN_PATH);
  expect(target.searchParams.get('next')).toBe(expectedNext);
}

function expectPassThrough(response: Response) {
  expect(response.status).not.toBe(TEMPORARY_REDIRECT);
  expect(response.headers.get('location')).toBeNull();
  // NextResponse.next(): Next가 요청을 다음 단계(페이지)로 넘기라는 표시.
  expect(response.headers.get('x-middleware-next')).toBe('1');
}

function expectAdminHeaders(response: Response) {
  expect(response.headers.get('x-robots-tag')).toBe(ROBOTS_VALUE);
  expect(response.headers.get('cache-control')).toBe(NO_STORE);
}

const fetchSpy = vi.fn(async () => new Response(null, { status: 599 }));
let consoleSpies: ReturnType<typeof vi.spyOn>[];

beforeEach(() => {
  vi.stubGlobal('fetch', fetchSpy);
  consoleSpies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
    vi.spyOn(console, level).mockImplementation(() => {}),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  consoleSpies.forEach((spy) => spy.mockRestore());
});

describe('proxy config.matcher', () => {
  it('/admin 과 /admin/:path* 를 대상으로 한다', async () => {
    const { config } = await loadProxy();
    const matcher = [config?.matcher ?? []].flat();

    expect(matcher).toEqual(expect.arrayContaining(['/admin', '/admin/:path*']));
  });
});

describe('proxy: 쿠키가 없으면 로그인으로 보낸다', () => {
  it.each([
    ['/admin', '/admin'],
    ['/admin/settings/security', '/admin/settings/security'],
    ['/admin/settings/security?tab=sessions&x=1', '/admin/settings/security?tab=sessions&x=1'],
  ])('%s → 307 /admin/login?next=%s', async (path, expectedNext) => {
    expectLoginRedirect(await callProxy(path), expectedNext);
  });

  it('리다이렉트 응답에도 noindex·no-store 헤더가 붙는다', async () => {
    expectAdminHeaders(await callProxy('/admin/settings/security'));
  });

  it('API·DB를 부르지 않는다', async () => {
    await callProxy('/admin');

    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('proxy: 무효한 jb_at도 로그인으로 보낸다', () => {
  it.each([
    ['빈 값', () => ''],
    ['형식 오류', () => 'not-a-jwt'],
    ['만료', () => signAccessJwt(accessClaims({ exp: 1 }), SIGNING_DUMMY)],
    ['다른 서명 값', () => signAccessJwt(accessClaims(), OTHER_SIGNING_DUMMY)],
    [
      'alg=none',
      () =>
        encodeJwt({
          header: { alg: 'none', typ: 'JWT' },
          payload: accessClaims(),
          signingValue: SIGNING_DUMMY,
        }),
    ],
    [
      'HS512',
      () =>
        encodeJwt({
          header: { alg: 'HS512', typ: 'JWT' },
          payload: accessClaims(),
          signingValue: SIGNING_DUMMY,
          algorithm: 'sha512',
        }),
    ],
    [
      'sid 누락',
      () => {
        const claims: Record<string, unknown> = { ...accessClaims() };
        delete claims.sid;
        return signAccessJwt(claims, SIGNING_DUMMY);
      },
    ],
  ])('%s → 307 로그인', async (_case, makeToken) => {
    const response = await callProxy('/admin/settings/security', makeToken());

    expectLoginRedirect(response, '/admin/settings/security');
    expectAdminHeaders(response);
  });
});

describe('proxy: 유효한 jb_at은 통과시킨다', () => {
  // M3-11 판정 4: 정확히 /admin 은 통과가 아니라 글 목록으로 보낸다(아래 describe). 하위 경로는 통과다.
  it.each([
    '/admin/posts',
    '/admin/posts?status=draft&q=x',
    '/admin/posts/new',
    '/admin/posts/12',
    '/admin/preview/12',
    '/admin/settings/security',
    '/admin/settings/security?tab=sessions',
  ])('%s', async (path) => {
    expectPassThrough(await callProxy(path, validToken()));
  });

  it('통과 응답에도 noindex·no-store 헤더가 붙는다', async () => {
    expectAdminHeaders(await callProxy('/admin/posts', validToken()));
  });

  it('API·DB를 부르지 않는다(tokenVersion 폐기는 API 401로 처리된다)', async () => {
    await callProxy('/admin/posts', validToken());

    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('proxy: 유효한 jb_at으로 정확히 /admin 이면 글 목록으로 보낸다 (M3-11 판정 4)', () => {
  const POSTS_PATH = '/admin/posts';

  it.each([
    ['/admin', ''],
    ['/admin?from=oauth&x=1', '?from=oauth&x=1'],
  ])('%s → 307 같은 오리진 /admin/posts(쿼리 유지)', async (path, expectedSearch) => {
    const response = await callProxy(path, validToken());

    expect(response.status).toBe(TEMPORARY_REDIRECT);
    const target = redirectTarget(response);
    expect(target.origin).toBe(ORIGIN);
    expect(target.pathname).toBe(POSTS_PATH);
    expect(target.search).toBe(expectedSearch);
  });

  it('리다이렉트 응답에도 noindex·no-store 헤더가 붙고 location에 토큰이 없다', async () => {
    const token = validToken();
    const response = await callProxy('/admin', token);

    expectAdminHeaders(response);
    expect(response.headers.get('location') ?? '').not.toContain(token);
  });

  it('API·DB를 부르지 않는다', async () => {
    await callProxy('/admin', validToken());

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it.each([
    ['쿠키 없음', () => undefined],
    ['형식 오류', () => 'not-a-jwt'],
    ['만료', () => signAccessJwt(accessClaims({ exp: 1 }), SIGNING_DUMMY)],
    ['다른 서명 값', () => signAccessJwt(accessClaims(), OTHER_SIGNING_DUMMY)],
  ])('%s 이면 지금처럼 /admin/login?next=%%2Fadmin 이다', async (_case, makeToken) => {
    const response = await callProxy('/admin', makeToken());

    expectLoginRedirect(response, '/admin');
    expectAdminHeaders(response);
  });
});

describe('proxy: 로그인 페이지는 검사하지 않는다', () => {
  it.each(['/admin/login', '/admin/login?error=not_allowed', '/admin/login/callback-help'])(
    '쿠키 없이 %s → 통과',
    async (path) => {
      expectPassThrough(await callProxy(path));
    },
  );

  it('로그인 페이지 응답에도 noindex·no-store 헤더가 붙는다', async () => {
    expectAdminHeaders(await callProxy('/admin/login'));
  });

  it('무효한 쿠키가 있어도 로그인 페이지는 통과한다(리다이렉트 반복 없음)', async () => {
    expectPassThrough(await callProxy('/admin/login?next=%2Fadmin', 'not-a-jwt'));
  });
});

describe('proxy: 토큰 값을 로그·응답에 남기지 않는다', () => {
  it('거부·통과 어느 경우에도 console과 location에 토큰이 없다', async () => {
    const forged = signAccessJwt(accessClaims(), OTHER_SIGNING_DUMMY);
    const valid = validToken();

    const rejected = await callProxy('/admin', forged);
    await callProxy('/admin', valid);

    const logged = consoleSpies.flatMap((spy) => spy.mock.calls.flat().map(String)).join('\n');
    expect(logged).not.toContain(forged);
    expect(logged).not.toContain(valid);
    expect(logged).not.toContain(SIGNING_DUMMY);
    expect(rejected.headers.get('location') ?? '').not.toContain(forged);
  });
});
