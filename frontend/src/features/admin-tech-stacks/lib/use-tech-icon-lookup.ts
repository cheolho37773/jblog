'use client';

import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { TechIconOption } from '@/lib/tech-icons/tech-icon';
import { lookupTechIconsAction } from '../actions/tech-icon-actions';
import { MAX_LOOKUP_KEYS } from '../actions/tech-icon-result';

const ICON_QUERY_KEY = ['admin', 'tech-icons'] as const;

const NOT_LOADED: TechLogoLookup = () => undefined;

function makeLookup({ icons, resolvedKeys }: LookupData): TechLogoLookup {
  const byKey = new Map(icons.map((icon) => [icon.key, icon]));
  const resolved = new Set(resolvedKeys);
  return (iconKey) => (resolved.has(iconKey) ? (byKey.get(iconKey) ?? null) : undefined);
}

/**
 * 키로 찾은 로고. 로고가 있으면 그 로고, 조회는 됐는데 없으면 null,
 * 아직 조회 중이거나 그 키의 조회가 실패했으면 undefined(로고 칸을 빈칸으로 둔다).
 */
export type TechLogoLookup = (iconKey: string) => TechIconOption | null | undefined;

type LookupData = { icons: TechIconOption[]; resolvedKeys: string[] };

/** 키 목록을 한 번에 보낼 수 있는 개수 이하로 나눈다. */
function chunk(keys: string[]): string[][] {
  const chunks: string[][] = [];
  for (let start = 0; start < keys.length; start += MAX_LOOKUP_KEYS) {
    chunks.push(keys.slice(start, start + MAX_LOOKUP_KEYS));
  }
  return chunks;
}

async function lookupChunk(keys: string[]): Promise<TechIconOption[]> {
  const result = await lookupTechIconsAction(keys);
  if (!result.ok) throw new Error(`로고 조회 실패: ${result.reason}`);
  return result.icons;
}

/** 나눈 조회를 합친다. 일부가 실패하면 그 키만 resolvedKeys에서 빠진다. 전부 실패하면 던진다. */
async function lookupAll(keys: string[]): Promise<LookupData> {
  const chunks = chunk(keys);
  const settled = await Promise.allSettled(chunks.map(lookupChunk));
  const merged: LookupData = { icons: [], resolvedKeys: [] };
  settled.forEach((outcome, index) => {
    if (outcome.status !== 'fulfilled') return;
    merged.icons.push(...outcome.value);
    merged.resolvedKeys.push(...chunks[index]!);
  });
  if (merged.resolvedKeys.length === 0) throw new Error('로고 조회 실패');
  return merged;
}

/**
 * 표의 로고 칸에 쓸 로고를 서버 액션으로 조회한다(simple-icons를 브라우저로 보내지 않기 위해서다).
 * 키가 200개를 넘으면 나눠 조회한다. 조회 중이거나 실패한 키는 undefined이고, 호출한 쪽은 그 칸을 비워 둔다.
 * 표는 로고 없이도 쓸 수 있어야 한다. 로고는 바뀌지 않는 값이라 키 집합이 같으면 다시 조회하지 않는다.
 */
export function useTechIconLookup(iconKeys: string[]): TechLogoLookup {
  const sortedKeys = useMemo(() => [...new Set(iconKeys)].sort(), [iconKeys]);

  const lookup = useQuery({
    queryKey: [...ICON_QUERY_KEY, sortedKeys],
    queryFn: () => lookupAll(sortedKeys),
    enabled: sortedKeys.length > 0,
    retry: false,
    staleTime: Infinity,
  });

  const loaded = lookup.data;
  return useMemo(() => (loaded ? makeLookup(loaded) : NOT_LOADED), [loaded]);
}
