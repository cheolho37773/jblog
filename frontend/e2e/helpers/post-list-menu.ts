import { expect, type Locator, type Page } from '@playwright/test';

// 글 목록 행의 편집 링크·⋯ 메뉴를 다루는 공통 도구 (M4-U4 규약 7·8).
// 이름 맞춤은 exact로 한다: Playwright의 getByRole name은 기본이 부분 일치라 "<제목> 편집"·"<제목> 작업 더 보기"가
// 제목 링크(이름이 제목 그대로) 검색에 같이 걸린다.

export const rowMenuLabel = (title: string) => `${title} 작업 더 보기`;
export const editLinkLabel = (title: string) => `${title} 편집`;

/** 제목 링크가 있는 표의 행 */
export const postRow = (page: Page, title: string): Locator =>
  page.getByRole('row').filter({ has: page.getByRole('link', { name: title, exact: true }) });

/** 표 안의 모든 편집 아이콘 링크("<제목> 편집"). 제목 링크는 포함하지 않는다. */
export const editLinks = (page: Page): Locator =>
  page.getByRole('row').getByRole('link', { name: / 편집$/ });

export const rowEditLink = (page: Page, title: string): Locator =>
  postRow(page, title).getByRole('link', { name: editLinkLabel(title), exact: true });

export const rowMenuButton = (page: Page, title: string): Locator =>
  postRow(page, title).getByRole('button', { name: rowMenuLabel(title), exact: true });

/** 열린 행 메뉴. 메뉴는 body로 portal되므로 행 안이 아니라 페이지에서 찾는다. */
export const rowMenu = (page: Page, title: string): Locator =>
  page.getByRole('menu', { name: rowMenuLabel(title), exact: true });

export const menuItem = (menu: Locator, name: string): Locator =>
  menu.getByRole('menuitem', { name, exact: true });

/**
 * 행의 ⋯ 버튼을 눌러 메뉴를 열고 메뉴를 돌려준다.
 * 768 미만은 작업 칸이 고정되지 않아 버튼이 표 밖에 있을 수 있다. 사람처럼 먼저 표를 밀고 스크롤이 끝난 뒤 누른다
 * (click의 자동 스크롤에 맡기면 늦게 온 scroll 이벤트가 방금 연 메뉴를 닫는다).
 */
export async function openRowMenu(page: Page, title: string): Promise<Locator> {
  await rowMenuButton(page, title).scrollIntoViewIfNeeded();
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  await rowMenuButton(page, title).click();
  const menu = rowMenu(page, title);
  await expect(menu).toBeVisible();
  return menu;
}

/** 메뉴에서 항목 하나를 눌러 고른다(마우스). */
export async function chooseRowMenuItem(page: Page, title: string, itemName: string) {
  const menu = await openRowMenu(page, title);
  await menuItem(menu, itemName).click();
}
