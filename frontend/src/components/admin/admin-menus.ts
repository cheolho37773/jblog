// 관리자 메뉴 구성. 그룹(상위 메뉴) 아래에 화면(하위 메뉴)을 둔다 (지시서 M4-09c "메뉴 구성").
// 하위 경로(글 편집 등)에서도 현재 위치로 표시한다. /admin은 글 목록으로 리다이렉트하므로 따로 두지 않는다(M3-11 규약 1).
// 이름이 같은 "기술스택"은 그룹으로 구분한다(프로젝트용·About용).
export const ADMIN_MENU_GROUPS = [
  {
    label: '블로그',
    items: [
      { label: '글', href: '/admin/posts' },
      { label: '카테고리', href: '/admin/categories' },
    ],
  },
  {
    label: '프로젝트',
    items: [
      { label: '프로젝트', href: '/admin/projects' },
      { label: '기술스택', href: '/admin/tech-stacks/project' },
    ],
  },
  {
    label: 'About',
    items: [
      { label: '프로필', href: '/admin/profile' },
      { label: '경력', href: '/admin/experiences' },
      { label: '기술스택', href: '/admin/tech-stacks/about' },
    ],
  },
  { label: '공통', items: [{ label: '미디어', href: '/admin/media' }] },
  {
    label: '설정',
    items: [
      { label: '메뉴 설정', href: '/admin/settings/menus' },
      { label: '보안 설정', href: '/admin/settings/security' },
    ],
  },
] as const;

export type AdminMenu = { label: string; href: string };

export const ADMIN_HOME_PATH = ADMIN_MENU_GROUPS[0].items[0].href;

export function isCurrentMenu(pathname: string, menu: AdminMenu): boolean {
  // 경로 단위로 비교한다. 문자열 접두어로 비교하면 /admin/settings/securityx도 잡힌다.
  return pathname === menu.href || pathname.startsWith(`${menu.href}/`);
}

/** 지금 화면이 속한 그룹 이름. 어느 메뉴에도 속하지 않으면 undefined. */
export function findCurrentGroup(pathname: string): string | undefined {
  return ADMIN_MENU_GROUPS.find((group) =>
    group.items.some((menu) => isCurrentMenu(pathname, menu)),
  )?.label;
}
