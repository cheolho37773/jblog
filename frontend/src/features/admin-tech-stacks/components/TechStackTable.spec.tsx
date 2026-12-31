import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  cellsOf,
  expectActionsHeaderIsScreenReaderOnly,
  expectNoUnconditionalSticky,
  hasClass,
  hasElementWithWholeText,
  headerTexts,
  normalizeText,
  rowNamesByEditButton,
  rowOfEditLabel,
} from '../../../../test/admin/list-table-checks';
import type { AdminTechStack } from '../lib/tech-stack-api';
import { TECH_STACK_SCOPE_VIEWS } from '../lib/tech-stack-scope-view';
import type { TechLogoLookup } from '@/lib/tech-icons/use-tech-icon-lookup';
import { TechStackTable } from './TechStackTable';

/**
 * M4-U5 ① 선작성: 기술스택 표 (지시서 동작 규약 2~5·7·9).
 * 머리글(About: 순서·기술·Home 노출·작업, 프로젝트: 순서·기술·프로젝트·작업), 로고 상자(있음·없음·조회 중·조회 실패),
 * 이름/slug 두 줄과 " · 로고 없음", 프로젝트 수 "2개", 편집·삭제 아이콘 버튼.
 */

const make = (id: number, [name, slug, iconKey]: [string, string, string], extra = {}) =>
  ({
    id,
    name,
    slug,
    iconKey,
    category: null,
    showOnHome: true,
    sortOrder: id - 1,
    projectCount: 0,
    ...extra,
  }) as AdminTechStack;

const STACKS = [
  make(1, ['React', 'react', 'react'], { projectCount: 2 }),
  make(2, ['Java', 'java', 'java'], { showOnHome: false, projectCount: 0 }),
  make(3, ['Docker', 'docker', 'docker'], { projectCount: 1 }),
];
const LOGO_PATH = 'M2 2h20v20H2z';

/** React·Docker는 로고가 있고 Java는 조회됐지만 없다. */
const foundLogos: TechLogoLookup = (key) =>
  key === 'java' ? null : { key, title: key, path: LOGO_PATH };
/** 조회 중이거나 조회에 실패한 상태: 모든 키가 undefined. */
const unresolvedLogos: TechLogoLookup = () => undefined;

function renderTable(
  scope: 'ABOUT' | 'PROJECT',
  logos: TechLogoLookup = foundLogos,
  extra: Partial<Parameters<typeof TechStackTable>[0]> = {},
) {
  const handlers = {
    onMove: vi.fn(),
    onToggleHome: vi.fn(),
    onEdit: vi.fn(),
    onDelete: vi.fn(),
  };
  render(
    <TechStackTable
      view={TECH_STACK_SCOPE_VIEWS[scope]}
      techStacks={STACKS}
      logos={logos}
      orderLocked={false}
      isToggling={() => false}
      {...handlers}
      {...extra}
    />,
  );
  return handlers;
}

const cellsOfRow = (name: string) => cellsOf(rowOfEditLabel(name));
const NAME_CELL = 1;

describe('TechStackTable 머리글 (규약 2)', () => {
  it('About 머리글은 순서·기술·Home 노출·작업이다(로고·slug 열은 따로 없다)', () => {
    renderTable('ABOUT');

    expect(headerTexts()).toEqual(['순서', '기술', 'Home 노출', '작업']);
    expect(cellsOfRow('React')).toHaveLength(4);
  });

  it('프로젝트 머리글은 순서·기술·프로젝트·작업이다(Home 노출 열이 없다)', () => {
    renderTable('PROJECT');

    expect(headerTexts()).toEqual(['순서', '기술', '프로젝트', '작업']);
    expect(cellsOfRow('React')).toHaveLength(4);
    expect(screen.queryByRole('switch')).toBeNull();
  });

  it('"작업" 머리글은 스크린리더만 읽는다(sr-only)', () => {
    renderTable('ABOUT');

    expectActionsHeaderIsScreenReaderOnly();
  });

  it('줄은 서버가 준 순서 그대로다', () => {
    renderTable('ABOUT');

    expect(rowNamesByEditButton()).toEqual(['React', 'Java', 'Docker']);
  });
});

describe('TechStackTable 순서 칸 (규약 3)', () => {
  it('순서 번호가 1부터 보이고 첫 줄의 위로·마지막 줄의 아래로는 꺼진다', () => {
    renderTable('ABOUT');

    ['React', 'Java', 'Docker'].forEach((name, index) => {
      expect(
        within(cellsOfRow(name)[0]!).getByText(String(index + 1), { exact: true }),
      ).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: 'React 위로 이동' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Docker 아래로 이동' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Java 위로 이동' })).toBeEnabled();
  });

  it('누르면 그 기술과 방향으로 onMove를 부른다', () => {
    const { onMove } = renderTable('ABOUT');

    fireEvent.click(screen.getByRole('button', { name: 'Java 위로 이동' }));

    expect(onMove).toHaveBeenCalledWith(STACKS[1], 'up');
  });
});

describe('TechStackTable 기술 칸: 로고 상자와 두 줄 (규약 4·5)', () => {
  it('로고가 있으면 상자 안에 24px 로고(path)를 aria-hidden으로 그리고 slug 줄에 "로고 없음"이 없다', () => {
    renderTable('ABOUT');

    const cell = cellsOfRow('React')[NAME_CELL]!;
    const svgs = cell.querySelectorAll('svg');
    expect(svgs).toHaveLength(1);
    expect(svgs[0]).toHaveAttribute('aria-hidden', 'true');
    expect(svgs[0]!.querySelector('path')).toHaveAttribute('d', LOGO_PATH);
    expect(svgs[0]!.getAttribute('class') ?? '').not.toContain('lucide-box');
    expect(hasElementWithWholeText(cell, 'react')).toBe(true);
    expect(cell).not.toHaveTextContent('로고 없음');
  });

  it('맞는 로고가 없으면 Box 아이콘(장식)을 그리고 slug 뒤에 " · 로고 없음"을 붙인다', () => {
    renderTable('ABOUT');

    const cell = cellsOfRow('Java')[NAME_CELL]!;
    const icons = cell.querySelectorAll('svg');
    expect(icons).toHaveLength(1);
    expect(icons[0]).toHaveAttribute('aria-hidden', 'true');
    expect(icons[0]!.getAttribute('class') ?? '').toContain('lucide-box');
    expect(hasElementWithWholeText(cell, 'java · 로고 없음')).toBe(true);
  });

  it('조회 중이거나 조회에 실패한 키(undefined)는 상자만 비워 두고 "로고 없음"도 Box 아이콘도 보이지 않는다', () => {
    {
      renderTable('ABOUT', unresolvedLogos);

      for (const name of ['React', 'Java', 'Docker']) {
        const cell = cellsOfRow(name)[NAME_CELL]!;
        expect(cell.querySelectorAll('svg'), `${name} 칸의 아이콘`).toHaveLength(0);
        expect(cell).not.toHaveTextContent('로고 없음');
      }
      expect(screen.queryByText(/로고 없음/)).toBeNull();
      const slug = STACKS[1]!.slug;
      expect(hasElementWithWholeText(cellsOfRow('Java')[NAME_CELL]!, slug)).toBe(true);
    }
  });

  it('조회가 끝나지 않은 키만 비고 끝난 키는 그대로 그린다', () => {
    renderTable('ABOUT', (key) =>
      key === 'react' ? { key, title: key, path: LOGO_PATH } : undefined,
    );

    expect(cellsOfRow('React')[NAME_CELL]!.querySelectorAll('svg')).toHaveLength(1);
    expect(cellsOfRow('Docker')[NAME_CELL]!.querySelectorAll('svg')).toHaveLength(0);
    expect(screen.queryByText(/로고 없음/)).toBeNull();
  });

  it('이름(text-b4-medium text-strong) 아래에 slug(text-admin-group text-muted)가 있다', () => {
    renderTable('ABOUT');

    const cell = cellsOfRow('React')[NAME_CELL]!;
    const name = within(cell).getByText('React', { exact: true });
    const slug = within(cell).getByText('react', { exact: true });
    expect(hasClass(name, 'text-b4-medium')).toBe(true);
    expect(hasClass(name, 'text-strong')).toBe(true);
    expect(hasClass(slug, 'text-admin-group')).toBe(true);
    expect(hasClass(slug, 'text-muted')).toBe(true);
    expect(name.compareDocumentPosition(slug) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('로고가 있어도 표에 옛 "로고" 열이나 "로고 없음" 칸은 없다', () => {
    renderTable('ABOUT');

    expect(screen.queryByRole('columnheader', { name: '로고' })).toBeNull();
    expect(screen.queryByRole('columnheader', { name: 'slug' })).toBeNull();
  });
});

describe('TechStackTable Home 노출·프로젝트 수·행 작업 (규약 7·9)', () => {
  it('About: Home 노출 스위치는 이름과 상태가 그대로고 누르면 onToggleHome을 부른다', () => {
    const { onToggleHome } = renderTable('ABOUT');

    expect(screen.getByRole('switch', { name: 'React Home 노출' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(screen.getByRole('switch', { name: 'Java Home 노출' })).toHaveAttribute(
      'aria-checked',
      'false',
    );
    fireEvent.click(screen.getByRole('switch', { name: 'Java Home 노출' }));
    expect(onToggleHome).toHaveBeenCalledWith(STACKS[1]);
  });

  it('프로젝트: 프로젝트 수는 "2개"·"0개"로 한 줄에 보인다', () => {
    renderTable('PROJECT');

    const react = cellsOfRow('React')[2]!;
    expect(normalizeText(react.textContent)).toBe('2개');
    expect(normalizeText(cellsOfRow('Java')[2]!.textContent)).toBe('0개');
    expect(
      react.querySelector('.whitespace-nowrap') ??
        (hasClass(react, 'whitespace-nowrap') ? react : null),
    ).not.toBeNull();
  });

  it('About에는 프로젝트 수가 보이지 않는다', () => {
    renderTable('ABOUT');

    expect(screen.queryByText('2개')).toBeNull();
  });

  it('편집·삭제는 글자 없는 회색 아이콘 버튼(Pencil·Trash2)이고 누르면 onEdit·onDelete를 부른다', () => {
    const { onEdit, onDelete } = renderTable('PROJECT');

    const actions = cellsOfRow('Docker')[3]!;
    const edit = within(actions).getByRole('button', { name: 'Docker 편집' });
    const remove = within(actions).getByRole('button', { name: 'Docker 삭제' });
    expect(edit.querySelector('svg')!.getAttribute('class')).toContain('lucide-pencil');
    expect(remove.querySelector('svg')!.getAttribute('class')).toContain('lucide-trash-2');
    for (const button of [edit, remove]) {
      expect(button.textContent?.trim()).toBe('');
      expect(hasClass(button, 'text-danger')).toBe(false);
      expect(button).toHaveAttribute('title', button.getAttribute('aria-label'));
    }
    fireEvent.click(edit);
    fireEvent.click(remove);
    expect(onEdit).toHaveBeenCalledWith(STACKS[2]);
    expect(onDelete).toHaveBeenCalledWith(STACKS[2]);
    expectNoUnconditionalSticky(actions);
  });
});
