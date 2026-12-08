import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MENUS, type Menu } from './menus';
import { NavLinks } from './NavLinks';

// 구현 전에도 컴파일되도록(menus prop이 아직 타입에 없다) 느슨한 타입으로 넘긴다. next build가 spec도 타입 검사한다.
const menusProp = (menus: readonly Menu[]) => ({ menus }) as Record<string, unknown>;

/**
 * M3-20 ① 선작성: NavLinks의 menus prop (지시서 동작 규약 12).
 * 선택 prop이고 기본값은 MENUS다. 현재 위치 표시 규칙은 그대로다.
 */
const navigationState = vi.hoisted(() => ({ pathname: '/' }));

vi.mock('next/navigation', () => ({
  usePathname: () => navigationState.pathname,
}));

const without = (...labels: string[]) => MENUS.filter((menu) => !labels.includes(menu.label));
const names = () => screen.getAllByRole('link').map((link) => link.textContent);

beforeEach(() => {
  navigationState.pathname = '/';
});

describe('NavLinks menus prop', () => {
  it('menus를 주지 않으면 MENUS 5개를 모두 보인다(기본값)', () => {
    render(<NavLinks />);

    expect(names()).toEqual(['Home', 'Blog', 'Projects', 'About', 'Contact']);
  });

  it('받은 menus만 그 순서로, 각자의 주소로 보인다', () => {
    render(<NavLinks {...menusProp(without('Blog', 'Contact'))} />);

    expect(names()).toEqual(['Home', 'Projects', 'About']);
    expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
      '/',
      '/projects',
      '/about',
    ]);
  });

  it('Home을 꺼도(menus에 없어도) 나머지가 순서대로 보인다', () => {
    render(<NavLinks {...menusProp(without('Home'))} />);

    expect(names()).toEqual(['Blog', 'Projects', 'About', 'Contact']);
  });

  it('Home이 빠진 목록으로 "/"에 있어도 현재 위치 표시가 어디에도 붙지 않는다', () => {
    navigationState.pathname = '/';
    render(<NavLinks {...menusProp(without('Home'))} />);

    expect(
      screen.getAllByRole('link').filter((link) => link.getAttribute('aria-current') === 'page'),
    ).toHaveLength(0);
  });

  it('menus가 빈 목록이면 링크가 없고 오류 없이 그려진다', () => {
    render(<NavLinks {...menusProp([])} />);

    expect(screen.queryAllByRole('link')).toHaveLength(0);
  });

  it('빠진 메뉴의 링크는 DOM에 없다', () => {
    render(<NavLinks {...menusProp(without('Blog'))} />);

    expect(screen.queryByRole('link', { name: 'Blog' })).toBeNull();
  });

  it('남은 메뉴의 현재 위치 표시는 그대로다(/about → About만 aria-current)', () => {
    navigationState.pathname = '/about';
    render(<NavLinks {...menusProp(without('Blog'))} />);

    const current = screen
      .getAllByRole('link')
      .filter((link) => link.getAttribute('aria-current') === 'page')
      .map((link) => link.textContent);
    expect(current).toEqual(['About']);
  });

  it('끈 메뉴의 페이지(/blog)에 있어도 그 메뉴는 나타나지 않고 다른 링크가 현재 위치가 되지 않는다', () => {
    navigationState.pathname = '/blog/some-post';
    render(<NavLinks {...menusProp(without('Blog'))} />);

    expect(screen.queryByRole('link', { name: 'Blog' })).toBeNull();
    expect(
      screen.getAllByRole('link').filter((link) => link.getAttribute('aria-current') === 'page'),
    ).toHaveLength(0);
  });
});
