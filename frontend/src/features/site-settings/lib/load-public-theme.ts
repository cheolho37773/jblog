import 'server-only';
import { cache } from 'react';
import { createServerApi } from '@/lib/api/server';
import { DEFAULT_PUBLIC_THEME, toPublicTheme, type PublicTheme } from './public-theme';

export const SITE_SETTINGS_CACHE_TAG = 'site-settings';

/**
 * 공개 화면 테마 (프론트엔드 §4). 조회가 어떤 식으로 실패해도 기기 설정(SYSTEM)을 돌려준다.
 * 테마 설정 때문에 사이트 전체가 오류 페이지가 되면 안 되기 때문이다(메뉴 조회와 같다).
 * 한 요청 안에서는 cache로 한 번만 부른다. 실패 원인·응답 본문은 기록하지 않는다.
 */
async function fetchPublicTheme(): Promise<PublicTheme> {
  try {
    const result = await createServerApi([SITE_SETTINGS_CACHE_TAG]).GET('/api/site-settings');
    return toPublicTheme(result.data?.publicTheme);
  } catch {
    return DEFAULT_PUBLIC_THEME;
  }
}

export const loadPublicTheme = cache(fetchPublicTheme);
