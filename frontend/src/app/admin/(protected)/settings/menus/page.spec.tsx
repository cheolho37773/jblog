import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  errorResponse,
  installFakeBroadcastChannel,
  installHttpMock,
  jsonResponse,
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

let onMenus: Reply | undefined;
let onSettings: Reply | undefined;

const bodyOf = (call: RecordedCall) => JSON.parse(call.body ?? '{}') as Record<string, unknown>;

// 요청마다 "메서드 경로"로 응답을 고른다(분기를 늘리지 않으려고 표로 둔다).
const HANDLERS: Record<string, (call: RecordedCall) => Response | Promise<Response>> = {
  [`GET ${MENUS_PATH}`]: (call) => (onMenus ? onMenus(call) : jsonResponse(200, allOn())),
  [`GET ${SETTINGS_PATH}`]: (call) =>
    onSettings ? onSettings(call) : jsonResponse(200, { publicTheme: 'SYSTEM' }),
  [`PATCH ${SETTINGS_PATH}`]: (call) =>
    jsonResponse(200, { publicTheme: bodyOf(call).publicTheme }),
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
    expect(screen.getAllByRole('switch')).toHaveLength(5);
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
    expect(screen.getAllByRole('switch')).toHaveLength(5);
    const failure = await screen.findByRole('alert');
    expect(failure).toHaveTextContent(
      '공개 화면 테마를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
    );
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
    expect(screen.queryByRole('switch')).toBeNull();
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
