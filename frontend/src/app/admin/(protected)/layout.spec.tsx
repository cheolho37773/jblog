import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType, ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  emptyResponse,
  errorResponse,
  hasCsrfHeader,
  installFakeBroadcastChannel,
  installHttpMock,
  jsonResponse,
  mockLocation,
  pendingForever,
  type LocationMock,
  type RecordedCall,
} from '../../../../test/admin/browser-mocks';
import {
  createQueryWrapper,
  navigatedPaths,
  pathnameOf,
  sleep,
} from '../../../../test/admin/render-admin';

/**
 * M3-10 ① 선작성: 보호 레이아웃 /admin/(protected)/layout.tsx + AdminShell (지시서 동작 규약 8·9·12).
 * - GET /api/auth/me(adminApi)가 끝나기 전에는 내용(children)을 그리지 않고, 성공하면 AdminShell 안에 그린다.
 * - AdminShell: 내비게이션 "글"(/admin/posts, 하위 경로 포함)·"보안 설정"(/admin/settings/security), 현재 위치 aria-current="page"
 *   (M3-11 규약 1로 "홈"을 "글"로 바꿨다. /admin은 /admin/posts로 리다이렉트한다),
 *   GitHub 로그인 이름·아바타, 테마 토글, "로그아웃"(POST /api/auth/logout → /admin/login).
 * AdminShell의 props는 지시서가 정하지 않으므로 레이아웃을 통해 검증한다.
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
  pathname: '/admin/posts',
}));

vi.mock('next/navigation', () => ({
  useRouter: () => nav.router,
  usePathname: () => nav.pathname,
  useSearchParams: () => new URLSearchParams(),
}));

// ThemeToggle은 next-themes 훅만 쓴다(ThemeToggle.spec과 같은 방식).
vi.mock('next-themes', () => ({
  useTheme: () => ({ resolvedTheme: 'light', setTheme: vi.fn(), theme: 'light' }),
  ThemeProvider: ({ children }: { children: ReactNode }) => children,
}));

const ME_PATH = '/api/auth/me';
const REFRESH_PATH = '/api/auth/refresh';
const LOGOUT_PATH = '/api/auth/logout';
const LOGIN_PATH = '/admin/login';
const CHILD_TEXT = '보호된 화면 내용(더미)';
const ADMIN_LOGIN = 'dummy-admin-login';
const ME_BODY = {
  id: '6f1f8f7e-3d0a-4a8e-9a37-0b7f1f2f3e4d',
  githubLogin: ADMIN_LOGIN,
  avatarUrl: null,
};
// M4-09c: 메뉴는 그룹 5개·링크 10개다. 이름이 같은 "기술스택" 두 개는 그룹 목록으로 구분한다.
const NAV_GROUPS = [
  {
    group: '블로그',
    items: [
      { name: '글', href: '/admin/posts' },
      { name: '카테고리', href: '/admin/categories' },
    ],
  },
  {
    group: '프로젝트',
    items: [
      { name: '프로젝트', href: '/admin/projects' },
      { name: '기술스택', href: '/admin/tech-stacks/project' },
    ],
  },
  {
    group: 'About',
    items: [
      { name: '프로필', href: '/admin/profile' },
      { name: '경력', href: '/admin/experiences' },
      { name: '기술스택', href: '/admin/tech-stacks/about' },
    ],
  },
  { group: '공통', items: [{ name: '미디어', href: '/admin/media' }] },
  {
    group: '설정',
    items: [
      { name: '메뉴 설정', href: '/admin/settings/menus' },
      { name: '보안 설정', href: '/admin/settings/security' },
    ],
  },
];
// M5-04: 대시보드가 그룹 밖 맨 위에 있다.
const NAV_ITEMS = [
  { name: '대시보드', href: '/admin' },
  ...NAV_GROUPS.flatMap((entry) => entry.items),
];
const SETTLE_MS = 150;

type LayoutComponent = ComponentType<{ children: ReactNode }>;

async function loadLayout(): Promise<LayoutComponent> {
  const path = './layout';
  const loaded = (await import(/* @vite-ignore */ path)) as { default?: LayoutComponent };
  if (!loaded.default) throw new Error('보호 레이아웃(default export)이 없다');
  return loaded.default;
}

let location: LocationMock;

async function renderLayout(pathname = '/admin/posts') {
  nav.pathname = pathname;
  location = mockLocation(pathname);
  const [Layout, wrap] = await Promise.all([loadLayout(), createQueryWrapper()]);
  return render(
    wrap(
      <Layout>
        <p>{CHILD_TEXT}</p>
      </Layout>,
    ),
  );
}

function respondByPath(
  replies: Record<string, (call: RecordedCall) => Response | Promise<Response>>,
) {
  http.respondWith((call) => {
    const reply = replies[`${call.method} ${call.path.split('?')[0]}`];
    return reply ? reply(call) : errorResponse(500, 'UNPLANNED');
  });
}

const meOk = () => respondByPath({ [`GET ${ME_PATH}`]: () => jsonResponse(200, ME_BODY) });
const navigations = () => navigatedPaths(nav.router, location.visits);

beforeEach(() => {
  http.reset();
  installFakeBroadcastChannel();
  Reflect.deleteProperty(navigator, 'locks');
});

afterEach(() => {
  location?.restore();
});

describe('보호 레이아웃: me 확인', () => {
  it('me 응답 전에는 내용을 그리지 않는다', async () => {
    respondByPath({ [`GET ${ME_PATH}`]: () => pendingForever() });
    await renderLayout();

    await waitFor(() => expect(http.callsTo(ME_PATH, 'GET')).toHaveLength(1));
    expect(screen.queryByText(CHILD_TEXT)).toBeNull();
  });

  it('me를 adminApi로(credentials include, CSRF 헤더) 부른다', async () => {
    meOk();
    await renderLayout();

    await screen.findByText(CHILD_TEXT);
    const [call] = http.callsTo(ME_PATH, 'GET');
    expect(call?.credentials).toBe('include');
    expect(hasCsrfHeader(call!)).toBe(true);
  });

  it('me가 성공하면 내용을 main 안에 그리고 GitHub 로그인 이름을 보인다', async () => {
    meOk();
    await renderLayout();

    const child = await screen.findByText(CHILD_TEXT);
    expect(within(screen.getByRole('main')).getByText(CHILD_TEXT)).toBe(child);
    expect(screen.getAllByText(ADMIN_LOGIN).length).toBeGreaterThan(0);
  });

  it('me 401 → refresh 실패면 내용을 그리지 않고 /admin/login?next=<현재 경로>로 이동한다', async () => {
    respondByPath({
      [`GET ${ME_PATH}`]: () => errorResponse(401, 'UNAUTHORIZED'),
      [`POST ${REFRESH_PATH}`]: () => errorResponse(401, 'UNAUTHORIZED'),
    });
    await renderLayout('/admin/settings/security');

    await waitFor(() => expect(navigations().map(pathnameOf)).toContain(LOGIN_PATH));
    const target = new URL(
      navigations().find((path) => pathnameOf(path) === LOGIN_PATH)!,
      'http://localhost:3000',
    );
    expect(target.searchParams.get('next')).toBe('/admin/settings/security');
    await sleep(SETTLE_MS);
    expect(screen.queryByText(CHILD_TEXT)).toBeNull();
  });

  // 프론트 §7.1 "/admin/(protected)/layout.tsx → 401 → POST /api/auth/refresh → 성공 시 재시도"를 따른다.
  // 지시서 규약 6의 "/api/auth/* 자신의 401에는 refresh 하지 않는다"는 refresh·logout 요청을 뜻한다고 해석했다(인계 노트 가정 1).
  it('me 401 → refresh 204 → me 재시도 200이면 내용을 그린다 (프론트 §7.1)', async () => {
    let meCalls = 0;
    respondByPath({
      [`GET ${ME_PATH}`]: () => {
        meCalls += 1;
        return meCalls === 1 ? errorResponse(401, 'UNAUTHORIZED') : jsonResponse(200, ME_BODY);
      },
      [`POST ${REFRESH_PATH}`]: () => emptyResponse(204),
    });
    await renderLayout();

    expect(await screen.findByText(CHILD_TEXT)).toBeInTheDocument();
    expect(http.callsTo(REFRESH_PATH, 'POST')).toHaveLength(1);
    expect(navigations()).toEqual([]);
  });
});

describe('보호 레이아웃: 401이 아닌 me 실패 (④ 보강)', () => {
  it('me가 500이면 내용을 그리지 않고 role="alert"로 알리며 이동하지 않는다', async () => {
    respondByPath({ [`GET ${ME_PATH}`]: () => errorResponse(500, 'INTERNAL_ERROR') });
    await renderLayout();

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.queryByText(CHILD_TEXT)).toBeNull();
    expect(http.callsTo(REFRESH_PATH, 'POST')).toHaveLength(0);
    expect(navigations()).toEqual([]);
  });
});

describe('AdminShell: 내비게이션', () => {
  // jsdom은 CSS를 모르므로 접힌 그룹의 링크도 { hidden: true }로 찾는다(보이는지는 E2E가 본다).
  it('nav 랜드마크 안에 그룹 5개·링크 11개가 있고 그룹 목록(list)으로 이름이 같은 "기술스택" 둘을 구분한다 (M4-09c 규약 1)', async () => {
    meOk();
    await renderLayout();
    await screen.findByText(CHILD_TEXT);

    const menu = screen.getByRole('navigation', { name: '관리자 메뉴' });
    for (const entry of NAV_GROUPS) {
      const list = within(menu).getByRole('list', { name: entry.group, hidden: true });
      const links = within(list).getAllByRole('link', { hidden: true });
      expect(
        links.map((link) => [link.textContent?.trim(), link.getAttribute('href')]),
        entry.group,
      ).toEqual(entry.items.map((item) => [item.name, item.href]));
    }
    expect(within(menu).getAllByRole('link', { hidden: true })).toHaveLength(11);
    // 그룹별 접기 버튼은 없다 (UI §7.8, 2026-12-28 개발자 결정).
    expect(within(menu).queryAllByRole('button', { hidden: true })).toHaveLength(0);
  });

  it('메뉴 순서는 글 → 카테고리 → 프로젝트 → 기술스택 → 프로필 → 경력 → 기술스택 → 미디어 → 메뉴 설정 → 보안 설정이다 (M4-09c 규약 1)', async () => {
    meOk();
    await renderLayout();
    await screen.findByText(CHILD_TEXT);

    const labels = within(screen.getByRole('navigation', { name: '관리자 메뉴' }))
      .getAllByRole('link', { hidden: true })
      .map((link) => link.textContent?.trim());
    expect(labels).toEqual(NAV_ITEMS.map((item) => item.name));
    expect(labels).toHaveLength(11);
  });

  it('관리자 홈 링크(jblog 관리자)는 /admin이다 (M5-04)', async () => {
    meOk();
    await renderLayout();
    await screen.findByText(CHILD_TEXT);

    expect(screen.getByRole('link', { name: 'jblog 관리자' })).toHaveAttribute('href', '/admin');
  });

  it.each([
    ['/admin', '/admin'],
    ['/admin/posts', '/admin/posts'],
    ['/admin/posts/new', '/admin/posts'],
    ['/admin/posts/12', '/admin/posts'],
    ['/admin/settings/security', '/admin/settings/security'],
    ['/admin/media', '/admin/media'],
    ['/admin/media/anything', '/admin/media'],
    ['/admin/categories', '/admin/categories'],
    ['/admin/categories/anything', '/admin/categories'],
    ['/admin/projects', '/admin/projects'],
    ['/admin/experiences', '/admin/experiences'],
    ['/admin/tech-stacks/about', '/admin/tech-stacks/about'],
    ['/admin/tech-stacks/about/anything', '/admin/tech-stacks/about'],
    ['/admin/tech-stacks/project', '/admin/tech-stacks/project'],
    ['/admin/tech-stacks/project/anything', '/admin/tech-stacks/project'],
    ['/admin/profile', '/admin/profile'],
    ['/admin/settings/menus', '/admin/settings/menus'],
    ['/admin/settings/menus/anything', '/admin/settings/menus'],
  ])('%s 에서는 href가 %s 인 링크 하나만 aria-current="page"다', async (pathname, currentHref) => {
    meOk();
    await renderLayout(pathname);
    await screen.findByText(CHILD_TEXT);

    const links = within(screen.getByRole('navigation', { name: '관리자 메뉴' })).getAllByRole(
      'link',
      { hidden: true },
    );
    const current = links.filter((link) => link.getAttribute('aria-current') === 'page');
    expect(current.map((link) => link.getAttribute('href'))).toEqual([currentHref]);
  });

  it('header 영역에 테마 토글과 아바타(이름에 GitHub 로그인)가 있다', async () => {
    meOk();
    const { container } = await renderLayout();
    await screen.findByText(CHILD_TEXT);

    expect(container.querySelector('header')).not.toBeNull();
    expect(screen.getAllByRole('switch', { name: '다크 모드' }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('img', { name: new RegExp(ADMIN_LOGIN) }).length).toBeGreaterThan(0);
  });

  it('공개 사이트의 복사 방지 래퍼(.content-protected)를 쓰지 않는다', async () => {
    meOk();
    const { container } = await renderLayout();
    await screen.findByText(CHILD_TEXT);

    expect(container.querySelector('.content-protected')).toBeNull();
  });
});

describe('AdminShell: 로그아웃', () => {
  it('"로그아웃" → POST /api/auth/logout(CSRF 헤더) → /admin/login 으로 이동한다', async () => {
    respondByPath({
      [`GET ${ME_PATH}`]: () => jsonResponse(200, ME_BODY),
      [`POST ${LOGOUT_PATH}`]: () => emptyResponse(204),
    });
    await renderLayout();
    await screen.findByText(CHILD_TEXT);

    await userEvent.click(screen.getAllByRole('button', { name: '로그아웃' })[0]!);

    await waitFor(() => expect(navigations().map(pathnameOf)).toContain(LOGIN_PATH));
    const [logout] = http.callsTo(LOGOUT_PATH, 'POST');
    expect(logout).toBeDefined();
    expect(hasCsrfHeader(logout!)).toBe(true);
    expect(logout?.path).not.toContain('all=true');
  });
});

describe('AdminShell: 로그아웃 실패 (④ 보강)', () => {
  it('logout이 204가 아니면 이동하지 않고 role="alert"로 알린다', async () => {
    respondByPath({
      [`GET ${ME_PATH}`]: () => jsonResponse(200, ME_BODY),
      [`POST ${LOGOUT_PATH}`]: () => errorResponse(500, 'INTERNAL_ERROR'),
    });
    await renderLayout();
    await screen.findByText(CHILD_TEXT);

    await userEvent.click(screen.getAllByRole('button', { name: '로그아웃' })[0]!);

    // 배너의 빈 alert 영역이 항상 있으므로, 글자가 있는 alert(로그아웃 실패 안내)만 센다.
    const filledAlerts = await waitFor(() => {
      const alerts = screen.getAllByRole('alert').filter((alert) => alert.textContent?.trim());
      expect(alerts).toHaveLength(1);
      return alerts;
    });
    expect(filledAlerts[0]).toBeInTheDocument();
    expect(navigations()).toEqual([]);
    expect(screen.getByText(CHILD_TEXT)).toBeInTheDocument();
  });
});
