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
} from '../../../../test/admin/list-table-checks';
import type { AdminExperience } from '../lib/experience-api';
import { ExperienceTable } from './ExperienceTable';

/**
 * M4-U5 ① 선작성: 경력 표 (지시서 동작 규약 2·3·4·6·8·9).
 * 머리글 순서·회사와 직함·기간·작업, 로고(이미지 object-contain alt="" / 없음: Building2 장식 + sr-only "로고 없음"),
 * 회사/직함 두 줄, 기간 "2023.03 – 진행 중"(StatusTag success), 편집·삭제 아이콘 버튼("<회사> <직함> 편집").
 */

const EN_DASH = '\u2013';

const make = (
  id: number,
  [company, role]: [string, string],
  extra: Partial<AdminExperience> = {},
) =>
  ({
    id,
    company,
    role,
    startedOn: '2020-01-01',
    endedOn: '2021-12-31',
    description: '설명',
    logoUrl: null,
    sortOrder: id - 1,
    ...extra,
  }) as AdminExperience;

const EXPERIENCES = [
  make(1, ['Alpha Labs', 'Backend Developer'], {
    startedOn: '2023-03-01',
    endedOn: null,
    logoUrl: '/uploads/alpha.png',
  }),
  make(2, ['Beta Works', 'Developer'], { startedOn: '2021-09-01', endedOn: '2023-02-28' }),
  make(3, ['Beta Works', 'Intern'], { startedOn: '2019-05-10', endedOn: '2019-05-20' }),
];
const NAMES = ['Alpha Labs Backend Developer', 'Beta Works Developer', 'Beta Works Intern'];

function renderTable() {
  const handlers = { onMove: vi.fn(), onEdit: vi.fn(), onDelete: vi.fn() };
  render(<ExperienceTable experiences={EXPERIENCES} orderLocked={false} {...handlers} />);
  return handlers;
}

const cellsOfRow = (name: string) => cellsOf(rowOfEditLabel(name));
const NAME_CELL = 1;
const PERIOD_CELL = 2;
const ACTIONS_CELL = 3;

describe('ExperienceTable 머리글 (규약 2)', () => {
  it('머리글은 순서·회사와 직함·기간·작업이고 로고·회사·직함 열은 따로 없다', () => {
    renderTable();

    expect(headerTexts()).toEqual(['순서', '회사와 직함', '기간', '작업']);
    expect(cellsOfRow(NAMES[0]!)).toHaveLength(4);
  });

  it('"작업" 머리글은 스크린리더만 읽는다(sr-only)', () => {
    renderTable();

    expectActionsHeaderIsScreenReaderOnly();
  });

  it('줄은 서버가 준 순서 그대로고 줄 이름은 "<회사> <직함>"이다', () => {
    renderTable();

    expect(rowNamesByEditButton()).toEqual(NAMES);
  });
});

describe('ExperienceTable 순서 칸 (규약 3)', () => {
  it('순서 번호가 1부터 보이고 첫 줄의 위로·마지막 줄의 아래로는 꺼진다', () => {
    renderTable();

    NAMES.forEach((name, index) => {
      expect(
        within(cellsOfRow(name)[0]!).getByText(String(index + 1), { exact: true }),
      ).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: `${NAMES[0]} 위로 이동` })).toBeDisabled();
    expect(screen.getByRole('button', { name: `${NAMES[2]} 아래로 이동` })).toBeDisabled();
    expect(screen.getByRole('button', { name: `${NAMES[1]} 위로 이동` })).toBeEnabled();
  });

  it('같은 회사의 두 줄도 이름으로 구분되어 누르면 그 줄로 onMove를 부른다', () => {
    const { onMove } = renderTable();

    fireEvent.click(screen.getByRole('button', { name: 'Beta Works Intern 위로 이동' }));

    expect(onMove).toHaveBeenCalledWith(EXPERIENCES[2], 'up');
    expect(screen.queryByRole('button', { name: 'Beta Works 위로 이동' })).toBeNull();
  });
});

describe('ExperienceTable 회사/직함 두 줄과 로고 (규약 4·6)', () => {
  it('위에 회사(text-b4-medium text-strong), 아래에 직함(text-admin-group text-muted)', () => {
    renderTable();

    const cell = cellsOfRow(NAMES[0]!)[NAME_CELL]!;
    const company = within(cell).getByText('Alpha Labs', { exact: true });
    const role = within(cell).getByText('Backend Developer', { exact: true });
    expect(hasClass(company, 'text-b4-medium')).toBe(true);
    expect(hasClass(company, 'text-strong')).toBe(true);
    expect(hasClass(role, 'text-admin-group')).toBe(true);
    expect(hasClass(role, 'text-muted')).toBe(true);
    expect(company.compareDocumentPosition(role) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('로고가 있으면 alt=""인 object-contain 이미지를 그리고 "로고 없음"·Building2가 없다', () => {
    renderTable();

    const cell = cellsOfRow(NAMES[0]!)[NAME_CELL]!;
    const image = cell.querySelector('img')!;
    expect(image).toHaveAttribute('src', '/uploads/alpha.png');
    expect(image).toHaveAttribute('alt', '');
    expect(hasClass(image, 'object-contain')).toBe(true);
    expect(cell).not.toHaveTextContent('로고 없음');
    expect(cell.querySelector('svg')).toBeNull();
  });

  it('로고가 없으면 이미지 없이 Building2 아이콘(장식)을 그리고 스크린리더에는 "로고 없음"(sr-only)을 읽어 준다', () => {
    renderTable();

    const cell = cellsOfRow(NAMES[1]!)[NAME_CELL]!;
    expect(cell.querySelector('img')).toBeNull();
    const icon = cell.querySelector('svg')!;
    expect(icon).toHaveAttribute('aria-hidden', 'true');
    expect(icon.getAttribute('class') ?? '').toContain('lucide-building-2');
    const hidden = within(cell).getByText('로고 없음', { exact: true });
    expect(hasClass(hidden, 'sr-only')).toBe(true);
  });

  it('긴 회사 이름·직함은 칸 안에서 줄이 바뀐다(wrap-anywhere)', () => {
    const longCompany = '아주 긴 회사 이름을 좁은 화면에서도 보여 주는지 확인하는 주식회사';
    const longRole = '시니어 소프트웨어 엔지니어링 리드 매니저 겸 아키텍트';
    render(
      <ExperienceTable
        experiences={[make(9, [longCompany, longRole])]}
        orderLocked={false}
        onMove={vi.fn()}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
      />,
    );

    const cell = cellsOfRow(`${longCompany} ${longRole}`)[NAME_CELL]!;
    expect(hasClass(within(cell).getByText(longCompany, { exact: true }), 'wrap-anywhere')).toBe(
      true,
    );
    expect(hasClass(within(cell).getByText(longRole, { exact: true }), 'wrap-anywhere')).toBe(true);
  });
});

describe('ExperienceTable 기간 (규약 8)', () => {
  it('끝난 경력은 formatPeriod 결과 그대로다(끝남·같은 달)', () => {
    renderTable();

    expect(normalizeText(cellsOfRow(NAMES[1]!)[PERIOD_CELL]!.textContent)).toBe(
      `2021.09 ${EN_DASH} 2023.02`,
    );
    expect(normalizeText(cellsOfRow(NAMES[2]!)[PERIOD_CELL]!.textContent)).toBe('2019.05');
    expect(screen.getAllByText('진행 중')).toHaveLength(1);
  });

  it('진행 중이면 "2023.03 –" 뒤에 StatusTag success "진행 중"이 붙고 읽히는 글자는 "2023.03 – 진행 중"이다', () => {
    renderTable();

    const cell = cellsOfRow(NAMES[0]!)[PERIOD_CELL]!;
    expect(normalizeText(cell.textContent)).toBe(`2023.03 ${EN_DASH} 진행 중`);
    const tag = within(cell).getByText('진행 중', { exact: true });
    expect(hasClass(tag, 'bg-status-success-bg')).toBe(true);
    expect(hasClass(tag, 'text-status-success-text')).toBe(true);
    expect(tag.querySelector('[aria-hidden="true"]'), '앞의 점').not.toBeNull();
    const before = normalizeText(cell.firstChild?.textContent);
    expect(before.startsWith(`2023.03 ${EN_DASH}`)).toBe(true);
  });

  it('기간 칸은 한 줄이다(whitespace-nowrap)', () => {
    renderTable();

    const cell = cellsOfRow(NAMES[0]!)[PERIOD_CELL]!;
    expect(
      cell.querySelector('.whitespace-nowrap') ??
        (hasClass(cell, 'whitespace-nowrap') ? cell : null),
    ).not.toBeNull();
  });
});

describe('ExperienceTable 행 작업 (규약 9)', () => {
  it('편집·삭제는 글자 없는 회색 아이콘 버튼(Pencil·Trash2)이고 이름은 "<회사> <직함> 편집·삭제"다', () => {
    const { onEdit, onDelete } = renderTable();

    const actions = cellsOfRow(NAMES[2]!)[ACTIONS_CELL]!;
    const edit = within(actions).getByRole('button', { name: 'Beta Works Intern 편집' });
    const remove = within(actions).getByRole('button', { name: 'Beta Works Intern 삭제' });
    expect(edit.querySelector('svg')!.getAttribute('class')).toContain('lucide-pencil');
    expect(remove.querySelector('svg')!.getAttribute('class')).toContain('lucide-trash-2');
    for (const button of [edit, remove]) {
      expect(button.textContent?.trim()).toBe('');
      expect(hasClass(button, 'text-danger')).toBe(false);
      expect(button).toHaveAttribute('title', button.getAttribute('aria-label'));
    }
    fireEvent.click(edit);
    fireEvent.click(remove);
    expect(onEdit).toHaveBeenCalledWith(EXPERIENCES[2]);
    expect(onDelete).toHaveBeenCalledWith(EXPERIENCES[2]);
    expectNoUnconditionalSticky(actions);
  });
});
