'use client';

import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { TechIconOption } from '@/lib/tech-icons/tech-icon';
import { lookupTechIconsAction } from '../actions/tech-icon-actions';

const ICON_QUERY_KEY = ['admin', 'tech-icons'] as const;

/**
 * 표의 로고 칸에 쓸 로고를 서버 액션으로 한꺼번에 조회한다(simple-icons를 브라우저로 보내지 않기 위해서다).
 * 조회 중이거나 실패하면 null이고, 호출한 쪽은 로고 칸을 비워 둔다. 표는 로고 없이도 쓸 수 있어야 한다.
 * 로고는 바뀌지 않는 값이라 키 집합이 같으면 다시 조회하지 않는다(순서만 바뀌어도 같은 키로 본다).
 */
export function useTechIconLookup(iconKeys: string[]): ReadonlyMap<string, TechIconOption> | null {
  const sortedKeys = useMemo(() => [...new Set(iconKeys)].sort(), [iconKeys]);

  const lookup = useQuery({
    queryKey: [...ICON_QUERY_KEY, sortedKeys],
    queryFn: async () => {
      const result = await lookupTechIconsAction(sortedKeys);
      if (!result.ok) throw new Error(`로고 조회 실패: ${result.reason}`);
      return result.icons;
    },
    enabled: sortedKeys.length > 0,
    retry: false,
    staleTime: Infinity,
  });

  return useMemo(
    () => (lookup.data ? new Map(lookup.data.map((icon) => [icon.key, icon])) : null),
    [lookup.data],
  );
}
