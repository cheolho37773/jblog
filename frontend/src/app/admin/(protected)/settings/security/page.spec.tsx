import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { components } from '@/generated/api-types';
import {
  emptyResponse,
  errorResponse,
  hasCsrfHeader,
  installFakeBroadcastChannel,
  installHttpMock,
  jsonResponse,
  mockLocation,
  polyfillDialog,
  type LocationMock,
  type RecordedCall,
} from '../../../../../../test/admin/browser-mocks';
import {
  createQueryWrapper,
  navigatedPaths,
  pathnameOf,
  sleep,
} from '../../../../../../test/admin/render-admin';

/**
 * M3-10 ① 선작성: 보안 설정 /admin/settings/security (지시서 동작 규약 11).
 * GET /api/admin/security 로 로그인 기록·활성 세션을 보이고, 다른 세션 "폐기"(확인창 → DELETE → 다시 조회),
 * "모든 기기에서 로그아웃"(확인창 → POST /api/auth/logout?all=true → /admin/login)을 한다.
 * jsdom에는 <dialog>.showModal이 없어 열림 상태만 흉내 낸다(포커스 이동·Esc 닫기는 풀스택 E2E에서 본다).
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
}));

vi.mock('next/navigation', () => ({
  useRouter: () => nav.router,
  usePathname: () => '/admin/settings/security',
  useSearchParams: () => new URLSearchParams(),
}));

type Overview = components['schemas']['SecurityOverviewDto'];

const SECURITY_PATH = '/api/admin/security';
const LOGOUT_PATH = '/api/auth/logout';
const LOGIN_PATH = '/admin/login';
const SESSION_PREFIX = '/api/admin/security/sessions/';
const CURRENT_SESSION_LABEL = '현재 세션';

// 16:30Z는 서울(UTC+9)로 다음 날 01:30이다. UTC 그대로 보이면 표시가 틀린 것이다.
const AUDIT_TIME = '2026-11-30T16:30:00.000Z';
const SESSION_IDS = {
  current: '11111111-1111-4111-8111-111111111111',
  laptop: '22222222-2222-4222-8222-222222222222',
  phone: '33333333-3333-4333-8333-333333333333',
};

const OVERVIEW: Overview = {
  loginAudits: [
    {
      id: '3',
      createdAt: AUDIT_TIME,
      result: 'SUCCESS',
      githubLogin: 'dummy-admin-login',
      userAgent: 'Mozilla/5.0 (dummy-ua-success)',
    },
    {
      id: '2',
      createdAt: '2026-11-29T01:00:00.000Z',
      result: 'DENIED',
      githubLogin: 'dummy-intruder-login',
      userAgent: 'dummy-ua-denied',
    },
    {
      id: '1',
      createdAt: '2026-11-28T01:00:00.000Z',
      result: 'ERROR',
      githubLogin: null,
      userAgent: null,
    },
  ],
  sessions: [
    {
      id: SESSION_IDS.current,
      createdAt: AUDIT_TIME,
      expiresAt: '2026-12-07T16:30:00.000Z',
      current: true,
    },
    {
      id: SESSION_IDS.laptop,
      createdAt: '2026-11-29T01:00:00.000Z',
      expiresAt: '2026-12-06T01:00:00.000Z',
      current: false,
    },
    {
      id: SESSION_IDS.phone,
      createdAt: '2026-11-28T01:00:00.000Z',
      expiresAt: '2026-12-05T01:00:00.000Z',
      current: false,
    },
  ],
};

const OTHER_SESSION_PATHS = [SESSION_IDS.laptop, SESSION_IDS.phone].map(
  (id) => `${SESSION_PREFIX}${id}`,
);

async function loadSecurityPage(): Promise<ComponentType> {
  const path = './page';
  const loaded = (await import(/* @vite-ignore */ path)) as { default?: ComponentType };
  if (!loaded.default) throw new Error('보안 설정 페이지(default export)가 없다');
  return loaded.default;
}

let location: LocationMock;

async function renderSecurity() {
  location = mockLocation('/admin/settings/security');
  const [SecurityPage, wrap] = await Promise.all([loadSecurityPage(), createQueryWrapper()]);
  return render(wrap(<SecurityPage />));
}

type Reply = (call: RecordedCall) => Response | Promise<Response>;

function respond({
  overview = () => jsonResponse(200, OVERVIEW),
  revoke,
  logout,
}: {
  overview?: Reply;
  revoke?: Reply;
  logout?: Reply;
}) {
  http.respondWith((call) => {
    const path = call.path.split('?')[0] ?? '';
    if (call.method === 'GET' && path === SECURITY_PATH) return overview(call);
    if (call.method === 'DELETE' && path.startsWith(SESSION_PREFIX) && revoke) return revoke(call);
    if (call.method === 'POST' && path === LOGOUT_PATH && logout) return logout(call);
    return errorResponse(500, 'UNPLANNED');
  });
}

const overviewCalls = () => http.callsTo(SECURITY_PATH, 'GET');
const deleteCalls = () => http.calls.filter((call) => call.method === 'DELETE');
const revokeButtons = () => screen.findAllByRole('button', { name: '폐기' });

async function openRevokeDialog() {
  const [first] = await revokeButtons();
  await userEvent.click(first!);
  return screen.findByRole('dialog');
}

beforeAll(() => {
  polyfillDialog();
});

beforeEach(() => {
  http.reset();
  installFakeBroadcastChannel();
  Reflect.deleteProperty(navigator, 'locks');
});

afterEach(() => {
  location?.restore();
});

describe('보안 설정: 로그인 기록', () => {
  it('GitHub 로그인·User-Agent를 보이고 로그인이 없으면 "-"로 보인다', async () => {
    respond({});
    await renderSecurity();

    expect(await screen.findByText('dummy-admin-login')).toBeInTheDocument();
    expect(screen.getByText('dummy-intruder-login')).toBeInTheDocument();
    expect(screen.getByText('Mozilla/5.0 (dummy-ua-success)')).toBeInTheDocument();
    expect(screen.getByText('dummy-ua-denied')).toBeInTheDocument();
    expect(screen.getAllByText('-').length).toBeGreaterThan(0);
  });

  it('결과(SUCCESS·DENIED·ERROR)를 세 건 모두 구분해 보인다', async () => {
    respond({});
    const { container } = await renderSecurity();
    await screen.findByText('dummy-admin-login');

    const text = container.textContent ?? '';
    const shown = (labels: RegExp) => labels.test(text);
    expect(shown(/SUCCESS|성공/)).toBe(true);
    expect(shown(/DENIED|거부/)).toBe(true);
    expect(shown(/ERROR|오류|실패/)).toBe(true);
  });

  it('시각을 ko-KR·Asia/Seoul로 보인다(16:30Z → 다음 날 01:30)', async () => {
    respond({});
    const { container } = await renderSecurity();
    await screen.findByText('dummy-admin-login');

    const text = container.textContent ?? '';
    expect(text).toMatch(/2026\D{1,3}12\D{1,3}0?1\D/);
    expect(text).toMatch(/(오전\s*0?1:30|\b01:30)/);
    expect(text).not.toMatch(/16:30|오후\s*4:30/);
  });
});

describe('보안 설정: 활성 세션', () => {
  it('지금 세션에는 "현재 세션"을 보이고 폐기 버튼은 현재가 아닌 세션에만 있다', async () => {
    respond({});
    await renderSecurity();

    expect(await screen.findByText(CURRENT_SESSION_LABEL)).toBeInTheDocument();
    expect(await revokeButtons()).toHaveLength(2);
  });

  it('"폐기" → 확인창 "취소"면 요청하지 않고 확인창이 닫힌다', async () => {
    respond({ revoke: () => emptyResponse(204) });
    await renderSecurity();

    const dialog = await openRevokeDialog();
    expect(within(dialog).getByRole('button', { name: '확인' })).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: '취소' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await sleep(50);
    expect(deleteCalls()).toHaveLength(0);
  });

  it('"폐기" → "확인"이면 DELETE /api/admin/security/sessions/{id}(CSRF 헤더) 뒤 목록을 다시 조회한다', async () => {
    respond({ revoke: () => emptyResponse(204) });
    await renderSecurity();

    const dialog = await openRevokeDialog();
    await userEvent.click(within(dialog).getByRole('button', { name: '확인' }));

    await waitFor(() => expect(deleteCalls()).toHaveLength(1));
    const [revoke] = deleteCalls();
    expect(OTHER_SESSION_PATHS).toContain(revoke?.path);
    expect(hasCsrfHeader(revoke!)).toBe(true);
    await waitFor(() => expect(overviewCalls().length).toBeGreaterThanOrEqual(2));
  });

  it('현재 세션은 폐기 요청 대상이 되지 않는다', async () => {
    respond({ revoke: () => emptyResponse(204) });
    await renderSecurity();

    for (const button of await revokeButtons()) {
      await userEvent.click(button);
      const dialog = await screen.findByRole('dialog');
      await userEvent.click(within(dialog).getByRole('button', { name: '확인' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    }

    expect(deleteCalls().map((call) => call.path)).not.toContain(
      `${SESSION_PREFIX}${SESSION_IDS.current}`,
    );
  });

  it('폐기가 404면 화면에 알리고 목록은 그대로 보인다', async () => {
    respond({ revoke: () => errorResponse(404, 'SESSION_NOT_FOUND') });
    await renderSecurity();

    const dialog = await openRevokeDialog();
    await userEvent.click(within(dialog).getByRole('button', { name: '확인' }));

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByText(CURRENT_SESSION_LABEL)).toBeInTheDocument();
  });
});

describe('보안 설정: 모든 기기에서 로그아웃', () => {
  it('확인창 "확인" → POST /api/auth/logout?all=true(CSRF 헤더) → /admin/login 으로 이동한다', async () => {
    respond({ logout: () => emptyResponse(204) });
    await renderSecurity();

    await userEvent.click(await screen.findByRole('button', { name: '모든 기기에서 로그아웃' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: '확인' }));

    await waitFor(() =>
      expect(navigatedPaths(nav.router, location.visits).map(pathnameOf)).toContain(LOGIN_PATH),
    );
    const [logout] = http.callsTo(LOGOUT_PATH, 'POST');
    expect(new URL(logout!.path, 'http://localhost').searchParams.get('all')).toBe('true');
    expect(hasCsrfHeader(logout!)).toBe(true);
  });

  it('확인창 "취소"면 요청하지 않는다', async () => {
    respond({ logout: () => emptyResponse(204) });
    await renderSecurity();

    await userEvent.click(await screen.findByRole('button', { name: '모든 기기에서 로그아웃' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: '취소' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(http.callsTo(LOGOUT_PATH, 'POST')).toHaveLength(0);
  });
});

describe('보안 설정: 모든 기기 로그아웃 실패 (④ 보강)', () => {
  it('logout?all=true가 204가 아니면 이동하지 않고 role="alert"로 알리며 목록은 남는다', async () => {
    respond({ logout: () => errorResponse(500, 'INTERNAL_ERROR') });
    await renderSecurity();

    await userEvent.click(await screen.findByRole('button', { name: '모든 기기에서 로그아웃' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: '확인' }));

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(navigatedPaths(nav.router, location.visits)).toEqual([]);
    expect(screen.getByText(CURRENT_SESSION_LABEL)).toBeInTheDocument();
  });
});

describe('보안 설정: 오류·접근성', () => {
  it('목록 조회가 500이면 화면에 알리고 깨지지 않는다', async () => {
    respond({ overview: () => errorResponse(500, 'INTERNAL_ERROR') });
    await renderSecurity();

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument();
  });

  it('h1 제목이 있다', async () => {
    respond({});
    await renderSecurity();

    expect(await screen.findByRole('heading', { level: 1 })).toBeInTheDocument();
  });
});
