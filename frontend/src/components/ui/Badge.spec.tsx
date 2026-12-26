import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Badge } from './Badge';

// 클래스 이름 자체가 아니라 "variant마다 다르다"와 "토큰 유틸만 쓴다"를 확인한다 (구현 자유도 유지).
const HEX_COLOR = /#[0-9a-f]{3,8}\b/i;

// 구현 전에는 Badge 타입에 'sm'이 없어 컴파일이 깨지므로 타입만 좁혀 둔다(구현 뒤에도 그대로 유효하다).
const SM = 'sm' as unknown as 'md';

function classNameOf(props: Partial<React.ComponentProps<typeof Badge>>): string {
  const { unmount, container } = render(<Badge {...props}>배지</Badge>);
  const className = (container.firstElementChild as HTMLElement).className;
  unmount();
  return className;
}

describe('Badge', () => {
  it('내용을 보여준다', () => {
    render(<Badge>React</Badge>);

    expect(screen.getByText('React')).toBeInTheDocument();
  });

  it('solid와 soft는 서로 다른 클래스로 렌더된다', () => {
    expect(classNameOf({ variant: 'solid' })).not.toBe(classNameOf({ variant: 'soft' }));
  });

  it('md와 lg는 서로 다른 클래스로 렌더된다', () => {
    expect(classNameOf({ size: 'md' })).not.toBe(classNameOf({ size: 'lg' }));
  });

  // M4-05c: sm 크기 추가(text-badge-sm px-2 py-0.5). 기존 md·lg는 그대로다(지시서 인터페이스 표).
  it('sm은 md·lg와 다른 클래스로 렌더된다', () => {
    const sm = classNameOf({ size: SM });

    expect(sm).not.toBe(classNameOf({ size: 'md' }));
    expect(sm).not.toBe(classNameOf({ size: 'lg' }));
  });

  it('sm은 배지 전용 글자 토큰(text-badge-sm)과 작은 여백(px-2 py-0.5)을 쓴다', () => {
    expect(classNameOf({ size: SM }).split(' ')).toEqual(
      expect.arrayContaining(['text-badge-sm', 'px-2', 'py-0.5']),
    );
  });

  it('sm은 md의 여백(px-2.5 py-1)을 쓰지 않는다', () => {
    const classes = classNameOf({ size: SM }).split(' ');

    expect(classes).not.toContain('px-2.5');
    expect(classes).not.toContain('py-1');
  });

  it('기존 md·lg 여백은 그대로다', () => {
    expect(classNameOf({ size: 'md' }).split(' ')).toEqual(
      expect.arrayContaining(['px-2.5', 'py-1']),
    );
    expect(classNameOf({ size: 'lg' }).split(' ')).toEqual(
      expect.arrayContaining(['px-3', 'py-1.5']),
    );
  });

  it('sm에서도 variant마다 색이 다르고 hex를 쓰지 않는다', () => {
    const soft = classNameOf({ variant: 'soft', size: SM });
    const solid = classNameOf({ variant: 'solid', size: SM });

    expect(soft).not.toBe(solid);
    expect(soft).not.toMatch(HEX_COLOR);
  });

  it('색은 디자인 토큰 유틸만 쓰고 hex를 쓰지 않는다', () => {
    for (const variant of ['solid', 'soft'] as const) {
      const className = classNameOf({ variant });
      expect(className).toMatch(/primary/);
      expect(className).not.toMatch(HEX_COLOR);
    }
  });

  it('href가 없으면 링크가 아니다', () => {
    render(<Badge>React</Badge>);

    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('href가 있으면 해당 주소의 링크가 된다', () => {
    render(<Badge href="/blog?category=react">React</Badge>);

    expect(screen.getByRole('link', { name: 'React' })).toHaveAttribute(
      'href',
      '/blog?category=react',
    );
  });
});
