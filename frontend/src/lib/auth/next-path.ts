// 로그인 뒤 돌아갈 주소(next)를 정리한다 (지시서 M3-10 규약 4). 열린 리다이렉트를 막기 위해
// /admin 아래 같은 사이트 경로만 받고, 나머지는 모두 기본값으로 바꾼다. 받는 값은 입력 그대로 돌려준다.

export const ADMIN_HOME_PATH = '/admin';
export const ADMIN_LOGIN_PATH = '/admin/login';

// 경로 해석에만 쓰는 가짜 오리진. 해석 결과의 오리진이 이것과 다르면 다른 사이트로 나가는 값이다.
const RESOLVE_BASE = 'http://next-path.invalid';
const RESOLVE_ORIGIN = new URL(RESOLVE_BASE).origin;
// 브라우저는 주소의 제어 문자(탭 등)를 지우고 역슬래시를 슬래시로 바꾼다. 그 결과 //가 되는 우회를 막는다.
// 0x20(공백)까지와 0x7F(DEL)가 제어 문자·공백이다.
const LAST_CONTROL_OR_SPACE_CODE = 0x20;
const DELETE_CODE = 0x7f;

function hasUnsafeCharacter(path: string): boolean {
  if (path.includes('\\')) return true;
  return Array.from(path).some((character) => {
    const code = character.codePointAt(0) ?? 0;
    return code <= LAST_CONTROL_OR_SPACE_CODE || code === DELETE_CODE;
  });
}

function isUnderAdmin(pathname: string): boolean {
  return pathname === ADMIN_HOME_PATH || pathname.startsWith(`${ADMIN_HOME_PATH}/`);
}

function isLoginPage(pathname: string): boolean {
  return pathname === ADMIN_LOGIN_PATH || pathname.startsWith(`${ADMIN_LOGIN_PATH}/`);
}

// 같은 사이트의 관리자 경로이고 로그인 페이지 자체가 아닌지(해석 뒤 경로 기준).
function isAllowedTarget(path: string): boolean {
  if (hasUnsafeCharacter(path)) return false;
  if (!path.startsWith('/') || path.startsWith('//')) return false;
  const resolved = new URL(path, RESOLVE_BASE);
  if (resolved.origin !== RESOLVE_ORIGIN) return false;
  return isUnderAdmin(resolved.pathname) && !isLoginPage(resolved.pathname);
}

function decodeOrUndefined(value: string): string | undefined {
  try {
    return decodeURIComponent(value);
  } catch {
    return undefined;
  }
}

export function safeNextPath(raw: string | null | undefined): string {
  if (!raw || !isAllowedTarget(raw)) return ADMIN_HOME_PATH;

  // 인코딩한 슬래시·점(%2F, %2E)으로 감춘 값도 디코딩 결과가 관리자 경로 밖이면 거부한다.
  const pathname = new URL(raw, RESOLVE_BASE).pathname;
  const decoded = decodeOrUndefined(pathname);
  if (decoded === undefined || !isAllowedTarget(decoded)) return ADMIN_HOME_PATH;
  return raw;
}
