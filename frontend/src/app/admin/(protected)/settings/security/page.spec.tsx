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
import { formatDateTime } from '@/lib/format-date-time';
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

describe('보안 설정: 모두 로그아웃 (카드 "모든 기기에서 로그아웃")', () => {
  it('확인창 "확인" → POST /api/auth/logout?all=true(CSRF 헤더) → /admin/login 으로 이동한다', async () => {
    respond({ logout: () => emptyResponse(204) });
    await renderSecurity();

    await userEvent.click(await screen.findByRole('button', { name: '모두 로그아웃' }));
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

    await userEvent.click(await screen.findByRole('button', { name: '모두 로그아웃' }));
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

    await userEvent.click(await screen.findByRole('button', { name: '모두 로그아웃' }));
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

// ---- M4-U9a ① 선작성: 새 배치 (규약 8~13) ----

const SUBTITLE = '최근 로그인 기록과 로그인된 기기를 확인합니다.';
const follows = (earlier: Element, later: Element) =>
  Boolean(earlier.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING);
const h2 = (name: string) => screen.findByRole('heading', { level: 2, name });
const cardAround = (inner: HTMLElement) =>
  inner.closest<HTMLElement>('[class*="border-admin-line"]');
const sessionRowOf = (button: HTMLElement) => button.closest('li') as HTMLElement;

describe('보안 설정: 제목 줄과 순서 (규약 8·9)', () => {
  it('h1 "보안 설정"(text-admin-title)과 안내(text-b5·muted)가 있다', async () => {
    respond({});
    await renderSecurity();

    const title = await screen.findByRole('heading', { level: 1, name: '보안 설정' });
    expect(title.className).toContain('text-admin-title');
    const subtitle = screen.getByText(SUBTITLE);
    expect(subtitle.className).toContain('text-b5');
    expect(subtitle.className).toContain('text-muted');
    expect(follows(title, subtitle)).toBe(true);
  });

  it('오류·불러오는 중 안내는 제목 줄 아래에 보인다', async () => {
    respond({ overview: () => errorResponse(500, 'INTERNAL_ERROR') });
    await renderSecurity();

    const alert = await screen.findByRole('alert');
    expect(follows(screen.getByText(SUBTITLE), alert)).toBe(true);
  });

  it('순서는 활성 세션 → 최근 로그인 기록 → 모든 기기에서 로그아웃이다(옛 순서와 반대)', async () => {
    respond({});
    await renderSecurity();

    const sessions = await h2('활성 세션');
    const audits = await h2('최근 로그인 기록');
    const logoutAll = await h2('모든 기기에서 로그아웃');
    expect(follows(sessions, audits)).toBe(true);
    expect(follows(audits, logoutAll)).toBe(true);
    expect(screen.getAllByRole('heading', { level: 2 }).map((item) => item.textContent)).toEqual([
      '활성 세션',
      '최근 로그인 기록',
      '모든 기기에서 로그아웃',
    ]);
  });

  it('활성 세션과 모든 기기 로그아웃은 카드이고, 최근 로그인 기록 표는 카드로 감싸지 않는다', async () => {
    respond({});
    await renderSecurity();

    expect(cardAround(await h2('활성 세션'))).not.toBeNull();
    expect(cardAround(await h2('모든 기기에서 로그아웃'))).not.toBeNull();
    const audits = await h2('최근 로그인 기록');
    expect(cardAround(audits)).toBeNull();
    expect(cardAround(screen.getByRole('region', { name: '로그인 기록' }))).toBeNull();
  });
});

describe('보안 설정: 활성 세션 카드 (규약 10)', () => {
  it('줄마다 "<생성 시각> 로그인"(text-b5-medium·strong)과 "<만료 시각> 만료"(text-b5·muted)를 formatDateTime으로 보인다', async () => {
    respond({});
    await renderSecurity();
    await h2('활성 세션');

    for (const session of OVERVIEW.sessions) {
      const created = screen.getByText(`${formatDateTime(session.createdAt)} 로그인`, {
        selector: 'li *',
      });
      expect(created.className).toContain('text-b5-medium');
      expect(created.className).toContain('text-strong');
      const expires = screen.getByText(`${formatDateTime(session.expiresAt)} 만료`);
      expect(expires.className).toContain('text-b5');
      expect(expires.className).toContain('text-muted');
    }
  });

  it('줄마다 장식 KeyRound 아이콘이 있다', async () => {
    respond({});
    await renderSecurity();
    const list = within(await screen.findByRole('list'));

    const rows = list.getAllByRole('listitem');
    expect(rows).toHaveLength(3);
    for (const row of rows) {
      const icon = row.querySelector('svg');
      expect(icon!.getAttribute('class')).toContain('lucide-key-round');
      expect(icon).toHaveAttribute('aria-hidden', 'true');
    }
  });

  it('지금 세션: info 네모·info "현재 세션" 표시가 있고 폐기 버튼은 없다', async () => {
    respond({});
    await renderSecurity();

    const tag = await screen.findByText(CURRENT_SESSION_LABEL);
    expect(tag.className).toContain('bg-status-info-bg');
    const row = tag.closest('li') as HTMLElement;
    expect(within(row).queryByRole('button')).toBeNull();
    const square = row.querySelector('svg')!.parentElement!;
    expect(square.className).toContain('bg-status-info-bg');
  });

  it('다른 세션: neutral 네모와 danger "폐기" 버튼이 있고 버튼의 aria-describedby가 그 줄의 로그인 시각으로 이어진다', async () => {
    respond({});
    await renderSecurity();

    const buttons = await revokeButtons();
    expect(buttons).toHaveLength(2);
    const others = OVERVIEW.sessions.filter((session) => !session.current);
    buttons.forEach((button, index) => {
      expect(button).toHaveAccessibleName('폐기');
      expect(button.className).toContain('bg-status-danger-bg');
      const loginText = `${formatDateTime(others[index]!.createdAt)} 로그인`;
      expect(button).toHaveAccessibleDescription(loginText);
      const describedBy = button.getAttribute('aria-describedby')!;
      expect(sessionRowOf(button)).toContainElement(document.getElementById(describedBy));
      const square = sessionRowOf(button).querySelector('svg')!.parentElement!;
      expect(square.className).toContain('bg-status-neutral-bg');
    });
  });

  it('세션이 없으면 지금 문구를 보인다', async () => {
    respond({ overview: () => jsonResponse(200, { ...OVERVIEW, sessions: [] }) });
    await renderSecurity();

    expect(await screen.findByText('활성 세션이 없습니다.')).toBeInTheDocument();
  });
});

describe('보안 설정: 최근 로그인 기록 표 (규약 11)', () => {
  it('칸은 시각·결과·GitHub 로그인·User-Agent이고 머리글 배경이 없다', async () => {
    respond({});
    await renderSecurity();

    const table = within(await screen.findByRole('region', { name: '로그인 기록' }));
    expect(table.getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual([
      '시각',
      '결과',
      'GitHub 로그인',
      'User-Agent',
    ]);
    const head = table.getAllByRole('rowgroup')[0]!;
    expect(head.className).not.toContain('bg-bg-subtle');
    expect(head.querySelector('[class*="bg-bg-subtle"]')).toBeNull();
  });

  it('결과는 성공=success, 거부·오류=danger 표시이고 GitHub 로그인은 strong이다', async () => {
    respond({});
    await renderSecurity();
    const region = within(await screen.findByRole('region', { name: '로그인 기록' }));

    expect(region.getByText('성공').className).toContain('bg-status-success-bg');
    expect(region.getByText('거부').className).toContain('bg-status-danger-bg');
    expect(region.getByText('오류').className).toContain('bg-status-danger-bg');
    expect(region.getByText('dummy-admin-login').className).toContain('text-strong');
  });

  it('표만 가로 스크롤하는 영역은 포커스를 받고 이름이 있으며 바깥 테두리가 없다', async () => {
    respond({});
    await renderSecurity();

    const region = await screen.findByRole('region', { name: '로그인 기록' });
    expect(region).toHaveAttribute('tabindex', '0');
    expect(region.className).toContain('overflow-x-auto');
    expect(region.className.split(/\s+/)).not.toContain('border');
  });

  it('기록이 없으면 지금 문구를 보인다', async () => {
    respond({ overview: () => jsonResponse(200, { ...OVERVIEW, loginAudits: [] }) });
    await renderSecurity();

    expect(await screen.findByText('로그인 기록이 없습니다.')).toBeInTheDocument();
  });
});

describe('보안 설정: 모든 기기에서 로그아웃 카드 (규약 12)', () => {
  it('h2와 설명 "이 기기를 포함한 모든 세션을 끝냅니다."(text-b5·muted), danger "모두 로그아웃" 버튼(LogOut 아이콘)이 한 카드에 있다', async () => {
    respond({});
    await renderSecurity();

    const card = cardAround(await h2('모든 기기에서 로그아웃'))!;
    const description = within(card).getByText('이 기기를 포함한 모든 세션을 끝냅니다.');
    expect(description.className).toContain('text-b5');
    expect(description.className).toContain('text-muted');
    const button = within(card).getByRole('button', { name: '모두 로그아웃' });
    expect(button.className).toContain('bg-status-danger-bg');
    expect(button.querySelector('svg')!.getAttribute('class')).toContain('lucide-log-out');
    expect(button.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });

  it('옛 버튼 이름 "모든 기기에서 로그아웃"은 버튼에 더는 없다(제목 h2에만 있다)', async () => {
    respond({});
    await renderSecurity();
    await h2('모든 기기에서 로그아웃');

    expect(screen.queryByRole('button', { name: '모든 기기에서 로그아웃' })).toBeNull();
  });

  it('불러오는 중이나 실패에도 카드가 보인다', async () => {
    respond({ overview: () => errorResponse(500, 'INTERNAL_ERROR') });
    await renderSecurity();

    await screen.findByRole('alert');
    expect(await h2('모든 기기에서 로그아웃')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '모두 로그아웃' })).toBeInTheDocument();
  });
});

describe('보안 설정: 폐기 뒤 포커스 (규약 13)', () => {
  function overviewWithout(removed: string[]) {
    return {
      ...OVERVIEW,
      sessions: OVERVIEW.sessions.filter((session) => !removed.includes(session.id)),
    };
  }

  it('폐기가 끝나 누른 버튼이 사라지면 포커스가 h2 "활성 세션"(tabindex -1)으로 간다', async () => {
    const removed: string[] = [];
    respond({
      overview: () => jsonResponse(200, overviewWithout(removed)),
      revoke: (call) => {
        removed.push(call.path.split('/').at(-1)!);
        return emptyResponse(204);
      },
    });
    await renderSecurity();

    const dialog = await openRevokeDialog();
    await userEvent.click(within(dialog).getByRole('button', { name: '확인' }));

    const heading = await h2('활성 세션');
    await waitFor(() => expect(heading).toHaveFocus());
    expect(heading).toHaveAttribute('tabindex', '-1');
    expect(await revokeButtons()).toHaveLength(1);
  });

  it('폐기가 실패해 버튼이 남아 있으면 그 버튼에 포커스가 그대로 있다', async () => {
    respond({ revoke: () => errorResponse(404, 'SESSION_NOT_FOUND') });
    await renderSecurity();
    const [first] = await revokeButtons();
    await userEvent.click(first!);
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: '확인' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '세션을 폐기하지 못했습니다. 목록을 새로 불러왔습니다.',
    );
    await waitFor(() => expect(overviewCalls().length).toBeGreaterThanOrEqual(2));
    expect(await revokeButtons()).toHaveLength(2);
    await waitFor(() => expect(first).toHaveFocus());
    expect(await h2('활성 세션')).not.toHaveFocus();
  });

  it('응답을 기다리는 사이 사용자가 다른 곳으로 포커스를 옮겼으면 빼앗지 않는다', async () => {
    const removed: string[] = [];
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    respond({
      overview: () => jsonResponse(200, overviewWithout(removed)),
      revoke: async (call) => {
        await gate;
        removed.push(call.path.split('/').at(-1)!);
        return emptyResponse(204);
      },
    });
    await renderSecurity();
    const dialog = await openRevokeDialog();
    await userEvent.click(within(dialog).getByRole('button', { name: '확인' }));
    await waitFor(() => expect(deleteCalls()).toHaveLength(1));
    const logoutAll = screen.getByRole('button', { name: '모두 로그아웃' });
    logoutAll.focus();

    release();
    await waitFor(() => expect(overviewCalls().length).toBeGreaterThanOrEqual(2));
    await waitFor(() => expect(revokeButtons()).resolves.toHaveLength(1));

    expect(logoutAll).toHaveFocus();
    expect(await h2('활성 세션')).not.toHaveFocus();
  });

  it('404로 실패했지만 다시 조회하니 그 세션이 사라졌으면 안내를 보이고 포커스는 h2 "활성 세션"으로 간다', async () => {
    const removed: string[] = [];
    respond({
      overview: () => jsonResponse(200, overviewWithout(removed)),
      revoke: (call) => {
        removed.push(call.path.split('/').at(-1)!);
        return errorResponse(404, 'SESSION_NOT_FOUND');
      },
    });
    await renderSecurity();
    const dialog = await openRevokeDialog();
    await userEvent.click(within(dialog).getByRole('button', { name: '확인' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '세션을 폐기하지 못했습니다. 목록을 새로 불러왔습니다.',
    );
    const heading = await h2('활성 세션');
    await waitFor(() => expect(heading).toHaveFocus());
    expect(await revokeButtons()).toHaveLength(1);
  });

  it('폐기는 성공했지만 다시 조회가 실패하면 목록이 그대로이고 포커스는 누른 버튼에 남는다', async () => {
    let overviewCount = 0;
    respond({
      overview: () => {
        overviewCount += 1;
        return overviewCount === 1
          ? jsonResponse(200, OVERVIEW)
          : errorResponse(500, 'INTERNAL_ERROR');
      },
      revoke: () => emptyResponse(204),
    });
    await renderSecurity();
    const [first] = await revokeButtons();
    await userEvent.click(first!);
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: '확인' }));

    await waitFor(() => expect(overviewCalls().length).toBeGreaterThanOrEqual(2));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      '보안 정보를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
    );
    expect(await revokeButtons()).toHaveLength(2);
    await waitFor(() => expect(first).toHaveFocus());
    expect(await h2('활성 세션')).not.toHaveFocus();
  });

  it('확인창에서 취소하면 연 버튼으로 돌아가고 h2로는 가지 않는다', async () => {
    respond({ revoke: () => emptyResponse(204) });
    await renderSecurity();
    const [first] = await revokeButtons();
    await userEvent.click(first!);
    const dialog = await screen.findByRole('dialog');

    await userEvent.click(within(dialog).getByRole('button', { name: '취소' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(first).toHaveFocus();
    expect(await h2('활성 세션')).not.toHaveFocus();
  });
});
