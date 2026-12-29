import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  cellsOf,
  expectActionsHeaderIsScreenReaderOnly,
  expectNoUnconditionalSticky,
  hasClass,
  headerTexts,
  normalizeText,
  rowNamesByEditButton,
  rowOfEditLabel,
  tableOf,
} from '../../../../test/admin/list-table-checks';
import type { AdminCategory } from '../lib/category-api';
import { CategoryTable } from './CategoryTable';

/**
 * M4-U5 ① 선작성: 카테고리 표 (지시서 동작 규약 2~4·7·9).
 * 머리글 순서·이름·글·활성·작업, 순서 칸의 번호, 이름/slug 두 줄, 글 수 "3개"·"2개 · 작업본만 1개", 편집·삭제 아이콘 버튼.
 */

const make = (id: number, [name, slug]: [string, string], extra: Partial<AdminCategory> = {}) =>
  ({
    id,
    name,
    slug,
    sortOrder: id - 1,
    isActive: true,
    postCount: 0,
    draftOnlyCount: 0,
    ...extra,
  }) as AdminCategory;

const CATEGORIES = [
  make(1, ['백엔드', 'backend'], { postCount: 3 }),
  make(2, ['프론트엔드', 'frontend'], { postCount: 2, draftOnlyCount: 1 }),
  make(3, ['일상', 'daily'], { isActive: false }),
];

function renderTable(extra: Partial<Parameters<typeof CategoryTable>[0]> = {}) {
  const handlers = {
    onMove: vi.fn(),
    onToggleActive: vi.fn(),
    onEdit: vi.fn(),
    onDelete: vi.fn(),
  };
  render(
    <CategoryTable
      categories={CATEGORIES}
      orderLocked={false}
      isToggling={() => false}
      {...handlers}
      {...extra}
    />,
  );
  return handlers;
}

const cellsOfRow = (name: string) => cellsOf(rowOfEditLabel(name));

describe('CategoryTable 머리글 (규약 2)', () => {
  it('머리글은 순서·이름·글·활성·작업이고 slug·글 수 열은 따로 없다', () => {
    renderTable();

    expect(headerTexts()).toEqual(['순서', '이름', '글', '활성', '작업']);
  });

  it('"작업" 머리글은 스크린리더만 읽는다(sr-only)', () => {
    renderTable();

    expectActionsHeaderIsScreenReaderOnly();
  });

  it('머리글은 text-admin-group text-muted이고 옛 머리글 배경(bg-bg-subtle)·바깥 테두리가 없다', () => {
    renderTable();

    for (const header of within(tableOf()).getAllByRole('columnheader')) {
      expect(hasClass(header, 'text-admin-group')).toBe(true);
      expect(hasClass(header, 'text-muted')).toBe(true);
    }
    expect(tableOf().querySelector('thead')!.className).not.toMatch(/bg-bg-subtle/);
    expect(tableOf().parentElement!.className).not.toMatch(/(^|\s)border(\s|$)/);
  });

  it('칸은 순서·이름·글·활성·작업 다섯 개다', () => {
    renderTable();

    expect(cellsOfRow('백엔드')).toHaveLength(5);
  });

  it('줄은 서버가 준 순서 그대로다', () => {
    renderTable();

    expect(rowNamesByEditButton()).toEqual(['백엔드', '프론트엔드', '일상']);
  });
});

describe('CategoryTable 순서 칸 (규약 3)', () => {
  it('순서 번호가 1부터 줄마다 보이고 위·아래 아이콘 버튼이 함께 있다', () => {
    renderTable();

    ['백엔드', '프론트엔드', '일상'].forEach((name, index) => {
      const cell = cellsOfRow(name)[0]!;
      expect(within(cell).getByText(String(index + 1), { exact: true })).toBeInTheDocument();
      expect(within(cell).getByRole('button', { name: `${name} 위로 이동` })).toBeInTheDocument();
      expect(within(cell).getByRole('button', { name: `${name} 아래로 이동` })).toBeInTheDocument();
      expect(cell.querySelectorAll('svg')).toHaveLength(2);
    });
  });

  it('첫 줄의 위로·마지막 줄의 아래로는 꺼지고 나머지는 켜져 있다', () => {
    renderTable();

    expect(screen.getByRole('button', { name: '백엔드 위로 이동' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '백엔드 아래로 이동' })).toBeEnabled();
    expect(screen.getByRole('button', { name: '일상 위로 이동' })).toBeEnabled();
    expect(screen.getByRole('button', { name: '일상 아래로 이동' })).toBeDisabled();
  });

  it('요청 중(orderLocked)에는 모든 순서 버튼이 꺼진다', () => {
    renderTable({ orderLocked: true });

    for (const button of screen.getAllByRole('button', { name: /(위로|아래로) 이동$/ })) {
      expect(button).toBeDisabled();
    }
  });

  it('누르면 그 카테고리와 방향으로 onMove를 부른다', () => {
    const { onMove } = renderTable();

    fireEvent.click(screen.getByRole('button', { name: '프론트엔드 아래로 이동' }));

    expect(onMove).toHaveBeenCalledWith(CATEGORIES[1], 'down');
  });
});

describe('CategoryTable 이름 칸 두 줄 (규약 4)', () => {
  it('위에 이름(text-b4-medium text-strong), 아래에 slug(text-admin-group text-muted)가 같은 칸에 있다', () => {
    renderTable();

    const cell = cellsOfRow('백엔드')[1]!;
    const name = within(cell).getByText('백엔드', { exact: true });
    const slug = within(cell).getByText('backend', { exact: true });
    expect(hasClass(name, 'text-b4-medium')).toBe(true);
    expect(hasClass(name, 'text-strong')).toBe(true);
    expect(hasClass(slug, 'text-admin-group')).toBe(true);
    expect(hasClass(slug, 'text-muted')).toBe(true);
    expect(name.compareDocumentPosition(slug) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('긴 이름·긴 slug는 칸 안에서 줄이 바뀐다(wrap-anywhere)', () => {
    const longName = '아주 긴 이름의 카테고리를 좁은 화면에서도 보여 주는지 확인합니다';
    const longSlug = 'a-very-long-slug-that-has-no-natural-break-point-for-narrow-screens';
    renderTable({ categories: [make(9, [longName, longSlug])] });

    const cell = cellsOfRow(longName)[1]!;
    expect(hasClass(within(cell).getByText(longName, { exact: true }), 'wrap-anywhere')).toBe(true);
    expect(hasClass(within(cell).getByText(longSlug, { exact: true }), 'wrap-anywhere')).toBe(true);
  });
});

describe('CategoryTable 글 수 (규약 7)', () => {
  it('"3개", 작업본만 있는 글이 있으면 "2개 · 작업본만 1개", 0이면 "0개"', () => {
    renderTable();

    expect(normalizeText(cellsOfRow('백엔드')[2]!.textContent)).toBe('3개');
    expect(normalizeText(cellsOfRow('프론트엔드')[2]!.textContent)).toBe('2개 · 작업본만 1개');
    expect(normalizeText(cellsOfRow('일상')[2]!.textContent)).toBe('0개');
  });

  it('한 줄이다(whitespace-nowrap)', () => {
    renderTable();

    const cell = cellsOfRow('프론트엔드')[2]!;
    expect(
      cell.querySelector('.whitespace-nowrap') ??
        (hasClass(cell, 'whitespace-nowrap') ? cell : null),
    ).not.toBeNull();
  });

  it('옛 글자 "글 수"·"작업본만 <n>"(개 없음)은 없다', () => {
    renderTable();

    expect(screen.queryByText('글 수')).toBeNull();
    expect(tableOf().textContent).not.toContain('작업본만 1 ');
  });
});

describe('CategoryTable 활성 스위치와 행 작업 (규약 9·10)', () => {
  it('활성 스위치는 이름과 상태가 그대로고 누르면 onToggleActive를 부른다', () => {
    const { onToggleActive } = renderTable();

    expect(screen.getByRole('switch', { name: '백엔드 활성' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(screen.getByRole('switch', { name: '일상 활성' })).toHaveAttribute(
      'aria-checked',
      'false',
    );
    fireEvent.click(screen.getByRole('switch', { name: '일상 활성' }));
    expect(onToggleActive).toHaveBeenCalledWith(CATEGORIES[2]);
  });

  it('요청 중인 카테고리의 스위치만 꺼진다', () => {
    renderTable({ isToggling: (category) => category.id === 2 });

    expect(screen.getByRole('switch', { name: '프론트엔드 활성' })).toBeDisabled();
    expect(screen.getByRole('switch', { name: '백엔드 활성' })).toBeEnabled();
  });

  it('편집·삭제는 글자 없는 아이콘 버튼(Pencil·Trash2)이고 둘 다 회색이다', () => {
    renderTable();

    const actions = cellsOfRow('백엔드')[4]!;
    const edit = within(actions).getByRole('button', { name: '백엔드 편집' });
    const remove = within(actions).getByRole('button', { name: '백엔드 삭제' });
    expect(edit).toHaveAttribute('title', '백엔드 편집');
    expect(remove).toHaveAttribute('title', '백엔드 삭제');
    expect(edit.querySelector('svg')!.getAttribute('class')).toContain('lucide-pencil');
    expect(remove.querySelector('svg')!.getAttribute('class')).toContain('lucide-trash-2');
    for (const button of [edit, remove]) {
      expect(button.textContent?.trim()).toBe('');
      expect(hasClass(button, 'text-muted')).toBe(true);
      expect(hasClass(button, 'text-danger')).toBe(false);
    }
  });

  it('편집·삭제를 누르면 그 카테고리로 onEdit·onDelete를 부른다', () => {
    const { onEdit, onDelete } = renderTable();

    fireEvent.click(screen.getByRole('button', { name: '일상 편집' }));
    fireEvent.click(screen.getByRole('button', { name: '일상 삭제' }));

    expect(onEdit).toHaveBeenCalledWith(CATEGORIES[2]);
    expect(onDelete).toHaveBeenCalledWith(CATEGORIES[2]);
  });

  it('작업 칸 고정은 768 이상에서만이다(접두사 없는 sticky가 없다)', () => {
    renderTable();

    expectNoUnconditionalSticky(cellsOfRow('백엔드')[4]!);
  });
});
