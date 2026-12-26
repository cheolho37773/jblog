'use server';

import { isSignedIn } from '@/lib/auth/is-signed-in';
import { pickTechIcons, searchTechIcons } from '@/lib/tech-icons/tech-icon';
import type { TechIconResult } from './tech-icon-result';

// 로고 검색·조회 서버 액션 (지시서 M4-08a 규약 14). simple-icons 전체(약 3,400개)가 브라우저 번들에 들어가지 않도록
// 검색과 키 조회는 서버에서만 한다. 서버 액션은 화면을 거치지 않고도 불릴 수 있으므로 요청마다 로그인을 직접 확인하고,
// 인자는 브라우저가 보낸 값이라 타입·길이·개수를 믿지 않는다. 로그인 확인이 인자 검사보다 먼저다.

const MAX_QUERY_LENGTH = 100;
const MAX_LOOKUP_KEYS = 200;
// 선택 창에 보이는 결과 수(규약 11).
const MAX_SEARCH_RESULTS = 12;

const UNAUTHORIZED: TechIconResult = { ok: false, reason: 'unauthorized' };
const INVALID: TechIconResult = { ok: false, reason: 'invalid' };

const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string');

export async function searchTechIconsAction(query: string): Promise<TechIconResult> {
  if (!(await isSignedIn())) return UNAUTHORIZED;
  if (typeof query !== 'string' || query.length > MAX_QUERY_LENGTH) return INVALID;
  const trimmed = query.trim();
  if (trimmed === '') return { ok: true, icons: [] };
  return { ok: true, icons: searchTechIcons(trimmed, MAX_SEARCH_RESULTS) };
}

export async function lookupTechIconsAction(keys: string[]): Promise<TechIconResult> {
  if (!(await isSignedIn())) return UNAUTHORIZED;
  if (!isStringArray(keys) || keys.length > MAX_LOOKUP_KEYS) return INVALID;
  return { ok: true, icons: pickTechIcons(keys) };
}
