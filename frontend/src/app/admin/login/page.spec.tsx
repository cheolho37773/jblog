import { render, screen, waitFor } from '@testing-library/react';
import { Suspense, type ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  emptyResponse,
  errorResponse,
  hasCsrfHeader,
  installFakeBroadcastChannel,
  installHttpMock,
  mockLocation,
  pendingForever,
  type LocationMock,
} from '../../../../test/admin/browser-mocks';
import { navigatedPaths, replacedPaths, sleep } from '../../../../test/admin/render-admin';

/**
 * M3-10 ① 선작성: /admin/login (지시서 동작 규약 5).
 * - error 쿼리가 있으면 문구만 보이고 조용한 refresh는 하지 않는다.
 * - 없으면 POST /api/auth/refresh 를 1번 조용히 시도: 204 → safeNextPath(next)로 replace 이동,
 *   409 REFRESH_IN_PROGRESS → 1초 뒤 같은 곳으로, 그 밖 → "GitHub로 로그인" 링크(/api/auth/github).
 * 쿼리는 useSearchParams와 page props(searchParams Promise) 둘 다로 넣는다(구현이 어느 쪽을 써도 같게).
 */

const http = installHttpMock();

const nav = vi.hoisted(() => ({
  router: {
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
    prefetch: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
  },
  searchParams: new URLSearchParams(),
  pathname: '/admin/login',
}));

vi.mock('next/navigation', () => ({
  useRouter: () => nav.router,
  useSearchParams: () => nav.searchParams,
  usePathname: () => nav.pathname,
  redirect: vi.fn(),
}));

const REFRESH_PATH = '/api/auth/refresh';
const GITHUB_LOGIN_HREF = '/api/auth/github';
const GITHUB_LINK_NAME = 'GitHub로 로그인';
const NOT_ALLOWED_TEXT = '허용되지 않은 계정입니다.';
const FAILED_TEXT = '로그인에 실패했습니다. 다시 시도해 주세요.';
const IN_PROGRESS_WAIT_MS = 1000;
// 조용한 refresh가 "일어나지 않음"을 확인할 때 기다리는 시간.
const SETTLE_MS = 150;

type PageProps = { searchParams: Promise<Record<string, string>> };

async function loadLoginPage(): Promise<ComponentType<PageProps>> {
  const path = './page';
  const loaded = (await import(/* @vite-ignore */ path)) as { default?: ComponentType<PageProps> };
  if (!loaded.default) throw new Error('로그인 페이지(default export)가 없다');
  return loaded.default;
}

let location: LocationMock;

async function renderLogin(query: string) {
  nav.searchParams = new URLSearchParams(query);
  location = mockLocation(`/admin/login${query ? `?${query}` : ''}`);
  const LoginPage = await loadLoginPage();
  const searchParams = Promise.resolve(Object.fromEntries(nav.searchParams));
  return render(
    <Suspense fallback={null}>
      <LoginPage searchParams={searchParams} />
    </Suspense>,
  );
}

const refreshCalls = () => http.callsTo(REFRESH_PATH, 'POST');
const navigations = () => navigatedPaths(nav.router, location.visits);
const githubLink = () => screen.findByRole('link', { name: GITHUB_LINK_NAME });

beforeEach(() => {
  http.reset();
  installFakeBroadcastChannel();
  Reflect.deleteProperty(navigator, 'locks');
});

afterEach(() => {
  location?.restore();
});

describe('/admin/login: OAuth 실패 문구 (조용한 refresh 없음)', () => {
  it.each([
    ['not_allowed', NOT_ALLOWED_TEXT],
    ['failed', FAILED_TEXT],
  ])('?error=%s → "%s" 와 GitHub 로그인 링크를 보이고 refresh 하지 않는다', async (code, text) => {
    await renderLogin(`error=${code}`);

    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(await githubLink()).toHaveAttribute('href', GITHUB_LOGIN_HREF);
    await sleep(SETTLE_MS);
    expect(refreshCalls()).toHaveLength(0);
    expect(navigations()).toEqual([]);
  });

  it('error가 있으면 next가 있어도 이동하지 않는다', async () => {
    await renderLogin('error=not_allowed&next=%2Fadmin%2Fsettings%2Fsecurity');

    await screen.findByText(NOT_ALLOWED_TEXT);
    await sleep(SETTLE_MS);
    expect(navigations()).toEqual([]);
  });
});

describe('/admin/login: 모르는 error 코드 (④ 보강)', () => {
  it('모르는 코드도 실패 문구를 보이고 refresh 하지 않으며, 코드 문자열을 화면에 그대로 내지 않는다', async () => {
    const unknownCode = 'unknown_dummy_code';
    const { container } = await renderLogin(`error=${unknownCode}`);

    expect(await screen.findByText(FAILED_TEXT)).toBeInTheDocument();
    await sleep(SETTLE_MS);
    expect(refreshCalls()).toHaveLength(0);
    expect(container.textContent).not.toContain(unknownCode);
  });
});

describe('/admin/login: 조용한 refresh', () => {
  it('확인 중에는 aria-live="polite" 상태 문구가 있고 GitHub 링크는 아직 없다', async () => {
    http.respondWith(() => pendingForever());
    const { container } = await renderLogin('next=%2Fadmin');

    await waitFor(() => expect(refreshCalls()).toHaveLength(1));
    const live = container.querySelector('[aria-live="polite"]');
    expect(live).not.toBeNull();
    expect(live?.textContent?.trim()).not.toBe('');
    expect(screen.queryByRole('link', { name: GITHUB_LINK_NAME })).toBeNull();
  });

  it('POST /api/auth/refresh 를 CSRF 헤더로 정확히 1번 보낸다', async () => {
    http.respondWith(() => errorResponse(401, 'UNAUTHORIZED'));
    await renderLogin('');

    await githubLink();
    await sleep(SETTLE_MS);
    const calls = refreshCalls();
    expect(calls).toHaveLength(1);
    expect(hasCsrfHeader(calls[0]!)).toBe(true);
  });

  it.each([
    [
      'next 경로',
      'next=%2Fadmin%2Fsettings%2Fsecurity%3Ftab%3Dsessions',
      '/admin/settings/security?tab=sessions',
    ],
    ['next 없음', '', '/admin'],
    ['외부 주소 next', 'next=%2F%2Fevil.example', '/admin'],
    ['로그인 페이지 next', 'next=%2Fadmin%2Flogin', '/admin'],
  ])('204면 %s → %s 로 replace 이동한다', async (_case, query, expected) => {
    http.respondWith(() => emptyResponse(204));
    await renderLogin(query);

    await waitFor(() => expect(replacedPaths(nav.router, location.replaced)).toEqual([expected]));
    expect(navigations()).toEqual([expected]);
  });

  it('409 REFRESH_IN_PROGRESS면 바로 이동하지 않고 1초 뒤 next로 이동한다', async () => {
    http.respondWith(() => errorResponse(409, 'REFRESH_IN_PROGRESS'));
    await renderLogin('next=%2Fadmin%2Fsettings%2Fsecurity');

    await waitFor(() => expect(refreshCalls()).toHaveLength(1));
    await sleep(IN_PROGRESS_WAIT_MS / 2);
    expect(navigations()).toEqual([]);

    await waitFor(() => expect(navigations()).toEqual(['/admin/settings/security']), {
      timeout: IN_PROGRESS_WAIT_MS * 2,
    });
    expect(refreshCalls()).toHaveLength(1);
  });

  it.each([
    ['401', () => errorResponse(401, 'UNAUTHORIZED')],
    ['403', () => errorResponse(403, 'CSRF_REQUIRED')],
    ['500', () => errorResponse(500, 'INTERNAL_ERROR')],
    ['네트워크 오류', () => Promise.reject(new TypeError('Failed to fetch'))],
  ])('refresh가 %s 이면 "GitHub로 로그인" 링크를 보이고 이동하지 않는다', async (_case, reply) => {
    http.respondWith(reply);
    await renderLogin('next=%2Fadmin');

    expect(await githubLink()).toHaveAttribute('href', GITHUB_LOGIN_HREF);
    await sleep(SETTLE_MS);
    expect(navigations()).toEqual([]);
    expect(refreshCalls()).toHaveLength(1);
  });
});

describe('/admin/login: 접근성 기본', () => {
  it('h1 제목이 있다', async () => {
    http.respondWith(() => errorResponse(401, 'UNAUTHORIZED'));
    await renderLogin('');

    expect(await screen.findByRole('heading', { level: 1 })).toBeInTheDocument();
  });
});
