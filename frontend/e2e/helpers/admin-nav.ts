import { expect, type Locator, type Page } from '@playwright/test';

// M4-09c: 관리자 메뉴가 그룹(블로그·프로젝트·About·공통·설정)으로 묶여 768px 이상에서는 접고 펼친다.
// 메뉴 링크를 눌러 화면을 옮기는 테스트는 먼저 그 그룹이 펼쳐져 있어야 한다. 이 도구가 그 일을 맡는다.
// 하위 목록(list)은 그룹 이름을 접근성 이름으로 가진다(이름이 같은 "기술스택" 두 개를 그룹으로 구분한다).

export type AdminMenuGroup = '블로그' | '프로젝트' | 'About' | '공통' | '설정';

export const ADMIN_MENU_GROUP_NAMES: readonly AdminMenuGroup[] = [
  '블로그',
  '프로젝트',
  'About',
  '공통',
  '설정',
];

/** 그룹 순서대로 편 링크 이름 10개(위에서 아래, 왼쪽에서 오른쪽). */
export const ADMIN_MENU_LINK_LABELS = [
  '글',
  '카테고리',
  '프로젝트',
  '기술스택',
  '프로필',
  '경력',
  '기술스택',
  '미디어',
  '메뉴 설정',
  '보안 설정',
] as const;

export const ADMIN_MENU_LINK_HREFS = [
  '/admin/posts',
  '/admin/categories',
  '/admin/projects',
  '/admin/tech-stacks/project',
  '/admin/profile',
  '/admin/experiences',
  '/admin/tech-stacks/about',
  '/admin/media',
  '/admin/settings/menus',
  '/admin/settings/security',
] as const;

export const TABLET_MIN_WIDTH = 768;

export const adminNav = (page: Page) => page.getByRole('navigation', { name: '관리자 메뉴' });

/** 상위 메뉴(768 이상에서 보이는 버튼). 이름은 그룹 이름이다. */
export const groupButton = (page: Page, group: AdminMenuGroup) =>
  adminNav(page).getByRole('button', { name: group, exact: true, includeHidden: true });

/** 그룹의 하위 목록. 접혀 숨겨진 목록도 찾는다(접힘 검사에 쓴다). */
export const groupList = (page: Page, group: AdminMenuGroup) =>
  adminNav(page).getByRole('list', { name: group, exact: true, includeHidden: true });

export const menuLink = (page: Page, group: AdminMenuGroup, name: string): Locator =>
  groupList(page, group).getByRole('link', { name, exact: true, includeHidden: true });

/** 하위 링크가 지금 보이게 한다: 접혀 있으면 상위 메뉴를 눌러 펼친다(이미 보이면 아무것도 하지 않는다). */
export async function revealGroup(page: Page, group: AdminMenuGroup): Promise<void> {
  await expect(adminNav(page)).toBeVisible();
  const button = groupButton(page, group);
  if ((await button.isVisible()) && (await button.getAttribute('aria-expanded')) === 'false') {
    await button.click();
    await expect(button).toHaveAttribute('aria-expanded', 'true');
  }
}

/** 메뉴 링크를 눌러 이동한다(접힌 그룹이면 먼저 펼친다). */
export async function clickMenu(page: Page, group: AdminMenuGroup, name: string): Promise<void> {
  await revealGroup(page, group);
  await menuLink(page, group, name).click();
}
