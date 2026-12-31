import 'server-only';
import { loadProfile } from '@/features/profile/lib/profile-api';
import { loadHomeSections } from '@/features/site-settings/lib/load-home-sections';
import type { components } from '@/generated/api-types';
import { createServerApi } from '@/lib/api/server';

type ProfileDto = components['schemas']['ProfileDto'];
type TechStackDto = components['schemas']['TechStackDto'];
type ProjectSummaryDto = components['schemas']['ProjectSummaryDto'];

export type HomePortfolioData = {
  profile: ProfileDto | null;
  techStacks: TechStackDto[];
  projects: ProjectSummaryDto[];
};

export const HOME_FEATURED_PROJECT_COUNT = 4;
// 계약 타입이 쿼리 값을 문자열로 정한다("true"면 필터, 그 밖은 필터 없음)
const API_TRUE = 'true';

async function fetchTechStacks(): Promise<TechStackDto[]> {
  const result = await createServerApi(['tech-stacks']).GET('/api/tech-stacks', {
    params: { query: { home: API_TRUE } },
  });
  // 조회 실패를 빈 목록으로 바꾸지 않고 오류로 끝낸다(5xx는 클라이언트가 이미 던진다)
  if (result.data === undefined) throw new Error('Home 기술스택 조회 실패');
  return result.data;
}

async function fetchFeaturedProjects(): Promise<ProjectSummaryDto[]> {
  const result = await createServerApi(['projects']).GET('/api/projects', {
    params: { query: { featured: API_TRUE } },
  });
  if (result.data === undefined) throw new Error('Home 프로젝트 조회 실패');
  return result.data.slice(0, HOME_FEATURED_PROJECT_COUNT);
}

/**
 * Home 포트폴리오 데이터. 관리자가 켠 섹션만 병렬로 조회하고, 끈 섹션은 요청하지 않는다(UI §7.1).
 * 켠 섹션의 조회 실패는 예외로 올려 오류 화면이 되게 한다. 프로필 없음만 null이다.
 */
export async function loadHomePortfolio(): Promise<HomePortfolioData> {
  const sections = await loadHomeSections();
  const [profile, techStacks, projects] = await Promise.all([
    sections.profile ? loadProfile() : null,
    sections.techStacks ? fetchTechStacks() : [],
    sections.projects ? fetchFeaturedProjects() : [],
  ]);
  return { profile, techStacks, projects };
}
