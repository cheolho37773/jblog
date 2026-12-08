import 'server-only';
import { cache } from 'react';
import { visibleMenus, type Menu } from '@/components/layout/menus';
import { createServerApi } from '@/lib/api/server';

export const SITE_MENU_CACHE_TAG = 'site-menus';

/**
 * 공개 메뉴 목록 (프론트엔드 §4). 조회가 어떤 식으로 실패해도 모든 메뉴를 돌려준다.
 * 메뉴 설정 때문에 사이트 전체가 오류 페이지가 되면 안 되기 때문이다(다른 공개 조회와 달리 예외를 올리지 않는다).
 * 한 요청 안에서는 cache로 한 번만 부른다. 실패 원인·응답 본문은 기록하지 않는다.
 */
async function fetchVisibleMenus(): Promise<readonly Menu[]> {
  try {
    const result = await createServerApi([SITE_MENU_CACHE_TAG]).GET('/api/site-menus');
    return visibleMenus(Array.isArray(result.data) ? result.data : null);
  } catch {
    return visibleMenus(null);
  }
}

export const loadVisibleMenus = cache(fetchVisibleMenus);
