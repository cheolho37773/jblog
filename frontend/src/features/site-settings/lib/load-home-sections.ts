import 'server-only';
import { fetchSiteSettings } from './fetch-site-settings';

export type HomeSections = { profile: boolean; techStacks: boolean; projects: boolean };

/**
 * Home 포트폴리오 섹션 표시 설정 (UI §7.1). 값이 정확히 true일 때만 켜짐이다.
 * 조회 실패·빠진 필드는 꺼짐: 설정을 못 읽어도 Home은 글 목록만 보여 주며 정상으로 열린다.
 */
export async function loadHomeSections(): Promise<HomeSections> {
  const settings = await fetchSiteSettings();
  return {
    profile: settings?.showHomeProfile === true,
    techStacks: settings?.showHomeTechStacks === true,
    projects: settings?.showHomeProjects === true,
  };
}
