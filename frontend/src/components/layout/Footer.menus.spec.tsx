import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Footer } from './Footer';
import { MENUS } from './menus';

/**
 * M3-20 ① 선작성: Footer의 menus prop (지시서 동작 규약 12).
 * Quick Link 칸은 받은 menus와 RSS(항상)를 그린다. 기본값은 MENUS.
 */
const quickLinks = () => {
  const heading = within(screen.getByRole('contentinfo')).getByRole('heading', {
    name: 'Quick Link',
  });
  const column = heading.parentElement as HTMLElement;
  return within(column)
    .getAllByRole('link')
    .map((link) => [link.textContent, link.getAttribute('href')]);
};

const without = (...labels: string[]) => MENUS.filter((menu) => !labels.includes(menu.label));

describe('Footer menus prop', () => {
  it('menus를 주지 않으면 Home·Blog·Projects·About·Contact·RSS를 보인다(기본값)', () => {
    render(<Footer />);

    expect(quickLinks()).toEqual([
      ['Home', '/'],
      ['Blog', '/blog'],
      ['Projects', '/projects'],
      ['About', '/about'],
      ['Contact', '/about#contact'],
      ['RSS', '/feed.xml'],
    ]);
  });

  it('받은 menus와 RSS만 Quick Link에 보인다', () => {
    render(<Footer menus={without('Blog', 'Contact')} />);

    expect(quickLinks()).toEqual([
      ['Home', '/'],
      ['Projects', '/projects'],
      ['About', '/about'],
      ['RSS', '/feed.xml'],
    ]);
  });

  it('Home을 꺼도(menus에 없어도) 나머지 메뉴와 RSS는 그대로 보인다', () => {
    render(<Footer menus={without('Home')} />);

    expect(quickLinks()).toEqual([
      ['Blog', '/blog'],
      ['Projects', '/projects'],
      ['About', '/about'],
      ['Contact', '/about#contact'],
      ['RSS', '/feed.xml'],
    ]);
  });

  it('Blog만 받으면 Blog와 RSS만 남는다', () => {
    render(<Footer menus={[MENUS[1]!]} />);

    expect(quickLinks()).toEqual([
      ['Blog', '/blog'],
      ['RSS', '/feed.xml'],
    ]);
  });

  it('menus가 비어도 RSS 링크는 항상 둔다', () => {
    render(<Footer menus={[]} />);

    expect(quickLinks()).toEqual([['RSS', '/feed.xml']]);
  });

  it('menus를 줘도 Category 칸·소개·연락처 규칙은 그대로다', () => {
    render(
      <Footer
        menus={without('Blog')}
        categories={[{ name: '백엔드', slug: 'backend' }]}
        about="소개 문단입니다."
      />,
    );

    const footer = screen.getByRole('contentinfo');
    expect(within(footer).getByRole('heading', { name: 'Category' })).toBeInTheDocument();
    expect(within(footer).getByText('소개 문단입니다.')).toBeInTheDocument();
    expect(within(footer).queryByRole('link', { name: 'Blog' })).toBeNull();
  });
});
