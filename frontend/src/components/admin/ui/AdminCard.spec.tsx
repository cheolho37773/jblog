import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AdminCard } from './AdminCard';

// 기준: M4-U1 지시서 "AdminCardProps"·"모양 규칙" 표.

describe('AdminCard', () => {
  it('기본은 section 요소이다', () => {
    const { container } = render(<AdminCard>내용</AdminCard>);

    expect(container.firstElementChild?.tagName).toBe('SECTION');
  });

  it("as='div'이면 div, as='li'이면 li로 그린다", () => {
    const { container: divContainer } = render(<AdminCard as="div">내용</AdminCard>);
    const { container: listContainer } = render(
      <ul>
        <AdminCard as="li">내용</AdminCard>
      </ul>,
    );

    expect(divContainer.firstElementChild?.tagName).toBe('DIV');
    expect(listContainer.querySelector('ul > li')).not.toBeNull();
  });

  it('admin-line 1px 테두리, rounded-lg, surface 배경이고 그림자가 없다', () => {
    const { container } = render(<AdminCard>내용</AdminCard>);
    const className = (container.firstElementChild as HTMLElement).className;

    expect(className).toMatch(/(?<![\w:-])border\b/);
    expect(className).toMatch(/\bborder-admin-line\b/);
    expect(className).toMatch(/\brounded-lg\b/);
    expect(className).toMatch(/\bbg-surface\b/);
    expect(className).not.toMatch(/\bshadow/);
  });

  it('HTML 속성(aria-label 등)과 children을 전달하고 className을 덧붙인다', () => {
    render(
      <AdminCard aria-label="요약" className="mt-4">
        <p>본문</p>
      </AdminCard>,
    );

    const card = screen.getByRole('region', { name: '요약' });
    expect(card.className).toMatch(/\bmt-4\b/);
    expect(card).toHaveTextContent('본문');
  });
});
