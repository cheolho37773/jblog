import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MENUS, type Menu } from './menus';
import { MobileMenu } from './MobileMenu';

// 구현 전에도 컴파일되도록(menus prop이 아직 타입에 없다) 느슨한 타입으로 넘긴다. next build가 spec도 타입 검사한다.
const menusProp = (menus: readonly Menu[]) => ({ menus }) as Record<string, unknown>;

/**
 * M3-20 ① 선작성: MobileMenu의 menus prop (지시서 동작 규약 12).
 * 모바일 메뉴 안의 NavLinks("모바일 메뉴")가 받은 menus만 그린다. 기본값은 MENUS.
 * 닫힌 dialog는 접근성 트리에서 빠지므로 hidden: true로 찾는다.
 */
vi.mock('next/navigation', () => ({
  usePathname: () => '/',
}));

const menuLinks = () =>
  within(screen.getByRole('navigation', { name: '모바일 메뉴', hidden: true }))
    .getAllByRole('link', { hidden: true })
    .map((link) => link.textContent);

describe('MobileMenu menus prop', () => {
  it('menus를 주지 않으면 5개 메뉴를 모두 보인다(기본값)', () => {
    render(<MobileMenu />);

    expect(menuLinks()).toEqual(['Home', 'Blog', 'Projects', 'About', 'Contact']);
  });

  it('받은 menus만 보인다(Blog·Contact 없음)', () => {
    render(
      <MobileMenu
        {...menusProp(MENUS.filter((menu) => !['Blog', 'Contact'].includes(menu.label)))}
      />,
    );

    expect(menuLinks()).toEqual(['Home', 'Projects', 'About']);
  });

  it('Home을 꺼도(menus에 없어도) 나머지가 그대로 보인다', () => {
    render(<MobileMenu {...menusProp(MENUS.filter((menu) => menu.label !== 'Home'))} />);

    expect(menuLinks()).toEqual(['Blog', 'Projects', 'About', 'Contact']);
  });

  it('menus가 빈 목록이면 메뉴 링크가 없고 오류 없이 그려진다', () => {
    render(<MobileMenu {...menusProp([])} />);

    expect(screen.queryAllByRole('link', { hidden: true })).toHaveLength(0);
  });

  it('menus가 빈 목록이어도 햄버거 버튼은 그대로 있다', () => {
    render(<MobileMenu {...menusProp([])} />);

    expect(screen.getByRole('button', { name: '메뉴 열기' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
  });
});
