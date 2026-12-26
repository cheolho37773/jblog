import type { TechIconOption } from '@/lib/tech-icons/tech-icon';

/**
 * 로고 검색·조회 서버 액션의 결과. 타입만 담아 브라우저 쪽이 import해도 simple-icons가 따라오지 않는다.
 * (타입 import는 컴파일 때 지워진다.)
 */
export type TechIconResult =
  { ok: true; icons: TechIconOption[] } | { ok: false; reason: 'unauthorized' | 'invalid' };
