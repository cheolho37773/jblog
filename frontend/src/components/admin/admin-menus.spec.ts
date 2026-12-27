import { describe, expect, it } from 'vitest';

/**
 * M4-09c ① 선작성: 관리자 메뉴 구성 admin-menus.ts (지시서 "메뉴 구성"·동작 규약 1·3·6).
 * 새 파일이라 없는 동안에도 다른 테스트의 컴파일을 깨지 않도록 동적으로 불러온다(기존 관례).
 */

type Menu = { label: string; href: string };
type MenusModule = {
  ADMIN_MENU_GROUPS: { label: string; items: Menu[] }[];
  findCurrentGroup(pathname: string): string | undefined;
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

describe('ADMIN_MENU_GROUPS (규약 1)', () => {
  it('블로그·프로젝트·About·공통·설정 순서로 그룹 5개, 하위 링크 10개가 지시서 표대로다', async () => {
    const { ADMIN_MENU_GROUPS } = await loadMenus();

    expect(ADMIN_MENU_GROUPS).toEqual(EXPECTED_GROUPS);
    expect(ADMIN_MENU_GROUPS.flatMap((group) => group.items)).toHaveLength(10);
  });

  it('주소는 모두 서로 다르다(이름이 같은 "기술스택" 두 개는 주소로 구분한다)', async () => {
    const { ADMIN_MENU_GROUPS } = await loadMenus();

    const hrefs = ADMIN_MENU_GROUPS.flatMap((group) => group.items.map((item) => item.href));
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });
});

describe('isCurrentMenu (규약 6: 경로 단위 비교)', () => {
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
  ])('%s 에서 %s 는 현재 메뉴가 %s다', async (pathname, href, expected) => {
    const { isCurrentMenu } = await loadMenus();

    expect(isCurrentMenu(pathname, { label: '아무거나', href })).toBe(expected);
  });
});

describe('findCurrentGroup (규약 3·4)', () => {
  it.each([
    ['/admin/posts', '블로그'],
    ['/admin/posts/new', '블로그'],
    ['/admin/posts/12', '블로그'],
    ['/admin/categories', '블로그'],
    ['/admin/projects', '프로젝트'],
    ['/admin/projects/3', '프로젝트'],
    ['/admin/tech-stacks/project', '프로젝트'],
    ['/admin/profile', 'About'],
    ['/admin/experiences', 'About'],
    ['/admin/tech-stacks/about', 'About'],
    ['/admin/media', '공통'],
    ['/admin/settings/menus', '설정'],
    ['/admin/settings/security', '설정'],
  ])('%s 는 "%s" 그룹이다', async (pathname, group) => {
    const { findCurrentGroup } = await loadMenus();

    expect(findCurrentGroup(pathname)).toBe(group);
  });

  it.each(['/admin', '/admin/login', '/admin/unknown', '/admin/tech-stacks', '/admin/postsx'])(
    '어느 메뉴에도 속하지 않는 %s 는 undefined다(이전 주소 /admin/tech-stacks는 리다이렉트되므로 그룹이 없다)',
    async (pathname) => {
      const { findCurrentGroup } = await loadMenus();

      expect(findCurrentGroup(pathname)).toBeUndefined();
    },
  );
});
