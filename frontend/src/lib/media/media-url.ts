// 미디어 주소(이미지·파일) 검사. 규칙은 서버 portfolio-field-decorators.ts의 isAllowedUrl("media")와 같다:
// http(s) 절대 주소 또는 /uploads/ 경로, 500자 이하. 프로필(아바타·이력서)과 경력(로고)이 함께 쓴다.

export const URL_MAX_LENGTH = 500;
export const MEDIA_URL_ERROR = 'http(s) 주소나 업로드한 파일 주소를 입력해 주세요.';

// 서버 portfolio-field-decorators.ts의 UPLOAD_PATH_PATTERN·ABSOLUTE_URL_SHAPE와 같다.
const UPLOAD_PATH_PATTERN = /^\/uploads\/\S+$/;
// 스킴 바로 뒤에 호스트 글자가 와야 한다. URL 파서는 `http:///x`를 `http://x/`로 고쳐 받아들이므로 미리 거른다.
const ABSOLUTE_URL_SHAPE = /^https?:\/\/[^\s/?#]\S*$/;
const ALLOWED_PROTOCOLS = new Set(['http:', 'https:']);

/** 서로게이트 쌍(이모지)을 1자로 센다(서버 class-validator Length와 같다). */
const lengthOf = (value: string): number => [...value].length;

export function isHttpUrl(value: string): boolean {
  if (!ABSOLUTE_URL_SHAPE.test(value)) return false;
  try {
    const url = new URL(value);
    return ALLOWED_PROTOCOLS.has(url.protocol) && url.hostname !== '';
  } catch {
    return false;
  }
}

/** 앞뒤 공백을 뺀 값이 http(s) 절대 주소이거나 /uploads/ 경로인지(모양만 본다. 500자 제한은 저장 검사가 본다). */
export function isMediaUrl(value: string): boolean {
  const trimmed = value.trim();
  return UPLOAD_PATH_PATTERN.test(trimmed) || isHttpUrl(trimmed);
}

/** 화면이 미리보기·열기 링크에 그려도 되는 주소(공백을 뺀 값). 아니면 null. */
export function displayableMediaUrl(value: string): string | null {
  const trimmed = value.trim();
  return isMediaUrl(trimmed) && lengthOf(trimmed) <= URL_MAX_LENGTH ? trimmed : null;
}
