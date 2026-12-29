import { screen, within } from '@testing-library/react';
import { expect } from 'vitest';

// M4-U5 ① 선작성: 카테고리·기술스택·경력 표 단위 검사가 같이 쓰는 도구(요소 찾기와 공통 기대).
// jsdom은 Tailwind CSS를 읽지 않으므로 모양은 클래스 이름(토큰)으로 보고, 계산된 값은 E2E(admin-list-tables-layout)가 본다.

export const normalizeText = (text: string | null | undefined) =>
  (text ?? '').replace(/\s+/g, ' ').trim();

/** 클래스 목록에서 `text-muted`처럼 접두사 없는 토큰만 찾는다(hover:text-muted 같은 변형은 제외). */
export const hasClass = (element: Element, token: string) =>
  element.className.toString().split(/\s+/).includes(token);

export const tableOf = () => screen.getByRole('table');

export const headerTexts = () =>
  within(tableOf())
    .getAllByRole('columnheader')
    .map((header) => normalizeText(header.textContent));

export const dataRows = () => within(tableOf()).getAllByRole('row').slice(1);

/** 줄은 "<이름> 편집" 버튼이 있는 tr이다. 같은 글자가 여러 칸에 있어도 줄을 정확히 찾는다. */
export const rowOfEditLabel = (name: string) =>
  within(tableOf())
    .getByRole('button', { name: `${name} 편집` })
    .closest('tr') as HTMLElement;

/** 표의 줄 순서대로 "<이름> 편집" 버튼에서 뗀 이름들. 칸 번호·칸 글자에 기대지 않는다. */
export const rowNamesByEditButton = () =>
  dataRows().map((row) => {
    const edit = row.querySelector<HTMLElement>('button[aria-label$=" 편집"]');
    return edit?.getAttribute('aria-label')?.replace(/ 편집$/, '') ?? '';
  });

export const cellsOf = (row: HTMLElement) => within(row).getAllByRole('cell');

/** 안에 글자가 정확히 text인 가장 안쪽 요소(자기 글자가 text인 요소). 없으면 throw. */
export function elementWithOwnText(root: HTMLElement, text: string): HTMLElement {
  const found = within(root).getByText(text, { exact: true });
  return found;
}

/** root 안에서 보이는 글자 전체가 정확히 text인 요소가 하나라도 있는가(조각난 글자의 줄 단위 검사). */
export const hasElementWithWholeText = (root: HTMLElement, text: string) =>
  [root, ...Array.from(root.querySelectorAll<HTMLElement>('*'))].some(
    (element) => normalizeText(element.textContent) === text,
  );

/** "작업" 머리글은 화면에는 보이지 않고 스크린리더만 읽는다. */
export function expectActionsHeaderIsScreenReaderOnly() {
  const header = within(tableOf()).getByRole('columnheader', { name: '작업' });
  const hidden = header.matches('.sr-only') ? header : header.querySelector('.sr-only');
  expect(hidden, '"작업" 글자를 감싼 sr-only 요소').not.toBeNull();
  expect(hidden).toHaveTextContent('작업');
}

/** 작업 칸 고정은 768 이상에서만이다: 접두사 없는 sticky 클래스가 없어야 한다(실제 동작은 E2E). */
export function expectNoUnconditionalSticky(cell: Element) {
  expect(hasClass(cell, 'sticky'), '768 미만에서도 고정하는 클래스').toBe(false);
}
