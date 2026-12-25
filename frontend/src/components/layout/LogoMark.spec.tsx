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

  // 테두리 1.5px가 둥근 모서리까지 고르게 보이도록 획 절반만큼 안쪽에 그린다(획 포함 바깥 32x32·반지름 8, Codex FEAT-233 r1)
  it('바탕 사각형은 획 포함 32x32·모서리 반지름 8이 되게 0.75 안쪽에 그린 첫 번째 rect이다', () => {
    render(<LogoMark size={28} />);

    const base = screen.getByTestId('logo-mark').querySelector('rect:first-of-type');
    expect(base).toHaveAttribute('x', '0.75');
    expect(base).toHaveAttribute('y', '0.75');
    expect(base).toHaveAttribute('width', '30.5');
    expect(base).toHaveAttribute('height', '30.5');
    expect(base).toHaveAttribute('rx', '7.25');
    expect(base).toHaveAttribute('stroke-width', '1.5');
  });

  it('className을 svg에 전달한다', () => {
    render(<LogoMark size={28} className="extra-class" />);

    expect(screen.getByTestId('logo-mark')).toHaveClass('extra-class');
  });
});
