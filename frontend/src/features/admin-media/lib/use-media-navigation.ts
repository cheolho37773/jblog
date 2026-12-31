'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef } from 'react';
import { mediaHref, type MediaQuery } from './media-query';

/**
 * 미디어 조건을 바꿔 주소를 옮기는 함수와, 가장 나중에 보낸 조건을 읽는 함수를 준다.
 * 입력을 멈춘 뒤 나가는 검색이나 올리기가 끝난 뒤의 이동은 예전 렌더의 조건을 쥐고 있으면 바꾼 탭을 되돌린다.
 * 그래서 나갈 때 이 함수로 최신 조건을 읽는다. 탭을 누른 직후 주소가 아직 따라오지 않았어도 누른 조건이 보인다.
 * 주소가 바뀌면(뒤로 가기 포함) 주소의 조건을 따른다.
 */
export function useMediaNavigation(query: MediaQuery) {
  const router = useRouter();
  const latest = useRef(query);
  const href = mediaHref(query);
  useEffect(() => {
    latest.current = query;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 렌더마다 만들어지는 query 객체가 아니라 주소가 바뀔 때만 맞춘다
  }, [href]);

  const current = useCallback(() => latest.current, []);
  const moveTo = useCallback(
    (next: Partial<MediaQuery>) => {
      latest.current = { ...latest.current, page: 1, ...next };
      router.push(mediaHref(latest.current));
    },
    [router],
  );
  // 마지막 쪽 보정처럼 기록을 남기지 않는 이동. 이미 조건을 계산한 주소를 그대로 쓴다.
  const replaceTo = useCallback((target: string) => router.replace(target), [router]);
  return { current, moveTo, replaceTo };
}
