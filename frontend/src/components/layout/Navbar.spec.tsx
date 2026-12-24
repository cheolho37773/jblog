import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { polyfillDialog } from '../../../test/admin/browser-mocks';
import { Navbar } from './Navbar';

// Navbar는 Logo·메뉴·검색·테마 토글·모바일 메뉴를 조립하는 셸이다. 하위 훅만 모킹한다.
vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock('next-themes', () => ({
  useTheme: () => ({ resolvedTheme: 'light', setTheme: vi.fn() }),
}));

describe('Navbar', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('banner 영역에 로고 링크와 메뉴 링크가 있다', () => {
    render(<Navbar />);

    const banner = screen.getByRole('banner');
    expect(within(banner).getByRole('link', { name: 'jblog 홈' })).toHaveAttribute('href', '/');
    expect(within(banner).getAllByRole('link', { name: 'Blog' }).length).toBeGreaterThan(0);
  });

  it('banner 영역에 검색(searchbox)이 있다', () => {
    render(<Navbar />);

    const banner = screen.getByRole('banner');
    expect(within(banner).getByRole('searchbox', { name: '검색' })).toBeInTheDocument();
  });

  // M4-T3 규약 7: 공개 Navbar에는 테마 전환 버튼이 없다(공개 테마는 관리자가 정한다).
  it('테마 전환 버튼(switch)이 없다 — 데스크톱·모바일 폭 요소와 닫힌 모바일 메뉴 안까지', () => {
    render(<Navbar />);

    expect(screen.queryAllByRole('switch', { hidden: true })).toHaveLength(0);
    expect(screen.queryByRole('switch', { name: '다크 모드', hidden: true })).toBeNull();
  });

  it('모바일 메뉴를 열어도 테마 전환 버튼이 없다', async () => {
    polyfillDialog();
    // 모바일 메뉴는 열려 있는 동안 넓은 화면으로 바뀌는지 matchMedia로 지켜본다(jsdom에는 없다).
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    render(<Navbar />);
    const banner = screen.getByRole('banner');

    const hamburger = within(banner).getByRole('button', { name: '메뉴 열기' });

    await userEvent.click(hamburger);

    expect(hamburger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.queryAllByRole('switch', { hidden: true })).toHaveLength(0);
  });

  it('햄버거 버튼은 "메뉴 열기" 이름, aria-expanded=false, 존재하는 메뉴를 aria-controls로 가리킨다', () => {
    render(<Navbar />);

    const button = within(screen.getByRole('banner')).getByRole('button', { name: '메뉴 열기' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    const controlsId = button.getAttribute('aria-controls');
    expect(controlsId).toBeTruthy();
    expect(document.getElementById(controlsId as string)).not.toBeNull();
  });
});
