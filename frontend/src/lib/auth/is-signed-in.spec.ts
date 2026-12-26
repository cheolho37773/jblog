// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { accessClaims, signAccessJwt } from '../../../e2e/fixtures/admin-auth';

/**
 * M4-08a ① 선작성: 서버용 로그인 확인 isSignedIn (지시서 동작 규약 14·18, "테스트 대상 인터페이스" lib/auth/is-signed-in.ts).
 * 미리보기 액션에서 옮긴 것이라 판정은 그대로다: 요청 쿠키 jb_at을 verifyAccessToken(env.server.JWT_ACCESS_SECRET)으로 확인한다.
 * 없음·형식 오류·다른 서명 값·만료·다른 쿠키 이름이면 false. 토큰 값은 기록하지 않는다.
 */

vi.mock('server-only', () => ({}));
// 명백한 더미 서명 값(32자 이상). 실제 값이 아니다.
const SIGNING_DUMMY = vi.hoisted(() => 'unit-dummy-signed-in-jwt-access-0123456789');
vi.mock('@/lib/env', () => ({
  env: {
    public: { NEXT_PUBLIC_SITE_URL: 'http://localhost:3000' },
    server: { JWT_ACCESS_SECRET: SIGNING_DUMMY },
  },
}));

const cookieJar = vi.hoisted(() => ({ values: new Map<string, string>() }));
vi.mock('next/headers', () => {
  const store = {
    get: (name: string) => {
      const value = cookieJar.values.get(name);
      return value === undefined ? undefined : { name, value };
    },
    has: (name: string) => cookieJar.values.has(name),
    getAll: () => [...cookieJar.values].map(([name, value]) => ({ name, value })),
  };
  return { cookies: vi.fn(() => Object.assign(Promise.resolve(store), store)) };
});

const OTHER_SIGNING_DUMMY = 'unit-dummy-other-signed-in-signing-0123456789';

async function loadIsSignedIn(): Promise<() => Promise<boolean>> {
  const path = './is-signed-in';
  const loaded = (await import(/* @vite-ignore */ path)) as { isSignedIn?: () => Promise<boolean> };
  if (!loaded.isSignedIn) throw new Error('isSignedIn이 없다');
  return loaded.isSignedIn;
}

let consoleSpies: ReturnType<typeof vi.spyOn>[];

beforeEach(() => {
  cookieJar.values.clear();
  consoleSpies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
    vi.spyOn(console, level).mockImplementation(() => {}),
  );
});

afterEach(() => consoleSpies.forEach((spy) => spy.mockRestore()));

describe('isSignedIn', () => {
  it('유효한 jb_at이면 true다', async () => {
    cookieJar.values.set('jb_at', signAccessJwt(accessClaims(), SIGNING_DUMMY));
    const isSignedIn = await loadIsSignedIn();

    expect(await isSignedIn()).toBe(true);
  });

  it.each<[string, () => string | undefined]>([
    ['쿠키 없음', () => undefined],
    ['형식 오류', () => 'not-a-jwt'],
    ['다른 서명 값', () => signAccessJwt(accessClaims(), OTHER_SIGNING_DUMMY)],
    ['만료', () => signAccessJwt(accessClaims({ exp: 1 }), SIGNING_DUMMY)],
  ])('%s이면 false다', async (_name, token) => {
    const value = token();
    if (value !== undefined) cookieJar.values.set('jb_at', value);
    const isSignedIn = await loadIsSignedIn();

    expect(await isSignedIn()).toBe(false);
  });

  it('다른 이름의 쿠키(jb_rt)에 유효한 토큰이 있어도 false다', async () => {
    cookieJar.values.set('jb_rt', signAccessJwt(accessClaims(), SIGNING_DUMMY));
    const isSignedIn = await loadIsSignedIn();

    expect(await isSignedIn()).toBe(false);
  });

  it('토큰 값을 로그에 남기지 않는다', async () => {
    const token = signAccessJwt(accessClaims(), SIGNING_DUMMY);
    const isSignedIn = await loadIsSignedIn();

    cookieJar.values.set('jb_at', token);
    await isSignedIn();
    cookieJar.values.set('jb_at', `${token}x`);
    await isSignedIn();

    for (const spy of consoleSpies) {
      expect(JSON.stringify(spy.mock.calls)).not.toContain(token);
    }
  });
});
