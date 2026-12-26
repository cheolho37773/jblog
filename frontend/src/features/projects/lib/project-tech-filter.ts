import type { components } from '@/generated/api-types';

type TechStackDto = components['schemas']['TechStackDto'];
type ProjectSummaryDto = components['schemas']['ProjectSummaryDto'];

type VisibleTechStacksInput = {
  techStacks: TechStackDto[];
  projects: ProjectSummaryDto[];
  /** 주소로 선택된 기술 slug */
  activeSlug?: string;
};

/**
 * 필터 칩에 보일 기술. 전체 프로젝트 카드에 나온 기술만 /api/tech-stacks 순서로 고른다.
 * 선택한 기술이 카드에 안 나와도(주소로 직접 들어온 경우) 선택 표시를 할 칩이 있어야 해서 더한다.
 */
export function visibleTechStacks({
  techStacks,
  projects,
  activeSlug,
}: VisibleTechStacksInput): TechStackDto[] {
  const shownSlugs = new Set(projects.flatMap((project) => project.techStacks.map((t) => t.slug)));
  return techStacks.filter((tech) => shownSlugs.has(tech.slug) || tech.slug === activeSlug);
}
