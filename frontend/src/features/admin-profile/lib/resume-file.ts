// 이력서 상자에 보이는 파일 이름·출처 (지시서 M4-U8b 규약 6).

const UPLOADS_PREFIX = '/uploads/';
// 상대 경로(/uploads/…)도 URL로 풀어 쿼리·해시를 떼어 내기 위한 임시 기준 주소. 화면에는 나오지 않는다.
const PARSE_BASE = 'http://placeholder.invalid';

/** 주소 경로의 마지막 부분(인코딩을 풀고, 풀 수 없으면 그대로). 경로가 없으면 주소의 호스트. 열 수 있는 주소만 받는다. */
export function resumeFileName(url: string): string {
  const { pathname, hostname } = new URL(url, PARSE_BASE);
  const last = pathname.split('/').findLast((part) => part !== '');
  if (last === undefined) return hostname;
  try {
    return decodeURIComponent(last);
  } catch {
    // %가 올바르지 않은 이름은 풀지 않고 적힌 그대로 보인다.
    return last;
  }
}

/** 파일 이름 아래 보이는 출처 문구. 우리 서버에 올린 파일인지 외부 주소인지. */
export function resumeSourceLabel(url: string): '올린 파일' | '외부 주소' {
  return url.startsWith(UPLOADS_PREFIX) ? '올린 파일' : '외부 주소';
}
