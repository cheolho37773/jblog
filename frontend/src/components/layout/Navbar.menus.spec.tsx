import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MENUS, type Menu } from './menus';
import { Navbar } from './Navbar';

// 구현 전에도 컴파일되도록(menus prop이 아직 타입에 없다) 느슨한 타입으로 넘긴다. next build가 spec도 타입 검사한다.
const menusProp = (menus: readonly Menu[]) => ({ menus }) as Record<string, unknown>;

/**
 * M3-20 ① 선작성: Navbar의 menus prop (지시서 동작 규약 12).
 * Navbar → NavLinks(데스크톱 "주요 메뉴")·MobileMenu → NavLinks(모바일 "모바일 메뉴") 모두 같은 목록을 받는다.
 */
vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock('next-themes', () => ({
  useTheme: () => ({ resolvedTheme: 'light', setTheme: vi.fn() }),
}));

const visible = MENUS.filter((menu) => !['Blog', 'Contact'].includes(menu.label));

const linksIn = (name: string) =>
  within(screen.getByRole('navigation', { name, hidden: true }))
    .getAllByRole('link', { hidden: true })
    .map((link) => link.textContent);

describe('Navbar menus prop', () => {
  it('menus를 주지 않으면 데스크톱·모바일 메뉴가 모두 5개다(기본값)', () => {
    render(<Navbar />);

    const all = ['Home', 'Blog', 'Projects', 'About', 'Contact'];
    expect(linksIn('주요 메뉴')).toEqual(all);
    expect(linksIn('모바일 메뉴')).toEqual(all);
  });

  it('받은 menus를 데스크톱 메뉴와 모바일 메뉴에 똑같이 보인다', () => {
    render(<Navbar {...menusProp(visible)} />);

    expect(linksIn('주요 메뉴')).toEqual(['Home', 'Projects', 'About']);
    expect(linksIn('모바일 메뉴')).toEqual(['Home', 'Projects', 'About']);
  });

  it('Home을 꺼도 로고는 "/" 링크로 남고 나머지 메뉴는 그대로다', () => {
    render(<Navbar {...menusProp(MENUS.filter((menu) => menu.label !== 'Home'))} />);

    const banner = screen.getByRole('banner');
    expect(linksIn('주요 메뉴')).toEqual(['Blog', 'Projects', 'About', 'Contact']);
    expect(linksIn('모바일 메뉴')).toEqual(['Blog', 'Projects', 'About', 'Contact']);
    expect(within(banner).getByRole('link', { name: 'jblog 홈' })).toHaveAttribute('href', '/');
  });

  it('menus가 빈 목록이어도 로고는 "/" 링크이고 메뉴 링크는 없다', () => {
    render(<Navbar {...menusProp([])} />);

    const banner = screen.getByRole('banner');
    const links = within(banner).getAllByRole('link', { hidden: true });
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/']);
    expect(within(banner).getByRole('link', { name: 'jblog 홈' })).toHaveAttribute('href', '/');
  });

  it('menus가 빈 목록이어도 검색·테마 토글·햄버거는 그대로다', () => {
    render(<Navbar {...menusProp([])} />);

    const banner = screen.getByRole('banner');
    expect(within(banner).getByRole('link', { name: 'jblog 홈' })).toBeInTheDocument();
    expect(within(banner).getByRole('searchbox', { name: '검색' })).toBeInTheDocument();
    expect(within(banner).getByRole('switch', { name: '다크 모드' })).toBeInTheDocument();
    expect(within(banner).getByRole('button', { name: '메뉴 열기' })).toBeInTheDocument();
  });

  it('sticky만 주던 기존 호출(sticky={false})도 그대로 동작한다', () => {
    render(<Navbar sticky={false} />);

    expect(screen.getByRole('banner').className).not.toContain('sticky');
    expect(linksIn('주요 메뉴')).toHaveLength(5);
  });
});
