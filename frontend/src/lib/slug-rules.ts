// 글·프로젝트 주소(slug) 형식 (지시서 M3-12b2 규약 5·M4-10b 규약 16, 계약 `^[a-z0-9-]+$`).
// 서버와 같은 규칙으로 화면이 먼저 검사해, 형식이 아니면 요청을 보내지 않는다.

/** 영문 소문자·숫자·`-`만, 한 글자 이상. */
export const SLUG_PATTERN = /^[a-z0-9-]+$/;

export function isValidSlug(value: string): boolean {
  return SLUG_PATTERN.test(value);
}
