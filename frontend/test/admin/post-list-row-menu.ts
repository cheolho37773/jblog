import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

// 글 목록 행의 ⋯ 메뉴를 여는 단위 시험 도구 (M4-U4 규약 7). 메뉴는 document.body로 portal되어
// 행(tr) 안이 아니라 화면 전체에서 찾는다. 이름은 "<제목> 작업 더 보기"다.

export const rowMenuLabel = (title: string) => `${title} 작업 더 보기`;

/** 제목 링크가 있는 표의 행 */
export async function rowOfTitle(title: string): Promise<HTMLElement> {
  const link = await screen.findByRole('link', { name: title });
  const row = link.closest('tr');
  if (!row) throw new Error(`${title} 행을 찾지 못했다`);
  return row;
}

/** 행의 ⋯ 버튼을 마우스로 눌러 메뉴를 연다. 버튼과 메뉴를 돌려준다. */
export async function openRowMenu(title: string) {
  const row = await rowOfTitle(title);
  const trigger = within(row).getByRole('button', { name: rowMenuLabel(title) });
  await userEvent.click(trigger);
  const menu = await screen.findByRole('menu', { name: rowMenuLabel(title) });
  return { row, trigger, menu };
}

/** 메뉴 항목을 이름으로 골라 누른다(마우스). */
export async function chooseRowMenuItem(title: string, itemName: string) {
  const { menu, trigger } = await openRowMenu(title);
  await userEvent.click(within(menu).getByRole('menuitem', { name: itemName }));
  return { trigger };
}

/** 열린 메뉴의 항목 이름을 위에서부터 */
export const menuItemNames = (menu: HTMLElement) =>
  within(menu)
    .getAllByRole('menuitem')
    .map((item) => item.textContent?.trim());
