import { FilterChips, type FilterChip } from '@/components/layout/FilterChips';
import type { components } from '@/generated/api-types';

type CategoryWithCountDto = components['schemas']['CategoryWithCountDto'];

type CategoryChipsProps = {
  categories: CategoryWithCountDto[];
  /** 선택된 카테고리 slug. 생략하면 All이 선택되고, null이면 아무것도 선택하지 않는다(검색 결과 없음 안내) */
  activeSlug?: string | null;
};

/** 블로그 목록의 카테고리 필터 칩 (UI §7.2). 칩 줄 모양은 공용 FilterChips가 맡는다. */
export function CategoryChips({ categories, activeSlug }: CategoryChipsProps) {
  const chips: FilterChip[] = [
    { key: 'all', label: 'All', href: '/blog', isActive: activeSlug === undefined },
    ...categories.map((category) => ({
      key: category.slug,
      label: category.name,
      href: `/blog?category=${encodeURIComponent(category.slug)}`,
      isActive: category.slug === activeSlug,
    })),
  ];

  return <FilterChips label="카테고리" chips={chips} />;
}
