import 'server-only';
import { fetchSiteSettings, SITE_SETTINGS_CACHE_TAG } from './fetch-site-settings';
import { toPublicTheme, type PublicTheme } from './public-theme';

export { SITE_SETTINGS_CACHE_TAG };

/**
 * 공개 화면 테마 (프론트엔드 §4). 조회가 어떤 식으로 실패해도 기기 설정(SYSTEM)을 돌려준다.
 * 테마 설정 때문에 사이트 전체가 오류 페이지가 되면 안 되기 때문이다(메뉴 조회와 같다).
 * 설정 조회는 Home 섹션 표시와 같은 요청 한 번을 나눠 쓴다. 요청 단위 cache는 공용 조회(fetch-site-settings)가 맡는다.
 */
export async function loadPublicTheme(): Promise<PublicTheme> {
  const settings = await fetchSiteSettings();
  return toPublicTheme(settings?.publicTheme);
}
