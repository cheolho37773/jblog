import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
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
import { politeText } from '../../../../test/admin/post-editor-harness';

/**
 * M3-20 ① 선작성: 관리자 메뉴 설정 화면 SiteMenuSettings (지시서 동작 규약 2~9, 필수 검증 성공·거부).
 * - M4-U9a: h1 "메뉴 설정"은 페이지(settings/menus/page.tsx)로 옮겼다. 이 컴포넌트는 h2 "공개 메뉴" 카드(AdminCard)다.
 * - 설명 문단, 목록(ul) 5행(Home·Blog·Projects·About·Contact). 5행 모두 같은 모양의 스위치(2026-12-08 G2: Home도 끈다).
 * - Home 행에는 도움말 "Home을 꺼도 로고를 누르면 홈으로 갑니다."가 스위치의 aria-describedby로 이어진다.
 * - 스위치 5개 "<label> 표시": 누르면 확인창 없이 PATCH {isActive: !현재}. 응답을 받은 뒤 바꾼다(낙관적 반영 없음).
 * - 안내: 성공 aria-live="polite", 실패 role="alert", 401은 안내 없음. 다음 스위치를 누를 때 지운다.
 * 클릭은 fireEvent(CategoryManager 테스트와 같은 방식). 가짜 서버는 테스트마다 새로 만든다.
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
  usePathname: () => '/admin/settings/menus',
  useSearchParams: () => new URLSearchParams(),
  redirect: vi.fn(),
}));

const LIST_PATH = '/api/admin/site-menus';

const TEXT = {
  description:
    '끈 메뉴는 공개 사이트의 상단 메뉴·모바일 메뉴·Footer Quick Link에서만 빠집니다. 페이지는 주소로 계속 열립니다.',
  loading: '메뉴 설정을 불러오고 있습니다…',
  loadFailed: '메뉴 설정을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
  changeFailed: '메뉴 설정을 바꾸지 못했습니다. 잠시 후 다시 시도해 주세요.',
  homeHelp: 'Home을 꺼도 로고를 누르면 홈으로 갑니다.',
  shown: (label: string) => `${label} 메뉴를 공개 메뉴에 표시합니다.`,
  hidden: (label: string) => `${label} 메뉴를 공개 메뉴에서 숨겼습니다.`,
} as const;

type MenuState = { key: string; isActive: boolean };
type Reply = (call: RecordedCall) => Response | Promise<Response>;

const ROWS = [
  { label: 'Home', href: '/', key: 'HOME' },
  { label: 'Blog', href: '/blog', key: 'BLOG' },
  { label: 'Projects', href: '/projects', key: 'PROJECTS' },
  { label: 'About', href: '/about', key: 'ABOUT' },
  { label: 'Contact', href: '/about#contact', key: 'CONTACT' },
] as const;

const LABELS = ROWS.map((row) => row.label);

/** 서버 기본: Home·Blog·About 켜짐, Projects·Contact 꺼짐(화면 확인용 고정 값). */
const seed = (): MenuState[] => [
  { key: 'HOME', isActive: true },
  { key: 'BLOG', isActive: true },
  { key: 'PROJECTS', isActive: false },
  { key: 'ABOUT', isActive: true },
  { key: 'CONTACT', isActive: false },
];

const bodyOf = (call: RecordedCall) => JSON.parse(call.body ?? '{}') as Record<string, unknown>;

class FakeSiteMenus {
  items: MenuState[];
  onList: Reply | undefined;
  onUpdate: Reply | undefined;

  constructor(items: MenuState[]) {
    this.items = items;
  }

  handle(call: RecordedCall): Response | Promise<Response> {
    const path = call.path.split('?')[0]!;
    if (path === LIST_PATH && call.method === 'GET') {
      return this.onList ? this.onList(call) : jsonResponse(200, this.items);
    }
    const key = /^\/api\/admin\/site-menus\/([A-Z]+)$/.exec(path)?.[1];
    if (key && call.method === 'PATCH') {
      return this.onUpdate ? this.onUpdate(call) : this.update(key, call);
    }
    return errorResponse(500, 'UNPLANNED');
  }

  private update(key: string, call: RecordedCall): Response {
    const isActive = bodyOf(call).isActive === true;
    this.items = this.items.map((item) => (item.key === key ? { ...item, isActive } : item));
    return jsonResponse(
      200,
      this.items.find((item) => item.key === key),
    );
  }
}

function deferred() {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  return { gate, release };
}

let fake: FakeSiteMenus;
let client: QueryClient;
let location: LocationMock;

async function renderSettings() {
  const path = './SiteMenuSettings';
  const loaded = (await import(/* @vite-ignore */ path)) as { SiteMenuSettings: ComponentType };
  await act(async () => {
    render(
      <QueryClientProvider client={client}>
        <loaded.SiteMenuSettings />
      </QueryClientProvider>,
    );
  });
}

/** 목록이 그려진 상태로 연다. */
async function openSettings() {
  await renderSettings();
  await screen.findByRole('switch', { name: 'Blog 표시' });
}

const callsOf = (method: string) =>
  http.calls.filter((call) => call.method === method && call.path.startsWith(LIST_PATH));
const updateCalls = () => callsOf('PATCH');
const listCalls = () => callsOf('GET');
const toggle = (label: string) => screen.getByRole('switch', { name: `${label} 표시` });
const rowOf = (label: string) => toggle(label).closest('li') as HTMLElement;
const checked = (label: string) => toggle(label).getAttribute('aria-checked');
/** AdminCard의 1px admin-line 테두리 상자. 구조 대신 카드의 표식(border-admin-line)으로 찾는다. */
const cardOf = (inner: HTMLElement) =>
  inner.closest<HTMLElement>('[class*="border-admin-line"]') as HTMLElement;
const alerts = () => screen.queryAllByRole('alert').filter((alert) => alert.textContent?.trim());

beforeEach(() => {
  vi.resetModules();
  http.reset();
  installFakeBroadcastChannel();
  Reflect.deleteProperty(navigator, 'locks');
  location = mockLocation('/admin/settings/menus');
  fake = new FakeSiteMenus(seed());
  http.respondWith((call) => fake.handle(call));
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
});

afterEach(() => {
  location.restore();
  client.clear();
});

describe('화면 구성 (규약 2·3)', () => {
  it('h1은 페이지가 맡으므로 이 화면에는 없고, h2 "공개 메뉴"와 설명 문단을 보인다 (M4-U9a 규약 4)', async () => {
    await openSettings();

    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
    expect(screen.getByRole('heading', { level: 2, name: '공개 메뉴' })).toBeInTheDocument();
    expect(screen.getByText(TEXT.description)).toBeInTheDocument();
  });

  it('목록(list)에 5행이 Home·Blog·Projects·About·Contact 순서로 있다', async () => {
    await openSettings();

    const items = within(screen.getByRole('list')).getAllByRole('listitem');
    expect(items).toHaveLength(5);
    ROWS.forEach((row, index) => expect(items[index]).toHaveTextContent(row.label));
  });

  it.each(ROWS)('$label 행에 메뉴 이름과 주소($href)를 보인다', async ({ label, href }) => {
    await openSettings();

    const item = screen.getAllByRole('listitem')[ROWS.findIndex((row) => row.label === label)]!;
    expect(item).toHaveTextContent(label);
    expect(within(item).getByText(href, { exact: true })).toBeInTheDocument();
  });

  it('5행 모두 스위치가 하나씩 있어 같은 모양이다(Home만 다르게 두지 않는다)', async () => {
    await openSettings();

    for (const item of screen.getAllByRole('listitem')) {
      expect(within(item).getAllByRole('switch')).toHaveLength(1);
    }
  });

  it('Home 행에 도움말 "Home을 꺼도 로고를 누르면 홈으로 갑니다."가 있고 스위치의 aria-describedby로 이어진다', async () => {
    await openSettings();

    const describedBy = toggle('Home').getAttribute('aria-describedby');
    expect(describedBy).toBeTruthy();
    const help = document.getElementById(describedBy!.split(' ')[0]!);
    expect(help).toHaveTextContent(TEXT.homeHelp);
    expect(within(screen.getAllByRole('listitem')[0]!).getByText(TEXT.homeHelp)).toBe(help);
  });

  it('도움말은 Home 행에만 있다', async () => {
    await openSettings();

    expect(screen.getAllByText(TEXT.homeHelp)).toHaveLength(1);
    for (const label of ['Blog', 'Projects', 'About', 'Contact']) {
      expect(within(rowOf(label)).queryByText(TEXT.homeHelp)).toBeNull();
    }
  });

  it('스위치는 Home·Blog·Projects·About·Contact 5개이고 이름은 "<label> 표시"다', async () => {
    await openSettings();

    expect(screen.getAllByRole('switch')).toHaveLength(5);
    for (const label of LABELS) expect(toggle(label)).toBeInTheDocument();
  });

  it('스위치는 서버 값대로 aria-checked를 보인다(Home·Blog·About 켜짐, Projects·Contact 꺼짐)', async () => {
    await openSettings();

    expect(checked('Home')).toBe('true');
    expect(checked('Blog')).toBe('true');
    expect(checked('Projects')).toBe('false');
    expect(checked('About')).toBe('true');
    expect(checked('Contact')).toBe('false');
  });

  it('서버에서 Home이 꺼져 있으면 Home 스위치도 꺼져 보인다', async () => {
    fake.onList = () => jsonResponse(200, [{ key: 'HOME', isActive: false }, ...seed().slice(1)]);
    await openSettings();

    expect(checked('Home')).toBe('false');
  });

  it('스위치는 button 요소이고 처음에는 모두 눌 수 있다', async () => {
    await openSettings();

    for (const label of LABELS) {
      expect(toggle(label).tagName).toBe('BUTTON');
      expect(toggle(label)).toBeEnabled();
    }
  });

  it('GET /api/admin/site-menus를 쿠키와 함께 한 번 부른다', async () => {
    await openSettings();

    expect(listCalls()).toHaveLength(1);
    expect(listCalls()[0]!.credentials).toBe('include');
  });

  it('처음에는 안내(alert·성공 문구)가 없다', async () => {
    await openSettings();

    expect(alerts()).toHaveLength(0);
    expect(politeText().trim()).toBe('');
  });
});

describe('응답 모양 처리 (규약 9)', () => {
  it('응답에 없는 키는 켜진 것으로 보인다', async () => {
    fake.onList = () => jsonResponse(200, [{ key: 'BLOG', isActive: false }]);
    await openSettings();

    expect(checked('Home')).toBe('true');
    expect(checked('Blog')).toBe('false');
    expect(checked('Projects')).toBe('true');
    expect(checked('About')).toBe('true');
    expect(checked('Contact')).toBe('true');
  });

  it('응답이 빈 목록이면 모두 켜진 것으로 보인다', async () => {
    fake.onList = () => jsonResponse(200, []);
    await openSettings();

    for (const label of LABELS) expect(checked(label)).toBe('true');
  });

  it('응답의 모르는 키는 무시한다(행·스위치가 늘지 않는다)', async () => {
    fake.onList = () => jsonResponse(200, [...seed(), { key: 'UNKNOWN', isActive: false }]);
    await openSettings();

    expect(screen.getAllByRole('listitem')).toHaveLength(5);
    expect(screen.getAllByRole('switch')).toHaveLength(5);
    expect(checked('Blog')).toBe('true');
  });
});

describe('목록 상태 문구 (규약 5)', () => {
  it('불러오는 동안 aria-live="polite"로 로딩 문구를 보이고 목록은 그리지 않는다', async () => {
    fake.onList = () => pendingForever();
    await renderSettings();

    const loading = await screen.findByText(TEXT.loading);
    expect(loading.closest('[aria-live="polite"]')).not.toBeNull();
    expect(screen.queryByRole('list')).toBeNull();
    expect(screen.queryByRole('switch')).toBeNull();
  });

  it('목록 실패는 role="alert"로 알리고 목록은 그리지 않는다', async () => {
    fake.onList = () => errorResponse(500, 'INTERNAL_ERROR');
    await renderSettings();

    expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.loadFailed);
    expect(screen.queryByRole('list')).toBeNull();
    expect(screen.queryByRole('switch')).toBeNull();
  });

  it('목록 조회가 네트워크 오류여도 같은 실패 문구를 보인다', async () => {
    fake.onList = () => {
      throw new TypeError('Failed to fetch');
    };
    await renderSettings();

    expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.loadFailed);
  });

  it('목록 401(로그인으로 이동 중)은 안내하지 않고 로그인으로 보낸다', async () => {
    fake.onList = () => errorResponse(401, 'UNAUTHORIZED');
    http.respondWith((call) =>
      call.path.startsWith('/api/auth/refresh')
        ? errorResponse(401, 'UNAUTHORIZED')
        : fake.handle(call),
    );
    await renderSettings();

    await waitFor(() =>
      expect(location.visits.some((visit) => visit.startsWith('/admin/login'))).toBe(true),
    );
    expect(screen.queryByText(TEXT.loadFailed)).toBeNull();
    expect(alerts()).toHaveLength(0);
  });

  it('로딩 중에도 h2 "공개 메뉴" 카드 안에 로딩 문구가 있다(제목은 항상 있다, M4-U9a 규약 7)', async () => {
    fake.onList = () => pendingForever();
    await renderSettings();

    const title = screen.getByRole('heading', { level: 2, name: '공개 메뉴' });
    expect(cardOf(title)).toContainElement(screen.getByText(TEXT.loading));
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
  });

  it('실패해도 h2 "공개 메뉴" 카드 안에 실패 문구가 있다 (M4-U9a 규약 7)', async () => {
    fake.onList = () => errorResponse(500, 'INTERNAL_ERROR');
    await renderSettings();

    const failure = await screen.findByText(TEXT.loadFailed);
    const title = screen.getByRole('heading', { level: 2, name: '공개 메뉴' });
    expect(cardOf(title)).toContainElement(failure);
  });
});

describe('스위치 변경 (규약 4·6·8)', () => {
  it('끄기: 확인창 없이 바로 PATCH {isActive:false}를 키 경로·CSRF 헤더로 보낸다', async () => {
    await openSettings();

    fireEvent.click(toggle('Blog'));

    await waitFor(() => expect(updateCalls()).toHaveLength(1));
    const [call] = updateCalls();
    expect(call!.path).toBe('/api/admin/site-menus/BLOG');
    expect(bodyOf(call!)).toEqual({ isActive: false });
    expect(hasCsrfHeader(call!)).toBe(true);
    expect(call!.credentials).toBe('include');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('켜기: PATCH {isActive:true}를 보낸다', async () => {
    await openSettings();

    fireEvent.click(toggle('Projects'));

    await waitFor(() => expect(updateCalls()).toHaveLength(1));
    expect(updateCalls()[0]!.path).toBe('/api/admin/site-menus/PROJECTS');
    expect(bodyOf(updateCalls()[0]!)).toEqual({ isActive: true });
  });

  it.each([
    ['Home', 'HOME'],
    ['Blog', 'BLOG'],
    ['Projects', 'PROJECTS'],
    ['About', 'ABOUT'],
    ['Contact', 'CONTACT'],
  ])('%s 스위치는 %s 키로 보낸다', async (label, key) => {
    await openSettings();

    fireEvent.click(toggle(label));

    await waitFor(() => expect(updateCalls()).toHaveLength(1));
    expect(updateCalls()[0]!.path).toBe(`/api/admin/site-menus/${key}`);
  });

  it('끄기 성공: 안내 "Blog 메뉴를 공개 메뉴에서 숨겼습니다."를 aria-live="polite"로 보이고 스위치가 꺼진다', async () => {
    await openSettings();

    fireEvent.click(toggle('Blog'));

    await waitFor(() => expect(politeText()).toContain(TEXT.hidden('Blog')));
    await waitFor(() => expect(checked('Blog')).toBe('false'));
    expect(alerts()).toHaveLength(0);
  });

  it('Home 끄기: PATCH /api/admin/site-menus/HOME {isActive:false} 뒤 안내와 스위치가 바뀐다', async () => {
    await openSettings();

    fireEvent.click(toggle('Home'));

    await waitFor(() => expect(updateCalls()).toHaveLength(1));
    expect(updateCalls()[0]!.path).toBe('/api/admin/site-menus/HOME');
    expect(bodyOf(updateCalls()[0]!)).toEqual({ isActive: false });
    expect(hasCsrfHeader(updateCalls()[0]!)).toBe(true);
    await waitFor(() => expect(politeText()).toContain(TEXT.hidden('Home')));
    await waitFor(() => expect(checked('Home')).toBe('false'));
  });

  it('Home 켜기: 꺼진 Home을 누르면 {isActive:true}를 보내고 "Home 메뉴를 공개 메뉴에 표시합니다."를 보인다', async () => {
    fake.items = [{ key: 'HOME', isActive: false }, ...seed().slice(1)];
    await openSettings();

    fireEvent.click(toggle('Home'));

    await waitFor(() => expect(bodyOf(updateCalls()[0]!)).toEqual({ isActive: true }));
    await waitFor(() => expect(politeText()).toContain(TEXT.shown('Home')));
    await waitFor(() => expect(checked('Home')).toBe('true'));
  });

  it('켜기 성공: 안내 "Projects 메뉴를 공개 메뉴에 표시합니다."를 보이고 스위치가 켜진다', async () => {
    await openSettings();

    fireEvent.click(toggle('Projects'));

    await waitFor(() => expect(politeText()).toContain(TEXT.shown('Projects')));
    await waitFor(() => expect(checked('Projects')).toBe('true'));
  });

  it('성공 뒤에는 그 스위치를 다시 누를 수 있고 다음 요청은 반대 값이다', async () => {
    await openSettings();
    fireEvent.click(toggle('Blog'));
    await waitFor(() => expect(checked('Blog')).toBe('false'));
    await waitFor(() => expect(toggle('Blog')).toBeEnabled());

    fireEvent.click(toggle('Blog'));

    await waitFor(() => expect(updateCalls()).toHaveLength(2));
    expect(bodyOf(updateCalls()[1]!)).toEqual({ isActive: true });
    await waitFor(() => expect(politeText()).toContain(TEXT.shown('Blog')));
  });

  it('응답을 받기 전에는 화면 값을 바꾸지 않는다(낙관적 반영 없음)', async () => {
    const gate = deferred();
    fake.onUpdate = async () => {
      await gate.gate;
      return jsonResponse(200, { key: 'BLOG', isActive: false });
    };
    await openSettings();

    fireEvent.click(toggle('Blog'));

    await waitFor(() => expect(updateCalls()).toHaveLength(1));
    expect(checked('Blog')).toBe('true');
    expect(politeText()).not.toContain(TEXT.hidden('Blog'));
    gate.release();
    await waitFor(() => expect(checked('Blog')).toBe('false'));
  });

  it('요청 중에는 그 스위치가 disabled이고 다른 스위치는 누를 수 있다', async () => {
    const gate = deferred();
    fake.onUpdate = async (call) => {
      if (call.path.endsWith('/BLOG')) await gate.gate;
      return jsonResponse(200, {
        key: call.path.split('/').at(-1),
        isActive: bodyOf(call).isActive,
      });
    };
    await openSettings();

    fireEvent.click(toggle('Blog'));

    await waitFor(() => expect(toggle('Blog')).toBeDisabled());
    for (const label of ['Home', 'Projects', 'About', 'Contact']) {
      expect(toggle(label)).toBeEnabled();
    }
    fireEvent.click(toggle('Projects'));
    await waitFor(() => expect(updateCalls()).toHaveLength(2));
    gate.release();
    await waitFor(() => expect(toggle('Blog')).toBeEnabled());
  });

  it('요청 중 같은 스위치를 또 눌러도 중복 요청이 나가지 않는다', async () => {
    const gate = deferred();
    fake.onUpdate = async () => {
      await gate.gate;
      return jsonResponse(200, { key: 'BLOG', isActive: false });
    };
    await openSettings();

    fireEvent.click(toggle('Blog'));
    await waitFor(() => expect(toggle('Blog')).toBeDisabled());
    fireEvent.click(toggle('Blog'));
    fireEvent.click(toggle('Blog'));

    expect(updateCalls()).toHaveLength(1);
    gate.release();
    await waitFor(() => expect(toggle('Blog')).toBeEnabled());
    expect(updateCalls()).toHaveLength(1);
  });

  it('200이면 응답으로 캐시의 그 행을 바로 바꾼다(키 ["admin","site-menus"])', async () => {
    await openSettings();

    fireEvent.click(toggle('Blog'));

    await waitFor(() => {
      const cached = client.getQueryData<MenuState[]>(['admin', 'site-menus']);
      expect(cached?.find((item) => item.key === 'BLOG')?.isActive).toBe(false);
    });
    const cached = client.getQueryData<MenuState[]>(['admin', 'site-menus'])!;
    expect(cached.find((item) => item.key === 'ABOUT')?.isActive).toBe(true);
  });

  it('바꾼 뒤에도 다른 행의 스위치 값은 그대로다', async () => {
    await openSettings();

    fireEvent.click(toggle('Blog'));

    await waitFor(() => expect(checked('Blog')).toBe('false'));
    expect(checked('Home')).toBe('true');
    expect(checked('Projects')).toBe('false');
    expect(checked('About')).toBe('true');
    expect(checked('Contact')).toBe('false');
  });
});

describe('변경 실패 (규약 6)', () => {
  it.each([
    [404, 'SITE_MENU_NOT_FOUND'],
    [400, 'VALIDATION_FAILED'],
    [500, 'INTERNAL_ERROR'],
  ])('%s 응답이면 스위치는 원래 값이고 role="alert" 안내를 보인다', async (status, code) => {
    fake.onUpdate = () => errorResponse(status, code);
    await openSettings();

    fireEvent.click(toggle('Blog'));

    expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.changeFailed);
    expect(checked('Blog')).toBe('true');
    expect(toggle('Blog')).toBeEnabled();
    expect(politeText()).not.toContain(TEXT.hidden('Blog'));
  });

  it('네트워크 오류여도 스위치는 원래 값이고 같은 실패 안내를 보인다', async () => {
    fake.onUpdate = () => {
      throw new TypeError('Failed to fetch');
    };
    await openSettings();

    fireEvent.click(toggle('Projects'));

    expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.changeFailed);
    expect(checked('Projects')).toBe('false');
    expect(toggle('Projects')).toBeEnabled();
  });

  it('실패 뒤 캐시의 행도 바뀌지 않는다', async () => {
    fake.onUpdate = () => errorResponse(500, 'INTERNAL_ERROR');
    await openSettings();

    fireEvent.click(toggle('Blog'));
    await screen.findByRole('alert');

    const cached = client.getQueryData<MenuState[]>(['admin', 'site-menus']);
    expect(cached?.find((item) => item.key === 'BLOG')?.isActive).toBe(true);
  });

  it('401이면 안내 없이 로그인으로 보낸다', async () => {
    http.respondWith((call) =>
      call.method === 'PATCH' || call.path.startsWith('/api/auth/refresh')
        ? errorResponse(401, 'UNAUTHORIZED')
        : fake.handle(call),
    );
    await openSettings();

    fireEvent.click(toggle('Blog'));

    await waitFor(() =>
      expect(location.visits.some((visit) => visit.startsWith('/admin/login'))).toBe(true),
    );
    expect(alerts()).toHaveLength(0);
    expect(politeText()).not.toContain('Blog 메뉴');
    expect(checked('Blog')).toBe('true');
  });

  it('실패한 뒤 다시 눌러 성공하면 실패 안내는 사라지고 성공 안내를 보인다', async () => {
    let calls = 0;
    fake.onUpdate = (call) => {
      calls += 1;
      return calls === 1
        ? errorResponse(500, 'INTERNAL_ERROR')
        : jsonResponse(200, { key: 'BLOG', isActive: bodyOf(call).isActive });
    };
    await openSettings();
    fireEvent.click(toggle('Blog'));
    await screen.findByRole('alert');

    fireEvent.click(toggle('Blog'));

    await waitFor(() => expect(politeText()).toContain(TEXT.hidden('Blog')));
    expect(alerts()).toHaveLength(0);
  });
});

describe('안내 지우기 (규약 7)', () => {
  it('성공 안내는 다음 스위치를 누르면 지운다(응답 전에도)', async () => {
    await openSettings();
    fireEvent.click(toggle('Blog'));
    await waitFor(() => expect(politeText()).toContain(TEXT.hidden('Blog')));
    fake.onUpdate = () => pendingForever();

    fireEvent.click(toggle('About'));

    await waitFor(() => expect(politeText()).not.toContain(TEXT.hidden('Blog')));
  });

  it('실패 안내는 다음 스위치를 누르면 지운다(응답 전에도)', async () => {
    fake.onUpdate = () => errorResponse(500, 'INTERNAL_ERROR');
    await openSettings();
    fireEvent.click(toggle('Blog'));
    await screen.findByRole('alert');
    fake.onUpdate = () => pendingForever();

    fireEvent.click(toggle('Projects'));

    await waitFor(() => expect(alerts()).toHaveLength(0));
  });

  it('두 번째 성공 안내는 첫 안내를 대신한다(안내는 하나만 보인다)', async () => {
    await openSettings();
    fireEvent.click(toggle('Blog'));
    await waitFor(() => expect(politeText()).toContain(TEXT.hidden('Blog')));

    fireEvent.click(toggle('Projects'));

    await waitFor(() => expect(politeText()).toContain(TEXT.shown('Projects')));
    expect(politeText()).not.toContain(TEXT.hidden('Blog'));
  });

  // Codex r1 지적 1: 재조회 중인 옛 목록 응답이 성공한 토글 값을 덮어쓰면 안 된다.
  it('재조회가 진행 중일 때 스위치 PATCH가 성공하면, 나중에 도착한 옛 목록 응답이 스위치를 되돌리지 않는다', async () => {
    await openSettings();
    expect(checked('Blog')).toBe('true');

    const stale = deferred();
    const before = seed();
    fake.onList = async () => {
      await stale.gate;
      return jsonResponse(200, before);
    };
    const listCallsBefore = listCalls().length;
    let refetch: Promise<unknown> = Promise.resolve();
    await act(async () => {
      refetch = client.refetchQueries();
    });
    await waitFor(() => expect(listCalls().length).toBe(listCallsBefore + 1));

    fireEvent.click(toggle('Blog'));
    await waitFor(() => expect(checked('Blog')).toBe('false'));
    expect(updateCalls()).toHaveLength(1);

    await act(async () => {
      stale.release();
      await refetch;
    });
    // 늦은 응답이 캐시에 반영되고 화면이 다시 그려질 때까지 기다린 뒤 확인한다.
    await waitFor(() => expect(client.isFetching()).toBe(0));
    await act(async () => {});

    expect(checked('Blog')).toBe('false');
    expect(screen.getByText(TEXT.hidden('Blog'))).toBeTruthy();
  });
});

const ICON_CLASS: Record<string, string> = {
  Home: 'lucide-house',
  Blog: 'lucide-book-open',
  Projects: 'lucide-briefcase',
  About: 'lucide-user',
  Contact: 'lucide-mail',
};
const ICON_SIZE = '20';

describe('M4-U9a 카드와 스위치 줄 (규약 3~5)', () => {
  it('카드(AdminCard) 안의 순서는 h2 → 설명 → 안내 영역 → 목록이다', async () => {
    await openSettings();

    const title = screen.getByRole('heading', { level: 2, name: '공개 메뉴' });
    const card = cardOf(title);
    const description = within(card).getByText(TEXT.description);
    const list = within(card).getByRole('list');
    const follows = (a: Element, b: Element) =>
      Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(follows(title, description)).toBe(true);
    expect(follows(description, list)).toBe(true);
    expect(card.querySelector('[aria-live="polite"]')).not.toBeNull();
  });

  it('제목은 text-b4-medium·text-strong, 설명은 text-b5·text-muted이다', async () => {
    await openSettings();

    const title = screen.getByRole('heading', { level: 2, name: '공개 메뉴' });
    expect(title.className).toContain('text-b4-medium');
    expect(title.className).toContain('text-strong');
    const description = screen.getByText(TEXT.description);
    expect(description.className).toContain('text-b5');
    expect(description.className).toContain('text-muted');
  });

  it('목록 자체의 테두리·둥근 모서리는 없다(카드 테두리와 두 겹이 되지 않는다)', async () => {
    await openSettings();

    const classes = screen.getByRole('list').className.split(/\s+/);
    expect(classes).not.toContain('border');
    expect(classes).not.toContain('rounded-lg');
  });

  it('옛 max-w-2xl 폭 제한은 없다', async () => {
    await openSettings();

    expect(document.querySelector('.max-w-2xl')).toBeNull();
  });

  it.each(ROWS)(
    '$label 줄: 장식 아이콘 20, 이름 text-b4-medium, 주소 text-b5·muted',
    async ({ label, href }) => {
      await openSettings();

      const row = rowOf(label);
      const icon = row.querySelector('svg');
      expect(icon, `${label} 아이콘`).not.toBeNull();
      expect(icon!.getAttribute('class')).toContain(ICON_CLASS[label]);
      expect(icon).toHaveAttribute('aria-hidden', 'true');
      expect(icon).toHaveAttribute('width', ICON_SIZE);
      expect(icon!.getAttribute('class')).toContain('text-muted');
      expect(within(row).getByText(label, { exact: true }).className).toContain('text-b4-medium');
      const address = within(row).getByText(href, { exact: true });
      expect(address.className).toContain('text-b5');
      expect(address.className).toContain('text-muted');
    },
  );

  it('아이콘은 접근 가능한 이름에 섞이지 않는다(스위치 이름은 "<label> 표시" 그대로)', async () => {
    await openSettings();

    for (const label of LABELS) expect(toggle(label)).toHaveAccessibleName(`${label} 표시`);
  });
});

describe('M4-U9b 스위치를 누른 뒤 포커스 (규약 8)', () => {
  /** 브라우저는 잠긴(disabled) 요소에서 포커스를 body로 보낸다. jsdom은 그러지 않으므로 같은 상태를 만든다. */
  const loseFocus = () => act(() => (document.activeElement as HTMLElement | null)?.blur());

  it('끄고 요청이 끝나면(성공) 누른 스위치로 포커스가 돌아온다', async () => {
    const hold = deferred();
    fake.onUpdate = async (call) => {
      await hold.gate;
      return jsonResponse(200, { key: 'BLOG', isActive: bodyOf(call).isActive });
    };
    await openSettings();
    toggle('Blog').focus();

    fireEvent.click(toggle('Blog'));
    await waitFor(() => expect(toggle('Blog')).toBeDisabled());
    loseFocus();
    hold.release();

    await waitFor(() => expect(checked('Blog')).toBe('false'));
    await waitFor(() => expect(toggle('Blog')).toBeEnabled());
    await waitFor(() => expect(toggle('Blog')).toHaveFocus());
  });

  it('요청이 실패해도 원래 값으로 돌아온 그 스위치로 포커스가 돌아온다', async () => {
    const hold = deferred();
    fake.onUpdate = async () => {
      await hold.gate;
      return errorResponse(500, 'INTERNAL_ERROR');
    };
    await openSettings();
    toggle('Blog').focus();

    fireEvent.click(toggle('Blog'));
    await waitFor(() => expect(toggle('Blog')).toBeDisabled());
    loseFocus();
    hold.release();

    expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.changeFailed);
    await waitFor(() => expect(toggle('Blog')).toBeEnabled());
    expect(checked('Blog')).toBe('true');
    await waitFor(() => expect(toggle('Blog')).toHaveFocus());
  });

  it('잠긴 동안 사용자가 다른 스위치로 옮겼으면 빼앗지 않는다', async () => {
    const hold = deferred();
    fake.onUpdate = async (call) => {
      await hold.gate;
      return jsonResponse(200, { key: 'BLOG', isActive: bodyOf(call).isActive });
    };
    await openSettings();
    toggle('Blog').focus();

    fireEvent.click(toggle('Blog'));
    await waitFor(() => expect(toggle('Blog')).toBeDisabled());
    toggle('About').focus();
    hold.release();

    await waitFor(() => expect(checked('Blog')).toBe('false'));
    await waitFor(() => expect(toggle('Blog')).toBeEnabled());
    await act(async () => {});
    expect(toggle('About')).toHaveFocus();
  });

  it('처음 그릴 때와 포커스가 없던 채로 눌렀을 때는 포커스를 옮기지 않는다', async () => {
    await openSettings();
    expect(document.body).toHaveFocus();

    fireEvent.click(toggle('Blog'));
    await waitFor(() => expect(checked('Blog')).toBe('false'));
    await waitFor(() => expect(toggle('Blog')).toBeEnabled());
    await act(async () => {});

    expect(document.body).toHaveFocus();
  });

  it('401이면 포커스도 안내도 옮기지 않고 로그인으로 보낸다', async () => {
    http.respondWith((call) =>
      call.path.startsWith('/api/auth/refresh')
        ? errorResponse(401, 'UNAUTHORIZED')
        : call.method === 'PATCH'
          ? errorResponse(401, 'UNAUTHORIZED')
          : fake.handle(call),
    );
    await openSettings();
    toggle('Blog').focus();
    loseFocus();

    fireEvent.click(toggle('Blog'));

    await waitFor(() =>
      expect(location.visits.some((visit) => visit.startsWith('/admin/login'))).toBe(true),
    );
    await act(async () => {});
    expect(alerts()).toHaveLength(0);
    expect(document.body).toHaveFocus();
  });
});
