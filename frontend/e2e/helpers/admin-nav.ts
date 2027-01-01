import { expect, type Locator, type Page } from '@playwright/test';

// 관리자 메뉴 도구. M4-U3: 그룹별 접기는 없어졌다(그룹은 항상 펼쳐 있다). 메뉴 링크를 눌러 화면을 옮기는 테스트는 그냥 누르면 된다.
// 하위 목록(list)은 그룹 이름을 접근성 이름으로 가진다(이름이 같은 "기술스택" 두 개를 그룹으로 구분한다).
// 사이드바 여닫기(768 이상)는 위쪽 줄의 버튼이 하고, 고른 상태는 localStorage에 저장된다.

export type AdminMenuGroup = '블로그' | '프로젝트' | 'About' | '공통' | '설정';

export const ADMIN_MENU_GROUP_NAMES: readonly AdminMenuGroup[] = [
  '블로그',
  '프로젝트',
  'About',
  '공통',
  '설정',
];

/** 메뉴 순서대로 편 링크 이름 11개(위에서 아래, 왼쪽에서 오른쪽). 대시보드는 그룹 없이 맨 위에 있다(M5-04). */
export const ADMIN_MENU_LINK_LABELS = [
  '대시보드',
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
  '/admin',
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

/** 그룹의 하위 목록(그룹 이름이 접근성 이름). */
export const groupList = (page: Page, group: AdminMenuGroup) =>
  adminNav(page).getByRole('list', { name: group, exact: true, includeHidden: true });

export const menuLink = (page: Page, group: AdminMenuGroup, name: string): Locator =>
  groupList(page, group).getByRole('link', { name, exact: true, includeHidden: true });

/** 메뉴 링크를 눌러 이동한다(그룹은 항상 펼쳐 있다). 사이드바가 닫혀 있으면 이름이 "그룹 메뉴"라 menuLink로 찾지 못한다. */
export async function clickMenu(page: Page, group: AdminMenuGroup, name: string): Promise<void> {
  await expect(adminNav(page)).toBeVisible();
  await menuLink(page, group, name).click();
}

// ---- M4-U3: 사이드바 여닫기 ----

export const SIDEBAR_STORAGE_KEY = 'jblog-admin-sidebar';
export const SIDEBAR_OPEN_WIDTH = 240;
export const SIDEBAR_CLOSED_WIDTH = 68;
export type SidebarState = 'collapsed' | 'expanded';

/**
 * 페이지를 열기 전에 호출한다. 저장값이 아직 없을 때만 넣으므로, 화면을 옮기거나 새로고침한 뒤에는
 * 사용자가 고른 값(저장값)이 그대로 남는다.
 */
export async function presetSidebar(page: Page, state: SidebarState): Promise<void> {
  await page.addInitScript(
    ({ key, value }) => {
      if (window.localStorage.getItem(key) === null) window.localStorage.setItem(key, value);
    },
    { key: SIDEBAR_STORAGE_KEY, value: state },
  );
}

export const savedSidebar = (page: Page) =>
  page.evaluate((key) => window.localStorage.getItem(key), SIDEBAR_STORAGE_KEY);

/** 사이드바 바깥 상자(테스트 ID admin-sidebar). */
export const adminSidebar = (page: Page) => page.getByTestId('admin-sidebar');

/** 위쪽 줄의 여닫기 버튼. open=true면 지금 열려 있어 "접기" 이름이다. */
export const sidebarToggle = (page: Page, open = true) =>
  page.getByRole('button', { name: open ? '관리자 메뉴 접기' : '관리자 메뉴 펼치기', exact: true });

/** 위쪽 줄의 현재 위치 글자(테스트 ID admin-location). */
export const adminLocation = (page: Page) => page.getByTestId('admin-location');

/** 닫은 사이드바의 메뉴 링크: 이름이 "그룹 메뉴"(예: "About 기술스택")다. */
export const collapsedMenuLink = (page: Page, group: AdminMenuGroup, name: string): Locator =>
  adminNav(page).getByRole('link', { name: `${group} ${name}`, exact: true });

/** 관리자 틀을 그려 낸 순간(메뉴가 보임)까지 기다린다. */
export async function waitForShell(page: Page): Promise<void> {
  await expect(adminNav(page)).toBeVisible();
}
