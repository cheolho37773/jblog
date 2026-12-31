import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { AdminTabs } from './AdminTabs';

// 기준: M4-U1 지시서 "AdminTabsProps"·"모양 규칙" 표.

const TABS = [
  { value: 'all', label: '전체' },
  { value: 'draft', label: '작업 중' },
  { value: 'published', label: '발행됨' },
] as const;

function renderTabs(value: (typeof TABS)[number]['value'] = 'all', onChange = vi.fn()) {
  render(<AdminTabs label="글 상태" tabs={TABS} value={value} onChange={onChange} />);
  return onChange;
}

describe('AdminTabs', () => {
  it('label이 이름인 tablist 안에 tab이 탭 수만큼 있다', () => {
    renderTabs();

    const tablist = screen.getByRole('tablist', { name: '글 상태' });
    expect(tablist).toBeInTheDocument();
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      '전체',
      '작업 중',
      '발행됨',
    ]);
  });

  it('지금 탭만 aria-selected이다', () => {
    renderTabs('draft');

    expect(screen.getByRole('tab', { name: '작업 중' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: '전체' })).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByRole('tab', { name: '발행됨' })).toHaveAttribute('aria-selected', 'false');
  });

  it('지금 탭은 text-primary-text, 나머지는 text-muted이다', () => {
    renderTabs('draft');

    expect(screen.getByRole('tab', { name: '작업 중' }).className).toMatch(/\btext-primary-text\b/);
    expect(screen.getByRole('tab', { name: '전체' }).className).toMatch(/\btext-muted\b/);
    expect(screen.getByRole('tab', { name: '전체' }).className).not.toMatch(
      /\btext-primary-text\b/,
    );
  });

  it('다른 탭을 누르면 onChange가 그 값으로 한 번 호출된다', async () => {
    const onChange = renderTabs('all');

    await userEvent.click(screen.getByRole('tab', { name: '발행됨' }));

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('published');
  });
});
