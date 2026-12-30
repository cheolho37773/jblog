'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { TechIconOption } from '@/lib/tech-icons/tech-icon';
import { searchTechIconsAction } from '@/lib/tech-icons/tech-icon-actions';

/** 입력이 멈춘 뒤 이만큼 기다렸다가 검색한다(한 글자마다 서버를 부르지 않기 위해서다). */
export const SEARCH_DEBOUNCE_MS = 300;

export type LogoSearchState = {
  /** idle: 검색어 없음 · searching: 기다리거나 요청 중 · done: 결과 있음(비어도 done) */
  status: 'idle' | 'searching' | 'done' | 'unauthorized' | 'failed';
  icons: TechIconOption[];
};

const IDLE: LogoSearchState = { status: 'idle', icons: [] };

async function runSearch(query: string): Promise<LogoSearchState> {
  try {
    const result = await searchTechIconsAction(query);
    if (result.ok) return { status: 'done', icons: result.icons };
    return { status: result.reason === 'unauthorized' ? 'unauthorized' : 'failed', icons: [] };
  } catch {
    return { status: 'failed', icons: [] };
  }
}

/**
 * 입력에 맞는 로고를 디바운스해 검색한다. 마지막 요청의 결과만 쓰고, 검색어를 비우거나 창이 닫히면
 * 아직 오지 않은 이전 결과는 버린다. 결과를 눌러 입력값만 바꾸는 일은 검색하지 않는다(호출하는 쪽이 정한다).
 * `initialQuery`가 있으면(편집 창) 처음에 한 번 검색한다.
 */
export function useTechIconSearch(initialQuery: string): {
  state: LogoSearchState;
  search: (query: string) => void;
  /** 결과를 골랐을 때: 대기 중인 검색과 요청 중인 응답을 버리고, 보이던 결과를 그대로 둔 채 끝낸다. */
  settle: () => void;
} {
  const [state, setState] = useState<LogoSearchState>(
    initialQuery.trim() === '' ? IDLE : { status: 'searching', icons: [] },
  );
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // 요청마다 새 번호를 붙여, 응답이 왔을 때 아직 마지막 요청인지 확인한다.
  const latestRequest = useRef(0);

  const cancelPending = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    latestRequest.current += 1;
  }, []);

  const schedule = useCallback(
    (query: string) => {
      cancelPending();
      const request = latestRequest.current;
      timer.current = setTimeout(async () => {
        const next = await runSearch(query);
        if (request === latestRequest.current) setState(next);
      }, SEARCH_DEBOUNCE_MS);
    },
    [cancelPending],
  );

  const search = useCallback(
    (query: string) => {
      const trimmed = query.trim();
      if (trimmed === '') {
        cancelPending();
        setState(IDLE);
        return;
      }
      // 이전 결과는 새 결과가 올 때까지 둔다(깜박임 방지). 상태만 "검색 중"으로 바꿔 안내가 성급히 뜨지 않게 한다.
      setState((current) => ({ ...current, status: 'searching' }));
      schedule(trimmed);
    },
    [cancelPending, schedule],
  );

  const settle = useCallback(() => {
    cancelPending();
    // 고른 결과가 새 검색 결과로 바뀌거나 "맞는 로고 없음"이 잘못 뜨지 않게, 검색 중에 머물지 않고 done으로 끝낸다.
    setState((current) =>
      current.status === 'searching' ? { ...current, status: 'done' } : current,
    );
  }, [cancelPending]);

  useEffect(() => {
    const first = initialQuery.trim();
    if (first !== '') schedule(first);
    return cancelPending;
    // 처음 한 번만 검색한다. 이후 입력은 search가 맡는다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return { state, search, settle };
}
