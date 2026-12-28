import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Pager } from './Pager';

// 기준: M4-U4 지시서 규약 9 — Pager의 버튼을 AdminButton secondary로 바꾼다. 이름·비활성 조건은 그대로다.
// 글 목록과 미디어 화면이 함께 쓴다(미디어 쪽 이동은 MediaLibrary.spec·e2e/admin-media.spec이 본다).

function renderPager(page: number, totalPages: number, onMove = vi.fn()) {
  render(<Pager page={page} totalPages={totalPages} onMove={onMove} />);
  return onMove;
}

describe('Pager', () => {
  it.each([0, 1])('전체 %i쪽이면 그리지 않는다', (totalPages) => {
    renderPager(1, totalPages);

    expect(screen.queryByRole('navigation', { name: '페이지' })).toBeNull();
  });

  it('"페이지" 탐색 안에 이전·다음 버튼과 "현재 / 전체"를 보인다', () => {
    renderPager(2, 5);

    const nav = screen.getByRole('navigation', { name: '페이지' });
    expect(nav).toHaveTextContent('2 / 5');
    expect(screen.getByRole('button', { name: '이전' })).toBeEnabled();
    expect(screen.getByRole('button', { name: '다음' })).toBeEnabled();
  });

  it('첫 쪽에서는 "이전"이, 마지막 쪽에서는 "다음"이 비활성이다', () => {
    const { unmount } = render(<Pager page={1} totalPages={3} onMove={vi.fn()} />);
    expect(screen.getByRole('button', { name: '이전' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '다음' })).toBeEnabled();
    unmount();

    render(<Pager page={3} totalPages={3} onMove={vi.fn()} />);
    expect(screen.getByRole('button', { name: '다음' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '이전' })).toBeEnabled();
  });

  it('누르면 이전·다음 쪽 번호로 onMove를 한 번 부르고, 비활성 버튼은 부르지 않는다', async () => {
    const onMove = renderPager(2, 3);

    await userEvent.click(screen.getByRole('button', { name: '이전' }));
    await userEvent.click(screen.getByRole('button', { name: '다음' }));

    expect(onMove.mock.calls).toEqual([[1], [3]]);

    const edge = renderPager(1, 2);
    await userEvent.click(screen.getAllByRole('button', { name: '이전' })[1]!);
    expect(edge).not.toHaveBeenCalled();
  });

  it('두 버튼은 AdminButton secondary 모양(흰 바탕·border-strong 테두리·rounded-admin-control)이다', () => {
    renderPager(2, 3);

    for (const name of ['이전', '다음']) {
      const className = screen.getByRole('button', { name }).className;
      expect(className).toMatch(/\bbg-surface\b/);
      expect(className).toMatch(/\bborder-border-strong\b/);
      expect(className).toMatch(/\brounded-admin-control\b/);
    }
  });

  it('두 버튼은 type="button"이다', () => {
    renderPager(2, 3);

    expect(screen.getByRole('button', { name: '이전' })).toHaveAttribute('type', 'button');
    expect(screen.getByRole('button', { name: '다음' })).toHaveAttribute('type', 'button');
  });
});
