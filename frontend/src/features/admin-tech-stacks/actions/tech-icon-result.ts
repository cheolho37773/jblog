import type { TechIconOption } from '@/lib/tech-icons/tech-icon';

/**
 * 로고 검색·조회 서버 액션의 결과. 타입만 담아 브라우저 쪽이 import해도 simple-icons가 따라오지 않는다.
 * (타입 import는 컴파일 때 지워진다.)
 */
export type TechIconResult =
  { ok: true; icons: TechIconOption[] } | { ok: false; reason: 'unauthorized' | 'invalid' };

/** 키 조회 한 번에 보낼 수 있는 키 개수 상한. 서버 액션의 검사와 화면의 나누기가 같은 값을 쓴다. */
export const MAX_LOOKUP_KEYS = 200;
