import { createEvent, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Plus } from 'lucide-react';
import { describe, expect, it, vi } from 'vitest';
import { AdminButton } from './AdminButton';

// 기준: M4-U1 지시서 "AdminButtonProps"·"모양 규칙" 표. 클래스는 토큰 이름까지만 본다.

const VARIANT_TOKENS = {
  primary: [/\bbg-primary-strong\b/, /\btext-on-primary\b/],
  secondary: [/\bbg-surface\b/, /\bborder-border-strong\b/, /\btext-strong\b/],
  text: [/\btext-body\b/],
  danger: [/\bbg-status-danger-bg\b/, /\btext-status-danger-text\b/],
} as const;

describe('AdminButton', () => {
  it('이름은 children 글자이고 폼을 제출하지 않도록 type="button"이다', () => {
    render(<AdminButton>저장</AdminButton>);

    expect(screen.getByRole('button', { name: '저장' })).toHaveAttribute('type', 'button');
  });

  it.each(Object.keys(VARIANT_TOKENS) as (keyof typeof VARIANT_TOKENS)[])(
    '%s는 모양 규칙 표의 토큰을 쓰고 rounded-admin-control·text-b5-medium을 가진다',
    (variant) => {
      render(<AdminButton variant={variant}>버튼</AdminButton>);
      const className = screen.getByRole('button').className;

      for (const token of VARIANT_TOKENS[variant]) expect(className).toMatch(token);
      expect(className).toMatch(/\brounded-admin-control\b/);
      expect(className).toMatch(/\btext-b5-medium\b|\btext-b4-medium\b/);
    },
  );

  it('variant를 주지 않으면 secondary이다', () => {
    render(<AdminButton>기본</AdminButton>);

    expect(screen.getByRole('button').className).toMatch(/\bborder-border-strong\b/);
    expect(screen.getByRole('button').className).toMatch(/\bbg-surface\b/);
  });

  it('text·danger는 테두리 색 토큰이 없다 (배경·테두리 없음)', () => {
    render(
      <>
        <AdminButton variant="text">글자</AdminButton>
        <AdminButton variant="danger">위험</AdminButton>
      </>,
    );

    expect(screen.getByRole('button', { name: '글자' }).className).not.toMatch(/\bborder-border/);
    expect(screen.getByRole('button', { name: '위험' }).className).not.toMatch(/\bborder-border/);
  });

  it('icon을 주면 글자 왼쪽에 18px 장식 아이콘이 나오고 이름은 글자만이다', () => {
    render(<AdminButton icon={Plus}>추가</AdminButton>);
    const button = screen.getByRole('button', { name: '추가' });
    const svg = button.querySelector('svg');

    expect(svg).not.toBeNull();
    expect(svg).toHaveAttribute('aria-hidden', 'true');
    expect(svg).toHaveAttribute('width', '18');
    expect(button.firstElementChild).toBe(svg);
  });

  it('클릭하면 onClick이 호출된다', async () => {
    const onClick = vi.fn();
    render(<AdminButton onClick={onClick}>저장</AdminButton>);

    await userEvent.click(screen.getByRole('button', { name: '저장' }));

    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('disabled이면 비활성이고 클릭해도 onClick이 호출되지 않는다', async () => {
    const onClick = vi.fn();
    render(
      <AdminButton disabled onClick={onClick}>
        저장
      </AdminButton>,
    );

    const button = screen.getByRole('button', { name: '저장' });
    await userEvent.click(button);

    expect(button).toBeDisabled();
    expect(onClick).not.toHaveBeenCalled();
  });

  it('className을 덧붙이면 충돌하는 모서리는 뒤의 것이 이긴다', () => {
    render(<AdminButton className="rounded-md">저장</AdminButton>);
    const className = screen.getByRole('button').className;

    expect(className).toMatch(/\brounded-md\b/);
    expect(className).not.toMatch(/\brounded-admin-control\b/);
  });

  describe('asChild (링크에 버튼 모양)', () => {
    it('자식 링크 하나만 렌더하고 variant 토큰이 링크에 적용된다', () => {
      const { container } = render(
        <AdminButton asChild variant="primary">
          <a href="/target">새 글</a>
        </AdminButton>,
      );

      const link = screen.getByRole('link', { name: '새 글' });
      expect(link).toHaveAttribute('href', '/target');
      expect(link.className).toMatch(/\bbg-primary-strong\b/);
      expect(link.className).toMatch(/\brounded-admin-control\b/);
      expect(screen.queryByRole('button')).not.toBeInTheDocument();
      expect(container.querySelector('a a, button a, a button')).toBeNull();
    });

    it('부모 onClick이 자식 링크에 합성된다', async () => {
      const onClick = vi.fn();
      render(
        <AdminButton asChild onClick={onClick}>
          <a href="/x">이동</a>
        </AdminButton>,
      );

      await userEvent.click(screen.getByRole('link', { name: '이동' }));

      expect(onClick).toHaveBeenCalledTimes(1);
    });

    it('disabled이면 aria-disabled이고 클릭의 기본 이동이 막히며 onClick이 호출되지 않는다', () => {
      const onClick = vi.fn();
      render(
        <AdminButton asChild disabled onClick={onClick}>
          <a href="/x">이동</a>
        </AdminButton>,
      );

      const link = screen.getByRole('link', { name: '이동' });
      const click = createEvent.click(link, { cancelable: true });
      fireEvent(link, click);

      expect(link).toHaveAttribute('aria-disabled', 'true');
      expect(click.defaultPrevented).toBe(true);
      expect(onClick).not.toHaveBeenCalled();
    });
  });
});
