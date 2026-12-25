import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LogoMark } from './LogoMark';

describe('LogoMark', () => {
  it('size를 가로·세로로 쓰고 viewBox 0 0 32 32인 장식(aria-hidden) svg이다', () => {
    render(<LogoMark size={28} />);

    const mark = screen.getByTestId('logo-mark');
    expect(mark.tagName.toLowerCase()).toBe('svg');
    expect(mark).toHaveAttribute('width', '28');
    expect(mark).toHaveAttribute('height', '28');
    expect(mark).toHaveAttribute('viewBox', '0 0 32 32');
    expect(mark).toHaveAttribute('aria-hidden', 'true');
  });

  it('size가 바뀌면 크기도 따라 바뀐다', () => {
    render(<LogoMark size={20} />);

    const mark = screen.getByTestId('logo-mark');
    expect(mark).toHaveAttribute('width', '20');
    expect(mark).toHaveAttribute('height', '20');
  });

  it('사각형 2개(바탕·커서), j 경로 1개, 점 1개로 이루어진다', () => {
    render(<LogoMark size={28} />);

    const mark = screen.getByTestId('logo-mark');
    expect(mark.querySelectorAll('rect')).toHaveLength(2);
    expect(mark.querySelectorAll('path')).toHaveLength(1);
    expect(mark.querySelectorAll('circle')).toHaveLength(1);
  });

  it('바탕 사각형은 32x32에 모서리 반지름 8, 첫 번째 rect이다', () => {
    render(<LogoMark size={28} />);

    const base = screen.getByTestId('logo-mark').querySelector('rect:first-of-type');
    expect(base).toHaveAttribute('width', '32');
    expect(base).toHaveAttribute('height', '32');
    expect(base).toHaveAttribute('rx', '8');
  });

  it('className을 svg에 전달한다', () => {
    render(<LogoMark size={28} className="extra-class" />);

    expect(screen.getByTestId('logo-mark')).toHaveClass('extra-class');
  });
});
