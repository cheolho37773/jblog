import {
  Building2,
  Cpu,
  FileText,
  Folder,
  Image,
  Layers,
  LayoutDashboard,
  LayoutGrid,
  ShieldCheck,
  SlidersHorizontal,
  User,
} from 'lucide-react';
import { describe, expect, it } from 'vitest';

/**
 * 관리자 메뉴 구성 admin-menus.ts.
 * M4-09c: 구성(그룹 5개·링크 10개)·isCurrentMenu(경로 단위 비교).
 * M4-U3 (지시서 규약 3·7): 메뉴마다 아이콘(lucide), 지금 위치 이름 findCurrentMenu. 그룹별 접기가 없어져 findCurrentGroup은 지웠다.
 * 새 export가 아직 없는 동안에도 다른 테스트의 컴파일을 깨지 않도록 동적으로 불러온다(기존 관례).
 */

type Menu = { label: string; href: string };
type MenusModule = {
  ADMIN_DASHBOARD_MENU: Menu & { icon?: unknown };
  ADMIN_MENU_GROUPS: { label: string; items: (Menu & { icon?: unknown })[] }[];
  ADMIN_HOME_PATH: string;
  findCurrentMenu(pathname: string): { group?: string; menu: string } | undefined;
  findCurrentGroup?: unknown;
  isCurrentMenu(pathname: string, menu: Menu): boolean;
};

async function loadMenus(): Promise<MenusModule> {
  const path = './admin-menus';
  return (await import(/* @vite-ignore */ path)) as MenusModule;
}

const EXPECTED_GROUPS = [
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
];

// 지시서 규약 3의 아이콘 표.
const EXPECTED_ICONS: [string, unknown][] = [
  ['/admin/posts', FileText],
  ['/admin/categories', Folder],
  ['/admin/projects', LayoutGrid],
  ['/admin/tech-stacks/project', Layers],
  ['/admin/profile', User],
  ['/admin/experiences', Building2],
  ['/admin/tech-stacks/about', Cpu],
  ['/admin/media', Image],
  ['/admin/settings/menus', SlidersHorizontal],
  ['/admin/settings/security', ShieldCheck],
];

describe('ADMIN_MENU_GROUPS (구성은 그대로)', () => {
  it('블로그·프로젝트·About·공통·설정 순서로 그룹 5개, 하위 링크 10개의 이름·주소가 그대로다', async () => {
    const { ADMIN_MENU_GROUPS } = await loadMenus();

    const withoutIcons = ADMIN_MENU_GROUPS.map((group) => ({
      label: group.label,
      items: group.items.map(({ label, href }) => ({ label, href })),
    }));
    expect(withoutIcons).toEqual(EXPECTED_GROUPS);
    expect(ADMIN_MENU_GROUPS.flatMap((group) => group.items)).toHaveLength(10);
  });

  it('주소는 모두 서로 다르다(이름이 같은 "기술스택" 두 개는 주소로 구분한다)', async () => {
    const { ADMIN_MENU_GROUPS } = await loadMenus();

    const hrefs = ADMIN_MENU_GROUPS.flatMap((group) => group.items.map((item) => item.href));
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });

  it('대시보드는 그룹 밖의 메뉴이고 ADMIN_HOME_PATH는 대시보드 /admin이다 (M5-04)', async () => {
    const { ADMIN_DASHBOARD_MENU, ADMIN_HOME_PATH } = await loadMenus();

    expect(ADMIN_DASHBOARD_MENU).toEqual({
      label: '대시보드',
      href: '/admin',
      icon: LayoutDashboard,
    });
    expect(ADMIN_HOME_PATH).toBe('/admin');
  });
});

describe('메뉴 아이콘 (규약 3)', () => {
  it.each(EXPECTED_ICONS)('%s 의 아이콘은 지시서 표의 lucide 아이콘이다', async (href, icon) => {
    const { ADMIN_MENU_GROUPS } = await loadMenus();

    const menu = ADMIN_MENU_GROUPS.flatMap((group) => group.items).find(
      (item) => item.href === href,
    );
    expect(menu?.icon).toBe(icon);
  });

  it('메뉴 10개의 아이콘이 모두 서로 다르다(같은 모양으로 헷갈리지 않는다)', async () => {
    const { ADMIN_MENU_GROUPS } = await loadMenus();

    const icons = ADMIN_MENU_GROUPS.flatMap((group) => group.items.map((item) => item.icon));
    expect(icons.every(Boolean)).toBe(true);
    expect(new Set(icons).size).toBe(10);
  });
});

describe('isCurrentMenu (경로 단위 비교)', () => {
  it.each([
    ['/admin/posts', '/admin/posts', true],
    ['/admin/posts/12', '/admin/posts', true],
    ['/admin/postsx', '/admin/posts', false],
    ['/admin/settings/securityx', '/admin/settings/security', false],
    ['/admin/tech-stacks/about', '/admin/tech-stacks/about', true],
    ['/admin/tech-stacks/about/anything', '/admin/tech-stacks/about', true],
    ['/admin/tech-stacks/about', '/admin/tech-stacks/project', false],
    ['/admin/tech-stacks/project', '/admin/tech-stacks/about', false],
    ['/admin/tech-stacks', '/admin/tech-stacks/about', false],
    // 모든 관리자 주소가 /admin/으로 시작하므로 대시보드는 정확히 같을 때만이다 (M5-04)
    ['/admin', '/admin', true],
    ['/admin/posts', '/admin', false],
    ['/admin/unknown', '/admin', false],
  ])('%s 에서 %s 는 현재 메뉴가 %s다', async (pathname, href, expected) => {
    const { isCurrentMenu } = await loadMenus();

    expect(isCurrentMenu(pathname, { label: '아무거나', href })).toBe(expected);
  });
});

describe('findCurrentMenu (규약 7: 위쪽 줄의 현재 위치)', () => {
  it.each([
    ['/admin/posts', '블로그', '글'],
    ['/admin/posts/new', '블로그', '글'],
    ['/admin/posts/12', '블로그', '글'],
    ['/admin/categories', '블로그', '카테고리'],
    ['/admin/projects', '프로젝트', '프로젝트'],
    ['/admin/projects/3', '프로젝트', '프로젝트'],
    ['/admin/tech-stacks/project', '프로젝트', '기술스택'],
    ['/admin/profile', 'About', '프로필'],
    ['/admin/experiences', 'About', '경력'],
    ['/admin/tech-stacks/about', 'About', '기술스택'],
    ['/admin/media', '공통', '미디어'],
    ['/admin/settings/menus', '설정', '메뉴 설정'],
    ['/admin/settings/security', '설정', '보안 설정'],
  ])('%s 는 { group: "%s", menu: "%s" }다', async (pathname, group, menu) => {
    const { findCurrentMenu } = await loadMenus();

    expect(findCurrentMenu(pathname)).toEqual({ group, menu });
  });

  it('이름이 같은 "기술스택" 두 개는 주소로 가려 그룹이 다르게 나온다', async () => {
    const { findCurrentMenu } = await loadMenus();

    expect(findCurrentMenu('/admin/tech-stacks/about')?.group).toBe('About');
    expect(findCurrentMenu('/admin/tech-stacks/project')?.group).toBe('프로젝트');
  });

  it('/admin 은 그룹 없이 { menu: "대시보드" }다 (M5-04)', async () => {
    const { findCurrentMenu } = await loadMenus();

    expect(findCurrentMenu('/admin')).toEqual({ menu: '대시보드' });
  });

  it.each(['/admin/login', '/admin/unknown', '/admin/tech-stacks', '/admin/postsx'])(
    '어느 메뉴에도 속하지 않는 %s 는 undefined다(이전 주소 /admin/tech-stacks는 리다이렉트되므로 위치가 없다)',
    async (pathname) => {
      const { findCurrentMenu } = await loadMenus();

      expect(findCurrentMenu(pathname)).toBeUndefined();
    },
  );

  it('쓰는 곳이 없어진 findCurrentGroup은 지워졌다', async () => {
    const menus = await loadMenus();

    expect(menus.findCurrentGroup).toBeUndefined();
  });
});
