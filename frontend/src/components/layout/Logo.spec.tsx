import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Logo } from './Logo';

describe('Logo', () => {
  it('접근 가능한 이름이 "jblog 홈"인 홈(/) 링크이다', () => {
    render(<Logo />);

    expect(screen.getByRole('link', { name: 'jblog 홈' })).toHaveAttribute('href', '/');
  });

  it('글자 로고 "jblog"를 보여준다', () => {
    render(<Logo />);

    expect(screen.getByRole('link', { name: 'jblog 홈' })).toHaveTextContent('jblog');
  });

  it('링크 안에 로고 마크가 정확히 1개 있다', () => {
    render(<Logo />);

    const link = screen.getByRole('link', { name: 'jblog 홈' });
    expect(link.querySelectorAll('[data-testid="logo-mark"]')).toHaveLength(1);
  });

  it('마크는 장식이라 링크 이름을 바꾸지 않는다', () => {
    render(<Logo />);

    expect(screen.getByTestId('logo-mark')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByRole('link', { name: 'jblog 홈' })).toBeInTheDocument();
  });

  it('마크 기본 크기는 28이다', () => {
    render(<Logo />);

    expect(screen.getByTestId('logo-mark')).toHaveAttribute('width', '28');
    expect(screen.getByTestId('logo-mark')).toHaveAttribute('height', '28');
  });

  it('markSize={20}이면 마크 크기가 20이다', () => {
    render(<Logo markSize={20} />);

    expect(screen.getByTestId('logo-mark')).toHaveAttribute('width', '20');
    expect(screen.getByTestId('logo-mark')).toHaveAttribute('height', '20');
  });
});
