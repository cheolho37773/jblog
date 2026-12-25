import 'server-only';
// eslint-disable-next-line jblog/import-boundaries -- 지시서 인터페이스(HomePortfolio = Hero·기술 로고·대표 프로젝트 조립)가 정한 구조. 경계 규칙과의 충돌은 인계 노트 참고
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
const PROFILE_NOT_FOUND_STATUS = 404;
const PROFILE_NOT_FOUND_CODE = 'PROFILE_NOT_FOUND';

/** 프로필이 아직 없는 것(404 + 코드)만 "없음"이다. 그 밖의 실패를 없음으로 숨기면 오류를 못 보게 된다. */
function isProfileNotFound(result: { error?: unknown; response: { status: number } }): boolean {
  if (result.response.status !== PROFILE_NOT_FOUND_STATUS) return false;
  const error = result.error as { code?: unknown } | undefined;
  return error?.code === PROFILE_NOT_FOUND_CODE;
}

async function fetchProfile(): Promise<ProfileDto | null> {
  const result = await createServerApi(['profile']).GET('/api/profile');
  if (result.data !== undefined) return result.data;
  if (isProfileNotFound(result)) return null;
  throw new Error('Home 프로필 조회 실패');
}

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
    sections.profile ? fetchProfile() : null,
    sections.techStacks ? fetchTechStacks() : [],
    sections.projects ? fetchFeaturedProjects() : [],
  ]);
  return { profile, techStacks, projects };
}
