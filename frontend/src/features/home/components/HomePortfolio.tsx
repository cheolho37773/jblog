// eslint-disable-next-line jblog/import-boundaries -- 지시서 인터페이스(HomePortfolio = Hero·기술 로고·대표 프로젝트 조립)가 정한 구조. 경계 규칙과의 충돌은 인계 노트 참고
import { ProfileHero } from '@/features/profile/components/ProfileHero';
// eslint-disable-next-line jblog/import-boundaries -- 지시서 인터페이스(HomePortfolio = Hero·기술 로고·대표 프로젝트 조립)가 정한 구조. 경계 규칙과의 충돌은 인계 노트 참고
import { TechLogoRow } from '@/features/profile/components/TechLogoRow';
// eslint-disable-next-line jblog/import-boundaries -- 지시서 인터페이스(HomePortfolio = Hero·기술 로고·대표 프로젝트 조립)가 정한 구조. 경계 규칙과의 충돌은 인계 노트 참고
import { FeaturedProjects } from '@/features/projects/components/FeaturedProjects';
import { cn } from '@/lib/cn';
import type { HomePortfolioData } from '../lib/load-home-portfolio';

// Hero 아래만 88px이고 나머지 블록 사이는 80px이다 (UI §7.1). 80은 gap이, 더해지는 8은 Hero 아래 여백이 맡는다.
const HERO_EXTRA_GAP_CLASS = 'mb-2';

/**
 * Home 포트폴리오 영역: ProfileHero → 기술 로고 → 대표 프로젝트 (UI §7.1).
 * 그릴 것이 없으면 아무것도 그리지 않는다. 뒤에 오는 글 영역과 80px 떨어지도록 아래 간격도 여기서 가진다.
 * h1은 Hero의 헤드라인뿐이다. Hero가 없을 때의 h1은 페이지가 둔다.
 */
export function HomePortfolio({ profile, techStacks, projects }: HomePortfolioData) {
  if (!profile && techStacks.length === 0 && projects.length === 0) return null;
  const hasProjects = projects.length > 0;
  return (
    <div className="mb-20 flex flex-col gap-20">
      {profile && (
        <div className={cn(techStacks.length > 0 && HERO_EXTRA_GAP_CLASS)}>
          <ProfileHero profile={profile} projectsHref={hasProjects ? '#projects' : '/projects'} />
        </div>
      )}
      <TechLogoRow items={techStacks} />
      <FeaturedProjects projects={projects} />
    </div>
  );
}
