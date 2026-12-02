import { describe, expect, it } from 'vitest';

/**
 * M3-10 ① 선작성: 로그인 뒤 돌아갈 주소(next) 정리 (지시서 동작 규약 4).
 * 열린 리다이렉트를 막는다. /admin으로 시작하는 같은 사이트 경로만 받고 나머지는 /admin으로 바꾼다.
 */

const DEFAULT_PATH = '/admin';

type SafeNextPath = (raw: string | null | undefined) => string;

async function loadSafeNextPath(): Promise<SafeNextPath> {
  const path = './next-path';
  const loaded = (await import(/* @vite-ignore */ path)) as { safeNextPath?: SafeNextPath };
  if (!loaded.safeNextPath) throw new Error('safeNextPath가 없다');
  return loaded.safeNextPath;
}

describe('safeNextPath: 관리자 경로는 그대로 받는다', () => {
  it.each([
    '/admin',
    '/admin/settings/security',
    '/admin/settings/security?tab=sessions',
    '/admin?from=login',
    '/admin/posts/12/edit',
  ])('%s', async (raw) => {
    expect((await loadSafeNextPath())(raw)).toBe(raw);
  });
});

describe('safeNextPath: 값이 없으면 기본값', () => {
  it.each([
    ['null', null],
    ['undefined', undefined],
    ['빈 문자열', ''],
  ])('%s → /admin', async (_case, raw) => {
    expect((await loadSafeNextPath())(raw)).toBe(DEFAULT_PATH);
  });
});

describe('safeNextPath: 열린 리다이렉트·우회는 /admin으로 바꾼다', () => {
  it.each([
    ['프로토콜 상대 주소', '//evil.example'],
    ['프로토콜 상대 주소 + /admin', '//evil.example/admin'],
    ['역슬래시 우회', '/\\evil.example'],
    ['역슬래시 우회 + /admin', '/\\evil.example/admin'],
    ['절대 주소', 'https://evil.example/admin'],
    ['같은 오리진이라도 절대 주소', 'http://localhost:3000/admin'],
    ['javascript 스킴', 'javascript:alert(1)'],
    ['data 스킴', 'data:text/html,<script>alert(1)</script>'],
    ['탭 문자 삽입(브라우저가 지워 //가 된다)', '/\t/evil.example'],
    ['인코딩한 //', '/%2F%2Fevil.example'],
    ['인코딩한 /\\', '/%5Cevil.example'],
    ['슬래시 없는 상대 경로', 'admin'],
  ])('%s: %s', async (_case, raw) => {
    expect((await loadSafeNextPath())(raw)).toBe(DEFAULT_PATH);
  });
});

describe('safeNextPath: /admin 밖의 같은 사이트 경로는 /admin으로 바꾼다', () => {
  it.each([
    ['루트', '/'],
    ['공개 글', '/blog/some-post'],
    ['/admin 접두어만 같은 다른 경로', '/administrator'],
    ['/admin 접두어 + 문자', '/admin-panel'],
    ['상위 경로로 벗어남', '/admin/../blog'],
    ['인코딩한 상위 경로로 벗어남', '/admin/%2E%2E/blog'],
    ['인코딩한 슬래시·상위 경로로 벗어남', '/admin%2F..%2F..%2Fblog'],
  ])('%s: %s', async (_case, raw) => {
    expect((await loadSafeNextPath())(raw)).toBe(DEFAULT_PATH);
  });
});

describe('safeNextPath: 로그인 페이지 자체로는 돌아가지 않는다', () => {
  it.each(['/admin/login', '/admin/login?next=/admin', '/admin/login/', '/admin/login#top'])(
    '%s → /admin',
    async (raw) => {
      expect((await loadSafeNextPath())(raw)).toBe(DEFAULT_PATH);
    },
  );
});

describe('safeNextPath: 결과는 언제나 /admin으로 시작하는 같은 사이트 경로다', () => {
  it.each([
    '//evil.example',
    'https://evil.example',
    '/\\evil.example',
    '/admin/settings/security?x=1',
    '%2F%2Fevil.example',
    '/admin/%2F%2Fevil.example',
  ])('%s', async (raw) => {
    const result = (await loadSafeNextPath())(raw);
    const resolved = new URL(result, 'http://site.dummy.invalid');

    expect(result.startsWith('/')).toBe(true);
    expect(result.startsWith('//')).toBe(false);
    expect(resolved.origin).toBe('http://site.dummy.invalid');
    expect(resolved.pathname === '/admin' || resolved.pathname.startsWith('/admin/')).toBe(true);
  });
});
