import { render, screen, within } from '@testing-library/react';
import type { ComponentType } from 'react';
import { describe, expect, it } from 'vitest';

/**
 * M4-06a ① 선작성: 공용 칩 줄 FilterChips (지시서 "테스트 대상 인터페이스").
 * `CategoryChips`의 칩 줄을 옮긴 것이라 props만 다르고 DOM·모양은 같다(CategoryChips.spec.tsx와 블로그 E2E가 그쪽 회귀를 지킨다.
 * components는 features를 import할 수 없어 두 컴포넌트 DOM을 직접 비교하지 않는다):
 *   <nav aria-label={label} class="overflow-x-auto py-2"> <ul class="flex w-max gap-2 px-1"> <li> <Badge href solid|soft aria-current> ...
 */

type FilterChip = { key: string; label: string; href: string; isActive: boolean };
type ChipsProps = { label: string; chips: FilterChip[] };

const MODULE_PATH = './FilterChips';

async function renderChips(props: ChipsProps) {
  const { FilterChips } = (await import(/* @vite-ignore */ MODULE_PATH)) as {
    FilterChips: ComponentType<ChipsProps>;
  };
  return render(<FilterChips {...props} />);
}

const CHIPS: FilterChip[] = [
  { key: 'all', label: 'All', href: '/x', isActive: false },
  { key: 'a', label: '가', href: '/x?k=a', isActive: true },
  { key: 'b', label: '나', href: '/x?k=b', isActive: false },
];

describe('FilterChips', () => {
  it('label을 이름으로 가진 nav 안에 칩 수만큼 링크가 있다', async () => {
    await renderChips({ label: '시험 칩', chips: CHIPS });

    const nav = screen.getByRole('navigation', { name: '시험 칩' });
    expect(within(nav).getAllByRole('link')).toHaveLength(3);
  });

  it('각 칩은 label 글자와 href를 그대로 쓰고 순서도 그대로다', async () => {
    await renderChips({ label: '시험 칩', chips: CHIPS });

    const links = screen.getAllByRole('link');
    expect(links.map((link) => link.textContent)).toEqual(['All', '가', '나']);
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/x', '/x?k=a', '/x?k=b']);
  });

  it('isActive인 칩만 aria-current=page이고 solid, 나머지는 soft다', async () => {
    await renderChips({ label: '시험 칩', chips: CHIPS });

    const active = screen.getByRole('link', { name: '가' });
    expect(active).toHaveAttribute('aria-current', 'page');
    expect(active.className).toContain('bg-primary-strong');
    for (const name of ['All', '나']) {
      const link = screen.getByRole('link', { name });
      expect(link).not.toHaveAttribute('aria-current');
      expect(link.className).toContain('bg-primary-soft');
    }
  });

  it('선택된 칩이 없어도 그린다(모두 soft)', async () => {
    await renderChips({
      label: '시험 칩',
      chips: CHIPS.map((chip) => ({ ...chip, isActive: false })),
    });

    expect(screen.getAllByRole('link').filter((l) => l.getAttribute('aria-current'))).toHaveLength(
      0,
    );
  });

  it('가로 스크롤·줄바꿈 없음·세로 여백 구성이 카테고리 칩과 같다', async () => {
    const { container } = await renderChips({ label: '시험 칩', chips: CHIPS });

    const nav = container.querySelector('nav')!;
    expect(nav).toHaveClass('overflow-x-auto', 'py-2');
    expect(nav.querySelector('ul')).toHaveClass('flex', 'w-max', 'gap-2', 'px-1');
    for (const link of screen.getAllByRole('link')) expect(link).toHaveClass('whitespace-nowrap');
  });

  it('칩마다 목록 항목(li) 하나 안에 링크 하나가 들어 있다', async () => {
    const { container } = await renderChips({ label: '시험 칩', chips: CHIPS });

    const items = container.querySelectorAll('nav > ul > li');
    expect(items).toHaveLength(CHIPS.length);
    for (const item of items) expect(item.querySelectorAll('a')).toHaveLength(1);
  });
});
