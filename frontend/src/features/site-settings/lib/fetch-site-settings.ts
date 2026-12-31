import 'server-only';
import { cache } from 'react';
import { createServerApi } from '@/lib/api/server';
import type { components } from '@/generated/api-types';

export const SITE_SETTINGS_CACHE_TAG = 'site-settings';

type SiteSettingsDto = components['schemas']['SiteSettingsDto'];

/**
 * 공개 사이트 설정 조회 (테마와 Home 섹션 표시가 함께 쓴다).
 * 실패(5xx·연결 오류·4xx)는 undefined로 돌려준다. 설정 때문에 사이트 전체가 오류 페이지가 되면 안 되기 때문이다.
 * React cache로 한 요청 안에서는 한 번만 부른다. 실패 원인·응답 본문은 기록하지 않는다.
 */
export const fetchSiteSettings = cache(async (): Promise<SiteSettingsDto | undefined> => {
  try {
    const result = await createServerApi([SITE_SETTINGS_CACHE_TAG]).GET('/api/site-settings');
    return result.data;
  } catch {
    return undefined;
  }
});
