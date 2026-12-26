import type { components } from '@/generated/api-types';

// 사이트 메뉴 (UI §2). Navbar·모바일 메뉴·Footer Quick Link가 함께 쓴다.
// match: 현재 경로와 어떻게 비교해 활성 표시를 할지. Contact는 같은 페이지의 앵커라 표시하지 않는다.
export type MenuMatch = 'exact' | 'prefix' | 'none';

// prefetch: 페이지가 아직 없는 메뉴(About·Contact)는 미리 불러오기가 404 요청을 내므로 false. 페이지가 생기면(M4-07) true로 바꾼다.
export type SiteMenuKey = components['schemas']['SiteMenuDto']['key'];

export type Menu = {
  key: SiteMenuKey;
  label: string;
  href: string;
  match: MenuMatch;
  prefetch: boolean;
};

export const MENUS: readonly Menu[] = [
  { key: 'HOME', label: 'Home', href: '/', prefetch: true, match: 'exact' },
  { key: 'BLOG', label: 'Blog', href: '/blog', prefetch: true, match: 'prefix' },
  { key: 'PROJECTS', label: 'Projects', href: '/projects', prefetch: true, match: 'prefix' },
  { key: 'ABOUT', label: 'About', href: '/about', prefetch: false, match: 'prefix' },
  { key: 'CONTACT', label: 'Contact', href: '/about#contact', prefetch: false, match: 'none' },
];

export const RSS_HREF = '/feed.xml';

/** 관리자 설정 응답에서 공개 메뉴 계산에 필요한 부분. key는 모르는 값이 와도 무시하므로 string이다. */
export type SiteMenuState = { key: string; isActive: boolean };

/**
 * 공개 메뉴 목록 (프론트엔드 §4). null(조회 실패)이면 모든 메뉴, 배열이면 isActive가 false인 키만 뺀다.
 * 응답에 없는 키는 켜진 것으로 본다. 순서는 항상 MENUS 그대로다.
 */
export function visibleMenus(siteMenus: readonly SiteMenuState[] | null): readonly Menu[] {
  if (siteMenus === null) return MENUS;
  const hiddenKeys = new Set(siteMenus.filter((menu) => !menu.isActive).map((menu) => menu.key));
  return MENUS.filter((menu) => !hiddenKeys.has(menu.key));
}
