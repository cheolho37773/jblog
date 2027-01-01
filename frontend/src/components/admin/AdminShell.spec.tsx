import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState, type ComponentType, type ReactNode } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * M4-U3 ① 선작성: 관리자 공통 틀 AdminShell (지시서 동작 규약 1·5~9, 단위로 볼 수 있는 부분).
 * - 위쪽 줄(768 이상): 여닫기 버튼, 현재 위치(admin-location), 테마 전환, 아바타·이름, 로그아웃(실패 안내 role="alert").
 * - 여닫기: 이름 "관리자 메뉴 접기"↔"관리자 메뉴 펼치기", 누른 뒤 포커스 유지, 저장(`jblog-admin-sidebar`), 첫 렌더부터 저장값 반영.
 * - 768 미만(matchMedia 스텁): 여닫기 버튼·현재 위치 없음, "jblog 관리자" 링크는 한 곳, 닫힘이 저장돼 있어도 메뉴 모양은 그대로.
 * - 여닫아도 본문(children)의 입력값은 그대로(본문을 다시 만들지 않는다).
 * 폭·색·위치·구분선 같은 계산값은 jsdom이 모르므로 E2E(admin-shell.spec.ts)가 본다. 캐시 갱신 실패 배너는 AdminShell.revalidate.spec.tsx.
 * 새 동작이 아직 없는 동안에도 다른 테스트의 컴파일을 깨지 않도록 동적으로 불러온다.
 */

const nav = vi.hoisted(() => ({ pathname: '/admin/posts' }));
const logout = vi.hoisted(() => ({ logoutAndLeave: vi.fn() }));

vi.mock('next/navigation', () => ({
  usePathname: () => nav.pathname,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('next-themes', () => ({
  useTheme: () => ({ resolvedTheme: 'light', setTheme: vi.fn(), theme: 'light' }),
  ThemeProvider: ({ children }: { children: ReactNode }) => children,
}));

vi.mock('@/lib/auth/logout', () => logout);

// 배너는 AdminShell.revalidate.spec.tsx가 따로 본다. 여기서는 서버 조회 없이 틀만 본다.
vi.mock('@/components/admin/RevalidateFailureBanner', () => ({
  RevalidateFailureBanner: () => null,
}));

const STORAGE_KEY = 'jblog-admin-sidebar';
const LOGOUT_FAILED_MESSAGE = '로그아웃하지 못했습니다. 다시 시도해 주세요.';
const TABLET_MIN_WIDTH = 768;

type ShellProps = { githubLogin: string; avatarUrl: string | null; children: ReactNode };

async function loadShell(): Promise<ComponentType<ShellProps>> {
  const path = './AdminShell';
  const loaded = (await import(/* @vite-ignore */ path)) as {
    AdminShell: ComponentType<ShellProps>;
  };
  return loaded.AdminShell;
}

async function renderShell(pathname = '/admin/posts', children: ReactNode = <p>본문 내용</p>) {
  nav.pathname = pathname;
  const AdminShell = await loadShell();
  return render(
    <AdminShell githubLogin="dummy-admin-login" avatarUrl={null}>
      {children}
    </AdminShell>,
  );
}

/** 창 폭에 따라 질의에 답하고 폭이 바뀌면 change를 알리는 가짜 matchMedia. 지정하지 않으면 jsdom처럼 없다(= 넓은 화면). */
function stubWidth(initialWidth: number) {
  let width = initialWidth;
  const listeners = new Set<(event: { matches: boolean }) => void>();
  const matchesQuery = (query: string) => {
    const min = /min-width:\s*(\d+)px/.exec(query);
    const max = /max-width:\s*(\d+(?:\.\d+)?)px/.exec(query);
    if (min) return width >= Number(min[1]);
    if (max) return width <= Number(max[1]);
    return false;
  };
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      media: query,
      get matches() {
        return matchesQuery(query);
      },
      addEventListener: (_t: string, listener: (event: { matches: boolean }) => void) =>
        listeners.add(listener),
      removeEventListener: (_t: string, listener: (event: { matches: boolean }) => void) =>
        listeners.delete(listener),
      addListener: (listener: (event: { matches: boolean }) => void) => listeners.add(listener),
      removeListener: (listener: (event: { matches: boolean }) => void) =>
        listeners.delete(listener),
      dispatchEvent: () => true,
    })),
  );
  return {
    resize(next: number) {
      width = next;
      act(() => {
        for (const listener of [...listeners])
          listener({ matches: matchesQuery('(min-width: 768px)') });
      });
    },
  };
}

const banner = () => screen.getByRole('banner');
const toggleButton = (open = true) =>
  screen.getByRole('button', { name: open ? '관리자 메뉴 접기' : '관리자 메뉴 펼치기' });
const menuLinks = () =>
  within(screen.getByRole('navigation', { name: '관리자 메뉴' })).getAllByRole('link');
const brandLinks = () => screen.getAllByRole('link', { name: 'jblog 관리자' });

beforeEach(() => {
  window.localStorage.clear();
  logout.logoutAndLeave.mockReset();
  nav.pathname = '/admin/posts';
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('틀의 구성 (규약 1·7)', () => {
  it('banner·nav "관리자 메뉴"·main이 각각 하나이고 건너뛰기 링크 → 위쪽 줄 → 사이드바 → 본문 순서다', async () => {
    await renderShell();

    const skip = screen.getByRole('link', { name: '본문으로 건너뛰기' });
    const nav = screen.getByRole('navigation', { name: '관리자 메뉴' });
    expect(screen.getAllByRole('banner')).toHaveLength(1);
    expect(screen.getAllByRole('navigation', { name: '관리자 메뉴' })).toHaveLength(1);
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(skip).toHaveAttribute('href', '#main');
    expect(screen.getByRole('main')).toHaveAttribute('id', 'main');
    const follows = (earlier: HTMLElement, later: HTMLElement) =>
      Boolean(earlier.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(follows(skip, banner())).toBe(true);
    expect(follows(banner(), nav)).toBe(true);
    expect(follows(nav, screen.getByRole('main'))).toBe(true);
  });

  it('사이드바 상자(admin-sidebar) 안에 메뉴가 있고 본문 main에는 children이 들어간다', async () => {
    await renderShell('/admin/posts', <p>본문 내용</p>);

    const sidebar = screen.getByTestId('admin-sidebar');
    expect(sidebar).toContainElement(screen.getByRole('navigation', { name: '관리자 메뉴' }));
    expect(within(screen.getByRole('main')).getByText('본문 내용')).toBeInTheDocument();
  });

  it('위쪽 줄에는 여닫기 버튼, 현재 위치, 계정 이름, 로그아웃이 있다', async () => {
    await renderShell('/admin/posts');

    const header = within(banner());
    expect(header.getByRole('button', { name: '관리자 메뉴 접기' })).toBeInTheDocument();
    expect(header.getByTestId('admin-location')).toHaveTextContent('블로그 / 글');
    expect(header.getByText('dummy-admin-login')).toBeInTheDocument();
    expect(header.getByRole('button', { name: '로그아웃' })).toBeInTheDocument();
  });

  it('여닫기 버튼이 위쪽 줄의 첫 버튼이다(맨 왼쪽)', async () => {
    await renderShell();

    expect(within(banner()).getAllByRole('button')[0]).toBe(toggleButton());
  });

  it('"jblog 관리자" 링크(/admin)는 한 곳에만 그린다(768 이상은 사이드바)', async () => {
    await renderShell('/admin/settings/security');

    expect(brandLinks()).toHaveLength(1);
    expect(brandLinks()[0]).toHaveAttribute('href', '/admin');
    expect(within(banner()).queryByRole('link', { name: 'jblog 관리자' })).toBeNull();
  });
});

describe('현재 위치 (규약 7)', () => {
  it('/admin 에서는 그룹 없이 "대시보드"다 (M5-04)', async () => {
    await renderShell('/admin');

    expect(screen.getByTestId('admin-location').textContent).toBe('대시보드');
  });

  it.each([
    ['/admin/posts', '블로그 / 글'],
    ['/admin/posts/12', '블로그 / 글'],
    ['/admin/posts/new', '블로그 / 글'],
    ['/admin/categories', '블로그 / 카테고리'],
    ['/admin/tech-stacks/project', '프로젝트 / 기술스택'],
    ['/admin/tech-stacks/about', 'About / 기술스택'],
    ['/admin/settings/security', '설정 / 보안 설정'],
  ])('%s 에서는 "%s"다 (하위 화면도 같은 메뉴 이름)', async (pathname, expected) => {
    await renderShell(pathname);

    expect(screen.getByTestId('admin-location')).toHaveTextContent(expected);
  });

  it.each(['/admin/unknown', '/admin/tech-stacks'])(
    '메뉴에 없는 경로 %s 에서는 현재 위치를 그리지 않는다',
    async (pathname) => {
      await renderShell(pathname);

      expect(screen.queryByTestId('admin-location')).toBeNull();
    },
  );
});

describe('여닫기 (규약 5·6)', () => {
  it('처음(저장값 없음)은 열림이다: 버튼 이름 "관리자 메뉴 접기", 링크 이름은 메뉴 이름 그대로', async () => {
    await renderShell();

    expect(toggleButton()).toHaveAttribute('title', '관리자 메뉴 접기');
    expect(menuLinks().map((link) => link.textContent?.trim())).toContain('글');
    expect(screen.getByRole('link', { name: '글' })).toBeInTheDocument();
  });

  it('누르면 닫히고(이름 "관리자 메뉴 펼치기", 메뉴 이름이 "그룹 메뉴"가 됨) 다시 누르면 열린다', async () => {
    await renderShell();

    await userEvent.click(toggleButton());

    expect(toggleButton(false)).toHaveAttribute('title', '관리자 메뉴 펼치기');
    expect(screen.getByRole('link', { name: '블로그 글' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'About 기술스택' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: '글' })).toBeNull();

    await userEvent.click(toggleButton(false));

    expect(toggleButton()).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '글' })).toBeInTheDocument();
  });

  it('키보드(Enter·Space)로도 여닫는다', async () => {
    await renderShell();
    toggleButton().focus();

    await userEvent.keyboard('{Enter}');
    expect(toggleButton(false)).toBeInTheDocument();

    await userEvent.keyboard(' ');
    expect(toggleButton()).toBeInTheDocument();
  });

  it('누른 뒤에도 포커스는 그 버튼에 남는다(열 때도 닫을 때도)', async () => {
    await renderShell();
    await userEvent.click(toggleButton());
    expect(toggleButton(false)).toHaveFocus();

    await userEvent.click(toggleButton(false));

    expect(toggleButton()).toHaveFocus();
  });

  it('닫아도 그룹 목록의 접근성 이름과 aria-current는 유지한다', async () => {
    await renderShell('/admin/profile');
    await userEvent.click(toggleButton());

    for (const group of ['블로그', '프로젝트', 'About', '공통', '설정'])
      expect(screen.getByRole('list', { name: group, hidden: true })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'About 프로필' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('닫은 사이드바에서도 "jblog 관리자" 링크의 이름은 유지한다', async () => {
    await renderShell();

    await userEvent.click(toggleButton());

    expect(brandLinks()).toHaveLength(1);
    expect(brandLinks()[0]).toHaveAttribute('href', '/admin');
  });

  it('고른 상태를 저장한다: 닫으면 collapsed, 다시 열면 expanded', async () => {
    await renderShell();

    await userEvent.click(toggleButton());
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe('collapsed');

    await userEvent.click(toggleButton(false));
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe('expanded');
  });

  it('저장된 닫힘은 새로 그린 화면(새로고침·화면 이동)에서도 닫혀 있다', async () => {
    const first = await renderShell();
    await userEvent.click(toggleButton());
    first.unmount();

    await renderShell('/admin/media');

    expect(toggleButton(false)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '공통 미디어' })).toBeInTheDocument();
  });

  it('첫 렌더(effect 전)부터 저장된 닫힘으로 그린다 — 열렸다 닫히는 깜빡임이 없다', async () => {
    window.localStorage.setItem(STORAGE_KEY, 'collapsed');
    nav.pathname = '/admin/posts';
    const AdminShell = await loadShell();

    // renderToString은 effect를 실행하지 않는다. effect로 나중에 읽는 구현이면 여기서는 열림으로 나온다.
    const html = renderToString(
      <AdminShell githubLogin="dummy-admin-login" avatarUrl={null}>
        <p>본문</p>
      </AdminShell>,
    );

    expect(html).toContain('aria-label="관리자 메뉴 펼치기"');
    expect(html).not.toContain('aria-label="관리자 메뉴 접기"');
  });

  it('저장값이 없으면 첫 렌더부터 열림이다', async () => {
    nav.pathname = '/admin/posts';
    const AdminShell = await loadShell();

    const html = renderToString(
      <AdminShell githubLogin="dummy-admin-login" avatarUrl={null}>
        <p>본문</p>
      </AdminShell>,
    );

    expect(html).toContain('aria-label="관리자 메뉴 접기"');
  });

  it.each(['weird', '', 'true'])('모르는 저장값 "%s"면 열림이다', async (value) => {
    window.localStorage.setItem(STORAGE_KEY, value);

    await renderShell();

    expect(toggleButton()).toBeInTheDocument();
  });

  it('저장값을 읽다 예외가 나도 틀을 열림으로 그린다', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });

    await renderShell();

    expect(toggleButton()).toBeInTheDocument();
    expect(screen.getByRole('main')).toBeInTheDocument();
  });

  it('저장(쓰기)이 실패해도 그 화면에서는 여닫기가 된다', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('quota', 'QuotaExceededError');
    });
    await renderShell();

    await userEvent.click(toggleButton());
    expect(toggleButton(false)).toBeInTheDocument();

    await userEvent.click(toggleButton(false));
    expect(toggleButton()).toBeInTheDocument();
  });
});

describe('본문 유지 (규약 9)', () => {
  function Draft() {
    const [count, setCount] = useState(0);
    return (
      <div>
        <label>
          제목
          <input defaultValue="" />
        </label>
        <button type="button" onClick={() => setCount(count + 1)}>
          세기 {count}
        </button>
      </div>
    );
  }

  it('열린 상태에서 입력하던 값과 본문의 상태는 여닫아도 그대로다(같은 요소, 다시 만들지 않는다)', async () => {
    await renderShell('/admin/posts', <Draft />);
    const input = screen.getByLabelText('제목');
    await userEvent.type(input, '쓰던 제목');
    await userEvent.click(screen.getByRole('button', { name: '세기 0' }));

    await userEvent.click(toggleButton());
    await userEvent.click(toggleButton(false));

    expect(screen.getByLabelText('제목')).toBe(input);
    expect(input).toHaveValue('쓰던 제목');
    expect(screen.getByRole('button', { name: '세기 1' })).toBeInTheDocument();
  });

  it('닫는 순간에도 입력 요소가 그대로이고 값이 남아 있다', async () => {
    await renderShell('/admin/posts', <Draft />);
    const input = screen.getByLabelText('제목');
    await userEvent.type(input, '닫을 때');

    await userEvent.click(toggleButton());

    expect(screen.getByLabelText('제목')).toBe(input);
    expect(input).toHaveValue('닫을 때');
  });
});

describe('로그아웃 (규약 7: 동작은 그대로)', () => {
  it('누르면 로그아웃을 요청하고, 끝나기 전에는 버튼이 비활성이다', async () => {
    logout.logoutAndLeave.mockReturnValue(new Promise(() => undefined));
    await renderShell();

    await userEvent.click(within(banner()).getByRole('button', { name: '로그아웃' }));

    expect(logout.logoutAndLeave).toHaveBeenCalledTimes(1);
    expect(within(banner()).getByRole('button', { name: '로그아웃' })).toBeDisabled();
  });

  it('실패하면 role="alert"로 안내하고 버튼을 다시 쓸 수 있다', async () => {
    logout.logoutAndLeave.mockResolvedValue(false);
    await renderShell();

    await userEvent.click(within(banner()).getByRole('button', { name: '로그아웃' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(LOGOUT_FAILED_MESSAGE);
    expect(within(banner()).getByRole('button', { name: '로그아웃' })).toBeEnabled();
  });

  it('실패 뒤 다시 시도하면 안내가 사라진다', async () => {
    logout.logoutAndLeave
      .mockResolvedValueOnce(false)
      .mockReturnValueOnce(new Promise(() => undefined));
    await renderShell();
    const click = () => userEvent.click(within(banner()).getByRole('button', { name: '로그아웃' }));
    await click();
    expect(await screen.findByRole('alert')).toBeInTheDocument();

    await click();

    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('성공하면(이동 중) 실패 안내를 그리지 않는다', async () => {
    logout.logoutAndLeave.mockResolvedValue(true);
    await renderShell();

    await userEvent.click(within(banner()).getByRole('button', { name: '로그아웃' }));

    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('768 미만 (규약 8, matchMedia 스텁)', () => {
  it('위쪽 줄에 여닫기 버튼과 현재 위치가 없고, 왼쪽에 "jblog 관리자" 링크가 있다(한 곳에만)', async () => {
    stubWidth(TABLET_MIN_WIDTH - 1);

    await renderShell('/admin/posts');

    expect(screen.queryByRole('button', { name: /관리자 메뉴 (접기|펼치기)/ })).toBeNull();
    expect(screen.queryByTestId('admin-location')).toBeNull();
    expect(brandLinks()).toHaveLength(1);
    expect(within(banner()).getByRole('link', { name: 'jblog 관리자' })).toHaveAttribute(
      'href',
      '/admin',
    );
    expect(within(banner()).getByRole('button', { name: '로그아웃' })).toBeInTheDocument();
  });

  it('DOM 순서는 건너뛰기 링크 → 위쪽 줄 → 가로 메뉴 → 본문이다', async () => {
    stubWidth(375);
    await renderShell();

    const nav = screen.getByRole('navigation', { name: '관리자 메뉴' });
    const follows = (earlier: HTMLElement, later: HTMLElement) =>
      Boolean(earlier.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(follows(screen.getByRole('link', { name: '본문으로 건너뛰기' }), banner())).toBe(true);
    expect(follows(banner(), nav)).toBe(true);
    expect(follows(nav, screen.getByRole('main'))).toBe(true);
  });

  it('닫힘이 저장돼 있어도 가로 메뉴의 이름·모양은 그대로다("그룹 메뉴" 이름을 쓰지 않는다)', async () => {
    window.localStorage.setItem(STORAGE_KEY, 'collapsed');
    stubWidth(375);

    await renderShell('/admin/posts');

    expect(screen.getByRole('link', { name: '글' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: '블로그 글' })).toBeNull();
    for (const link of menuLinks()) expect(link).not.toHaveAttribute('title');
  });

  it('닫힘이 저장돼 있어도 저장값은 지우거나 바꾸지 않는다(넓은 화면으로 돌아오면 닫힘)', async () => {
    window.localStorage.setItem(STORAGE_KEY, 'collapsed');
    const media = stubWidth(375);
    await renderShell();
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe('collapsed');

    media.resize(1024);

    expect(toggleButton(false)).toBeInTheDocument();
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe('collapsed');
  });

  it('창 폭을 오가면 모양이 따라 바뀐다(767 ↔ 768): 버튼·현재 위치·링크 한 곳', async () => {
    const media = stubWidth(767);
    await renderShell('/admin/posts');
    expect(screen.queryByRole('button', { name: '관리자 메뉴 접기' })).toBeNull();

    media.resize(768);
    expect(toggleButton()).toBeInTheDocument();
    expect(screen.getByTestId('admin-location')).toHaveTextContent('블로그 / 글');
    expect(brandLinks()).toHaveLength(1);
    expect(within(banner()).queryByRole('link', { name: 'jblog 관리자' })).toBeNull();

    media.resize(767);
    expect(screen.queryByRole('button', { name: '관리자 메뉴 접기' })).toBeNull();
    expect(screen.queryByTestId('admin-location')).toBeNull();
    expect(brandLinks()).toHaveLength(1);
    expect(within(banner()).getByRole('link', { name: 'jblog 관리자' })).toBeInTheDocument();
  });

  it('창 폭을 오가도 본문의 입력값은 그대로다', async () => {
    const media = stubWidth(1024);
    await renderShell('/admin/posts', <input aria-label="쓰던 칸" />);
    const input = screen.getByLabelText('쓰던 칸');
    await userEvent.type(input, '값');

    media.resize(500);
    media.resize(1024);

    expect(screen.getByLabelText('쓰던 칸')).toBe(input);
    expect(input).toHaveValue('값');
  });
});
