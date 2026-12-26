// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { accessClaims, signAccessJwt } from '../../../../e2e/fixtures/admin-auth';

/**
 * M4-08a ① 선작성: 로고 검색·조회 서버 액션 searchTechIconsAction·lookupTechIconsAction (지시서 동작 규약 14).
 * - 요청마다 jb_at 쿠키를 직접 확인한다. 아니면 { ok: false, reason: 'unauthorized' }(검색·조회는 하지 않는다).
 * - 인자의 타입·길이·개수를 믿지 않고 검사해 { ok: false, reason: 'invalid' }: 검색어는 문자열 100자까지, 키 목록은 문자열 배열 200개까지.
 * - 성공은 { ok: true, icons }. 쿠키 값은 기록하지 않는다.
 * next/headers·@/lib/env만 모의하고 verifyAccessToken·simple-icons는 실제를 쓴다.
 */

vi.mock('server-only', () => ({}));
const SIGNING_DUMMY = vi.hoisted(() => 'unit-dummy-tech-icon-jwt-access-0123456789');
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

type TechIconOption = { key: string; title: string; path: string };
type Result =
  { ok: true; icons: TechIconOption[] } | { ok: false; reason: 'unauthorized' | 'invalid' };
interface ActionsModule {
  searchTechIconsAction: (query: unknown) => Promise<Result>;
  lookupTechIconsAction: (keys: unknown) => Promise<Result>;
}

async function load(): Promise<ActionsModule> {
  const path = './tech-icon-actions';
  return (await import(/* @vite-ignore */ path)) as ActionsModule;
}

const OTHER_SIGNING_DUMMY = 'unit-dummy-other-tech-icon-signing-0123456789';
const MAX_QUERY = 100;
const MAX_KEYS = 200;
const signIn = () => cookieJar.values.set('jb_at', signAccessJwt(accessClaims(), SIGNING_DUMMY));

let consoleSpies: ReturnType<typeof vi.spyOn>[];

beforeEach(() => {
  cookieJar.values.clear();
  consoleSpies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
    vi.spyOn(console, level).mockImplementation(() => {}),
  );
});

afterEach(() => consoleSpies.forEach((spy) => spy.mockRestore()));

describe('searchTechIconsAction', () => {
  it('로그인했으면 { ok: true, icons }로 검색 결과를 준다', async () => {
    signIn();
    const { searchTechIconsAction } = await load();

    const result = await searchTechIconsAction('react');

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.icons[0]).toMatchObject({ key: 'react', title: 'React' });
      expect(result.icons[0]!.path.length).toBeGreaterThan(10);
      expect(result.icons.length).toBeLessThanOrEqual(12);
    }
  });

  it.each<[string, () => string | undefined]>([
    ['쿠키 없음', () => undefined],
    ['형식 오류', () => 'not-a-jwt'],
    ['다른 서명 값', () => signAccessJwt(accessClaims(), OTHER_SIGNING_DUMMY)],
    ['만료', () => signAccessJwt(accessClaims({ exp: 1 }), SIGNING_DUMMY)],
  ])('%s이면 unauthorized다', async (_name, token) => {
    const value = token();
    if (value !== undefined) cookieJar.values.set('jb_at', value);
    const { searchTechIconsAction } = await load();

    expect(await searchTechIconsAction('react')).toEqual({ ok: false, reason: 'unauthorized' });
  });

  it('쿠키가 없으면 인자가 잘못돼도 invalid가 아니라 unauthorized다(확인이 먼저)', async () => {
    const { searchTechIconsAction } = await load();

    expect(await searchTechIconsAction(123)).toEqual({ ok: false, reason: 'unauthorized' });
  });

  it('검색어 100자는 검색하고 101자는 invalid다', async () => {
    signIn();
    const { searchTechIconsAction } = await load();

    expect((await searchTechIconsAction('a'.repeat(MAX_QUERY))).ok).toBe(true);
    expect(await searchTechIconsAction('a'.repeat(MAX_QUERY + 1))).toEqual({
      ok: false,
      reason: 'invalid',
    });
  });

  it.each<[string, unknown]>([
    ['숫자', 123],
    ['null', null],
    ['undefined', undefined],
    ['객체', { query: 'react' }],
    ['배열', ['react']],
  ])('문자열이 아니면(%s) invalid다', async (_name, input) => {
    signIn();
    const { searchTechIconsAction } = await load();

    expect(await searchTechIconsAction(input)).toEqual({ ok: false, reason: 'invalid' });
  });

  it('앞뒤 공백을 뺀 값이 비면 빈 결과다(오류가 아니다)', async () => {
    signIn();
    const { searchTechIconsAction } = await load();

    expect(await searchTechIconsAction('   ')).toEqual({ ok: true, icons: [] });
  });

  it('쿠키 값을 로그에 남기지 않는다', async () => {
    const token = signAccessJwt(accessClaims(), SIGNING_DUMMY);
    cookieJar.values.set('jb_at', token);
    const { searchTechIconsAction } = await load();

    await searchTechIconsAction('react');
    cookieJar.values.set('jb_at', `${token}x`);
    await searchTechIconsAction('react');

    for (const spy of consoleSpies) {
      expect(JSON.stringify(spy.mock.calls)).not.toContain(token);
    }
  });
});

describe('lookupTechIconsAction', () => {
  it('로그인했으면 있는 키만 받은 순서로 준다', async () => {
    signIn();
    const { lookupTechIconsAction } = await load();

    const result = await lookupTechIconsAction(['typescript', 'java', 'react']);

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.icons.map((icon) => icon.key)).toEqual(['typescript', 'react']);
  });

  it.each<[string, () => string | undefined]>([
    ['쿠키 없음', () => undefined],
    ['형식 오류', () => 'not-a-jwt'],
    ['다른 서명 값', () => signAccessJwt(accessClaims(), OTHER_SIGNING_DUMMY)],
    ['만료', () => signAccessJwt(accessClaims({ exp: 1 }), SIGNING_DUMMY)],
  ])('%s이면 unauthorized다', async (_name, token) => {
    const value = token();
    if (value !== undefined) cookieJar.values.set('jb_at', value);
    const { lookupTechIconsAction } = await load();

    expect(await lookupTechIconsAction(['react'])).toEqual({ ok: false, reason: 'unauthorized' });
  });

  it('키 200개는 조회하고 201개는 invalid다', async () => {
    signIn();
    const { lookupTechIconsAction } = await load();

    expect((await lookupTechIconsAction(Array(MAX_KEYS).fill('react'))).ok).toBe(true);
    expect(await lookupTechIconsAction(Array(MAX_KEYS + 1).fill('react'))).toEqual({
      ok: false,
      reason: 'invalid',
    });
  });

  it.each<[string, unknown]>([
    ['문자열', 'react'],
    ['null', null],
    ['객체', { 0: 'react' }],
    ['숫자가 든 배열', ['react', 1]],
    ['null이 든 배열', ['react', null]],
    ['중첩 배열', [['react']]],
  ])('문자열 배열이 아니면(%s) invalid다', async (_name, input) => {
    signIn();
    const { lookupTechIconsAction } = await load();

    expect(await lookupTechIconsAction(input)).toEqual({ ok: false, reason: 'invalid' });
  });

  it('빈 배열은 빈 결과다', async () => {
    signIn();
    const { lookupTechIconsAction } = await load();

    expect(await lookupTechIconsAction([])).toEqual({ ok: true, icons: [] });
  });
});
