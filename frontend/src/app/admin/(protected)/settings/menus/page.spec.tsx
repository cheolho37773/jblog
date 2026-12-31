import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  errorResponse,
  installFakeBroadcastChannel,
  installHttpMock,
  jsonResponse,
  pendingForever,
  type RecordedCall,
} from '../../../../../../test/admin/browser-mocks';
import { politeText } from '../../../../../../test/admin/post-editor-harness';

/**
 * M3-20 ① 선작성 + M4-T3 ① 보강: 메뉴 설정 페이지 /admin/settings/menus.
 * 기본 내보내기가 SiteMenuSettings(메뉴 목록)를 그리고, 그 아래에 PublicThemeSettings(공개 화면 테마 칸)를 그린다(M4-T3 규약 8).
 * 두 칸은 서로 막지 않고(한쪽이 실패해도 다른 칸은 정상), 안내 영역을 따로 둔다(규약 9·10).
 */

const http = installHttpMock();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/admin/settings/menus',
  useSearchParams: () => new URLSearchParams(),
  redirect: vi.fn(),
}));

const MENUS_PATH = '/api/admin/site-menus';
const SETTINGS_PATH = '/api/admin/site-settings';

const allOn = () =>
  ['HOME', 'BLOG', 'PROJECTS', 'ABOUT', 'CONTACT'].map((key) => ({ key, isActive: true }));

type Reply = (call: RecordedCall) => Response | Promise<Response>;

const SETTINGS_OFF = {
  publicTheme: 'SYSTEM',
  showHomeProfile: false,
  showHomeTechStacks: false,
  showHomeProjects: false,
};

let server: Record<string, unknown> = { ...SETTINGS_OFF };
let onMenus: Reply | undefined;
let onSettings: Reply | undefined;

const bodyOf = (call: RecordedCall) => JSON.parse(call.body ?? '{}') as Record<string, unknown>;

// 요청마다 "메서드 경로"로 응답을 고른다(분기를 늘리지 않으려고 표로 둔다).
const HANDLERS: Record<string, (call: RecordedCall) => Response | Promise<Response>> = {
  [`GET ${MENUS_PATH}`]: (call) => (onMenus ? onMenus(call) : jsonResponse(200, allOn())),
  [`GET ${SETTINGS_PATH}`]: (call) => (onSettings ? onSettings(call) : jsonResponse(200, server)),
  [`PATCH ${SETTINGS_PATH}`]: (call) => {
    server = { ...server, ...bodyOf(call) };
    return jsonResponse(200, server);
  },
};

function respond(call: RecordedCall): Response | Promise<Response> {
  const path = call.path.split('?')[0]!;
  const handler = HANDLERS[`${call.method} ${path}`];
  if (handler) return handler(call);
  if (path.startsWith(`${MENUS_PATH}/`) && call.method === 'PATCH') {
    return jsonResponse(200, { key: path.split('/').at(-1), isActive: bodyOf(call).isActive });
  }
  return errorResponse(500, 'UNPLANNED');
}

async function loadPage(): Promise<ComponentType> {
  const path = './page';
  const loaded = (await import(/* @vite-ignore */ path)) as { default?: ComponentType };
  if (!loaded.default) throw new Error('메뉴 설정 페이지(default export)가 없다');
  return loaded.default;
}

let client: QueryClient;

beforeEach(() => {
  vi.resetModules();
  http.reset();
  installFakeBroadcastChannel();
  Reflect.deleteProperty(navigator, 'locks');
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  server = { ...SETTINGS_OFF };
  onMenus = undefined;
  onSettings = undefined;
  http.respondWith(respond);
});

afterEach(() => client.clear());

async function renderPage() {
  const Page = await loadPage();
  await act(async () => {
    render(
      <QueryClientProvider client={client}>
        <Page />
      </QueryClientProvider>,
    );
  });
}

const themeHeading = () => screen.findByRole('heading', { level: 2, name: '공개 화면 테마' });
const alerts = () => screen.queryAllByRole('alert').filter((alert) => alert.textContent?.trim());

describe('메뉴 설정 페이지', () => {
  it('h1 "메뉴 설정"과 스위치를 그린다(SiteMenuSettings)', async () => {
    await renderPage();

    expect(await screen.findByRole('heading', { level: 1, name: '메뉴 설정' })).toBeInTheDocument();
    expect(await screen.findByRole('switch', { name: 'Blog 표시' })).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Home 표시' })).toBeInTheDocument();
  });

  it('GET /api/admin/site-menus를 한 번 부른다', async () => {
    await renderPage();

    await waitFor(() => expect(http.callsTo(MENUS_PATH, 'GET')).toHaveLength(1));
  });
});

describe('메뉴 설정 페이지: 공개 화면 테마 칸 (M4-T3 규약 8)', () => {
  it('h2 "공개 화면 테마"와 라디오 묶음·라이트·다크·기기 설정을 그린다(PublicThemeSettings)', async () => {
    await renderPage();

    expect(await themeHeading()).toBeInTheDocument();
    expect(await screen.findByRole('radiogroup', { name: '공개 화면 테마' })).toBeInTheDocument();
    for (const name of ['라이트', '다크', '기기 설정']) {
      expect(screen.getByRole('radio', { name })).toBeInTheDocument();
    }
  });

  it('GET /api/admin/site-settings를 한 번 부른다', async () => {
    await renderPage();

    await waitFor(() => expect(http.callsTo(SETTINGS_PATH, 'GET')).toHaveLength(1));
  });

  it('테마 칸은 기존 메뉴 목록 아래에 있고, h1은 그대로 하나뿐이다', async () => {
    await renderPage();

    const themeTitle = await themeHeading();
    const list = await screen.findByRole('list');
    expect(
      list.compareDocumentPosition(themeTitle) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(within(list).getAllByRole('switch')).toHaveLength(5);
  });

  it('기존 메뉴 칸 문구는 그대로다', async () => {
    await renderPage();

    expect(
      await screen.findByText(
        '끈 메뉴는 공개 사이트의 상단 메뉴·모바일 메뉴·Footer Quick Link에서만 빠집니다. 페이지는 주소로 계속 열립니다.',
      ),
    ).toBeInTheDocument();
  });
});

describe('메뉴 설정 페이지: 두 칸은 서로 막지 않는다 (규약 10)', () => {
  it('테마 조회가 실패해도 메뉴 스위치는 정상이고, 테마 칸만 실패 안내를 보인다', async () => {
    onSettings = () => errorResponse(500, 'INTERNAL_ERROR');
    await renderPage();

    expect(await screen.findByRole('switch', { name: 'Blog 표시' })).toBeInTheDocument();
    expect(within(screen.getByRole('list')).getAllByRole('switch')).toHaveLength(5);
    // 테마 칸과 Home 섹션 칸은 같은 조회를 쓰므로 둘 다 자기 실패 안내를 보인다(M4-05b).
    await waitFor(() => expect(alerts().length).toBeGreaterThanOrEqual(1));
    expect(
      screen
        .getAllByRole('alert')
        .some((alert) =>
          alert.textContent?.includes(
            '공개 화면 테마를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
          ),
        ),
    ).toBe(true);
    expect(screen.queryByRole('radio')).toBeNull();
  });

  it('메뉴 조회가 실패해도 테마 라디오는 정상이고, 메뉴 칸만 실패 안내를 보인다', async () => {
    onMenus = () => errorResponse(500, 'INTERNAL_ERROR');
    await renderPage();

    expect(await screen.findByRole('radio', { name: '다크' })).toBeInTheDocument();
    const failure = await screen.findByRole('alert');
    expect(failure).toHaveTextContent(
      '메뉴 설정을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
    );
    // 메뉴 스위치는 없다(목록이 없다). Home 섹션 스위치(M4-05b)는 따로 그려질 수 있다.
    expect(screen.queryByRole('list')).toBeNull();
    expect(screen.queryByRole('switch', { name: 'Blog 표시' })).toBeNull();
  });
});

describe('메뉴 설정 페이지: 안내 영역은 칸마다 따로다 (규약 9)', () => {
  it('테마를 바꿔도 메뉴 스위치 안내는 지워지지 않고, 서로의 안내가 함께 보인다', async () => {
    await renderPage();
    fireEvent.click(await screen.findByRole('switch', { name: 'Blog 표시' }));
    await waitFor(() => expect(politeText()).toContain('Blog 메뉴를 공개 메뉴에서 숨겼습니다.'));

    fireEvent.click(await screen.findByRole('radio', { name: '다크' }));

    await waitFor(() => expect(politeText()).toContain('공개 화면 테마를 다크로 바꿨습니다.'));
    expect(politeText()).toContain('Blog 메뉴를 공개 메뉴에서 숨겼습니다.');
  });

  it('메뉴 스위치를 눌러도 테마 안내는 지워지지 않는다', async () => {
    await renderPage();
    fireEvent.click(await screen.findByRole('radio', { name: '라이트' }));
    await waitFor(() => expect(politeText()).toContain('공개 화면 테마를 라이트로 바꿨습니다.'));

    fireEvent.click(await screen.findByRole('switch', { name: 'Projects 표시' }));

    await waitFor(() =>
      expect(politeText()).toContain('Projects 메뉴를 공개 메뉴에서 숨겼습니다.'),
    );
    expect(politeText()).toContain('공개 화면 테마를 라이트로 바꿨습니다.');
  });

  it('테마 변경이 실패해도 메뉴 안내(성공)는 그대로 남고 실패 안내는 테마 칸에 있다', async () => {
    await renderPage();
    fireEvent.click(await screen.findByRole('switch', { name: 'Blog 표시' }));
    await waitFor(() => expect(politeText()).toContain('Blog 메뉴를 공개 메뉴에서 숨겼습니다.'));
    http.respondWith((call) =>
      call.path.startsWith(SETTINGS_PATH) && call.method === 'PATCH'
        ? errorResponse(500, 'INTERNAL_ERROR')
        : respond(call),
    );

    fireEvent.click(await screen.findByRole('radio', { name: '다크' }));

    const failure = await screen.findByRole('alert');
    expect(failure).toHaveTextContent(
      '공개 화면 테마를 바꾸지 못했습니다. 잠시 후 다시 시도해 주세요.',
    );
    expect(politeText()).toContain('Blog 메뉴를 공개 메뉴에서 숨겼습니다.');
    expect(alerts()).toHaveLength(1);
  });
});

const homeHeading = () => screen.findByRole('heading', { level: 2, name: 'Home 포트폴리오 섹션' });
const HOME_SWITCHES = ['프로필 소개 표시', '기술 로고 표시', '대표 프로젝트 표시'];
const isAfter = (earlier: Element, later: Element) =>
  Boolean(earlier.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING);

describe('메뉴 설정 페이지: Home 포트폴리오 섹션 칸 (M4-05b 규약 1·6)', () => {
  it('h2 "Home 포트폴리오 섹션"과 묶음(group)·스위치 3개를 그린다(HomeSectionSettings)', async () => {
    await renderPage();

    expect(await homeHeading()).toBeInTheDocument();
    const group = await screen.findByRole('group', { name: 'Home 포트폴리오 섹션' });
    expect(
      within(group)
        .getAllByRole('switch')
        .map((item) => item.getAttribute('aria-label')),
    ).toEqual(HOME_SWITCHES);
  });

  it('자리: 메뉴 목록 아래, "공개 화면 테마" 위이고 h1은 "메뉴 설정" 하나뿐이다', async () => {
    await renderPage();

    const home = await homeHeading();
    const theme = await themeHeading();
    const list = await screen.findByRole('list');
    expect(isAfter(list, home)).toBe(true);
    expect(isAfter(home, theme)).toBe(true);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('메뉴 설정');
  });

  it('스위치는 메뉴 목록 5개 + Home 섹션 3개로 나뉜다', async () => {
    await renderPage();

    const group = await screen.findByRole('group', { name: 'Home 포트폴리오 섹션' });
    expect(within(screen.getByRole('list')).getAllByRole('switch')).toHaveLength(5);
    expect(within(group).getAllByRole('switch')).toHaveLength(3);
    expect(screen.getAllByRole('switch')).toHaveLength(8);
  });

  it('테마 칸과 같은 조회를 써서 GET /api/admin/site-settings는 화면을 열 때 한 번뿐이다', async () => {
    await renderPage();
    await screen.findByRole('group', { name: 'Home 포트폴리오 섹션' });
    await screen.findByRole('radiogroup', { name: '공개 화면 테마' });

    expect(http.callsTo(SETTINGS_PATH, 'GET')).toHaveLength(1);
  });

  it('Home 섹션 스위치를 켜면 그 필드 하나만 PATCH한다', async () => {
    await renderPage();

    fireEvent.click(await screen.findByRole('switch', { name: '기술 로고 표시' }));

    await waitFor(() => expect(http.callsTo(SETTINGS_PATH, 'PATCH')).toHaveLength(1));
    expect(bodyOf(http.callsTo(SETTINGS_PATH, 'PATCH')[0]!)).toEqual({ showHomeTechStacks: true });
    await waitFor(() =>
      expect(screen.getByRole('switch', { name: '기술 로고 표시' })).toHaveAttribute(
        'aria-checked',
        'true',
      ),
    );
  });

  it('조회가 실패하면 Home 섹션 칸과 테마 칸이 각자 실패 안내를 보이고 메뉴 목록은 정상이다', async () => {
    onSettings = () => errorResponse(500, 'INTERNAL_ERROR');
    await renderPage();

    expect(await screen.findByRole('switch', { name: 'Blog 표시' })).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getAllByRole('alert').map((alert) => alert.textContent)).toEqual(
        expect.arrayContaining([
          'Home 섹션 설정을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
          '공개 화면 테마를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
        ]),
      ),
    );
    expect(screen.queryByRole('group', { name: 'Home 포트폴리오 섹션' })).toBeNull();
    expect(within(screen.getByRole('list')).getAllByRole('switch')).toHaveLength(5);
  });

  it('메뉴 조회가 실패해도 Home 섹션 스위치 3개는 정상이다', async () => {
    onMenus = () => errorResponse(500, 'INTERNAL_ERROR');
    await renderPage();

    const group = await screen.findByRole('group', { name: 'Home 포트폴리오 섹션' });
    expect(within(group).getAllByRole('switch')).toHaveLength(3);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      '메뉴 설정을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
    );
  });
});

describe('메뉴 설정 페이지: Home 섹션 안내는 칸마다 따로다 (M4-05b 규약 5)', () => {
  it('Home 섹션 안내는 메뉴·테마를 바꿔도 지워지지 않고 서로의 안내가 함께 보인다', async () => {
    await renderPage();
    fireEvent.click(await screen.findByRole('switch', { name: '프로필 소개 표시' }));
    await waitFor(() => expect(politeText()).toContain('프로필 소개를 Home에 표시합니다.'));

    fireEvent.click(screen.getByRole('switch', { name: 'Blog 표시' }));
    await waitFor(() => expect(politeText()).toContain('Blog 메뉴를 공개 메뉴에서 숨겼습니다.'));
    fireEvent.click(screen.getByRole('radio', { name: '다크' }));
    await waitFor(() => expect(politeText()).toContain('공개 화면 테마를 다크로 바꿨습니다.'));

    expect(politeText()).toContain('프로필 소개를 Home에 표시합니다.');
    expect(politeText()).toContain('Blog 메뉴를 공개 메뉴에서 숨겼습니다.');
  });

  it('메뉴·테마 안내는 Home 섹션 스위치를 눌러도 지워지지 않는다', async () => {
    await renderPage();
    fireEvent.click(await screen.findByRole('switch', { name: 'Blog 표시' }));
    await waitFor(() => expect(politeText()).toContain('Blog 메뉴를 공개 메뉴에서 숨겼습니다.'));
    fireEvent.click(screen.getByRole('radio', { name: '라이트' }));
    await waitFor(() => expect(politeText()).toContain('공개 화면 테마를 라이트로 바꿨습니다.'));

    fireEvent.click(screen.getByRole('switch', { name: '대표 프로젝트 표시' }));

    await waitFor(() => expect(politeText()).toContain('대표 프로젝트를 Home에 표시합니다.'));
    expect(politeText()).toContain('Blog 메뉴를 공개 메뉴에서 숨겼습니다.');
    expect(politeText()).toContain('공개 화면 테마를 라이트로 바꿨습니다.');
  });
});

describe('메뉴 설정 페이지: 응답이 뒤바뀌어도 값이 되돌아가지 않는다 (M4-05b 규약 8)', () => {
  function holdPatches() {
    let releaseSwitch: () => void = () => {};
    let releaseTheme: () => void = () => {};
    const switchGate = new Promise<void>((resolve) => (releaseSwitch = resolve));
    const themeGate = new Promise<void>((resolve) => (releaseTheme = resolve));
    http.respondWith(async (call) => {
      const path = call.path.split('?')[0]!;
      if (path === SETTINGS_PATH && call.method === 'PATCH') {
        const sent = bodyOf(call);
        if ('showHomeProfile' in sent) {
          await switchGate;
          // 스위치 요청 시점의 스냅샷: 테마는 아직 SYSTEM.
          return jsonResponse(200, { ...SETTINGS_OFF, showHomeProfile: true });
        }
        await themeGate;
        // 테마 요청 시점의 스냅샷: 프로필은 아직 꺼짐.
        return jsonResponse(200, { ...SETTINGS_OFF, publicTheme: sent.publicTheme });
      }
      return respond(call);
    });
    return { releaseSwitch, releaseTheme };
  }

  it('스위치를 먼저 눌렀는데 테마 응답이 먼저 오고 스위치 응답(옛 테마)이 나중에 와도 테마는 다크다', async () => {
    const { releaseSwitch, releaseTheme } = holdPatches();
    await renderPage();
    fireEvent.click(await screen.findByRole('switch', { name: '프로필 소개 표시' }));
    fireEvent.click(await screen.findByRole('radio', { name: '다크' }));
    await waitFor(() => expect(http.callsTo(SETTINGS_PATH, 'PATCH')).toHaveLength(2));

    releaseTheme();
    await waitFor(() => expect(screen.getByRole('radio', { name: '다크' })).toBeChecked());
    releaseSwitch();
    await waitFor(() =>
      expect(screen.getByRole('switch', { name: '프로필 소개 표시' })).toHaveAttribute(
        'aria-checked',
        'true',
      ),
    );

    expect(screen.getByRole('radio', { name: '다크' })).toBeChecked();
    expect(screen.getByRole('radio', { name: '기기 설정' })).not.toBeChecked();
  });

  it('스위치 응답이 먼저 오고 테마 응답(옛 프로필 꺼짐)이 나중에 와도 프로필 스위치는 켜져 있다', async () => {
    const { releaseSwitch, releaseTheme } = holdPatches();
    await renderPage();
    fireEvent.click(await screen.findByRole('switch', { name: '프로필 소개 표시' }));
    fireEvent.click(await screen.findByRole('radio', { name: '다크' }));
    await waitFor(() => expect(http.callsTo(SETTINGS_PATH, 'PATCH')).toHaveLength(2));

    releaseSwitch();
    await waitFor(() =>
      expect(screen.getByRole('switch', { name: '프로필 소개 표시' })).toHaveAttribute(
        'aria-checked',
        'true',
      ),
    );
    releaseTheme();
    await waitFor(() => expect(screen.getByRole('radio', { name: '다크' })).toBeChecked());

    expect(screen.getByRole('switch', { name: '프로필 소개 표시' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });
});

const SUBTITLE = '바꾸면 공개 사이트에 바로 반영됩니다.';

describe('메뉴 설정 페이지: 제목 줄과 카드 순서 (M4-U9a 규약 2·3)', () => {
  it('h1 "메뉴 설정"(text-admin-title)과 안내 "바꾸면 공개 사이트에 바로 반영됩니다."(text-b5·muted)를 페이지가 그린다', async () => {
    await renderPage();

    const title = await screen.findByRole('heading', { level: 1, name: '메뉴 설정' });
    expect(title.className).toContain('text-admin-title');
    const subtitle = screen.getByText(SUBTITLE);
    expect(subtitle.className).toContain('text-b5');
    expect(subtitle.className).toContain('text-muted');
    expect(isAfter(title, subtitle)).toBe(true);
  });

  it('조회가 끝나지 않아도, 실패해도 제목 줄은 늘 있다', async () => {
    onMenus = () => pendingForever();
    onSettings = () => errorResponse(500, 'INTERNAL_ERROR');
    await renderPage();

    expect(screen.getByRole('heading', { level: 1, name: '메뉴 설정' })).toBeInTheDocument();
    expect(screen.getByText(SUBTITLE)).toBeInTheDocument();
    await waitFor(() => expect(alerts().length).toBeGreaterThan(0));
    expect(screen.getByRole('heading', { level: 1, name: '메뉴 설정' })).toBeInTheDocument();
  });

  it('DOM 순서는 공개 메뉴 → Home 포트폴리오 섹션 → 공개 화면 테마이고 h2 세 개가 각 카드의 제목이다', async () => {
    await renderPage();

    const menus = await screen.findByRole('heading', { level: 2, name: '공개 메뉴' });
    const home = await homeHeading();
    const theme = await themeHeading();
    expect(isAfter(menus, home)).toBe(true);
    expect(isAfter(home, theme)).toBe(true);
    expect(screen.getAllByRole('heading', { level: 2 }).map((item) => item.textContent)).toEqual([
      '공개 메뉴',
      'Home 포트폴리오 섹션',
      '공개 화면 테마',
    ]);
  });

  it('list는 공개 메뉴 하나뿐이다(Home 섹션 묶음·테마 라디오 묶음은 목록이 아니다)', async () => {
    await renderPage();
    await screen.findByRole('radiogroup', { name: '공개 화면 테마' });

    expect(screen.getAllByRole('list')).toHaveLength(1);
  });

  it('세 카드는 서로 다른 AdminCard(1px admin-line 테두리 상자)이고 max-w-2xl은 없다', async () => {
    await renderPage();
    const cards = [
      await screen.findByRole('heading', { level: 2, name: '공개 메뉴' }),
      await homeHeading(),
      await themeHeading(),
    ].map((title) => title.closest('[class*="border-admin-line"]'));

    expect(cards.every(Boolean)).toBe(true);
    expect(new Set(cards).size).toBe(3);
    expect(document.querySelector('.max-w-2xl')).toBeNull();
  });
});
