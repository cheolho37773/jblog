import { FilterChips, type FilterChip } from '@/components/layout/FilterChips';
import type { components } from '@/generated/api-types';

type TechStackDto = components['schemas']['TechStackDto'];

type TechFilterChipsProps = {
  techStacks: TechStackDto[];
  /** 선택된 기술 slug. 생략하면 All이 선택된다 */
  activeSlug?: string;
};

/** 프로젝트 목록의 기술 필터 칩 (UI §7.2). 칩 줄 모양은 공용 FilterChips가 맡는다. */
export function TechFilterChips({ techStacks, activeSlug }: TechFilterChipsProps) {
  const chips: FilterChip[] = [
    { key: 'all', label: 'All', href: '/projects', isActive: activeSlug === undefined },
    ...techStacks.map((tech) => ({
      key: tech.slug,
      label: tech.name,
      href: `/projects?tech=${encodeURIComponent(tech.slug)}`,
      isActive: tech.slug === activeSlug,
    })),
  ];

  return <FilterChips label="기술 스택" chips={chips} />;
}
