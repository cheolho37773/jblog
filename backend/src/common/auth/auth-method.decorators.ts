// 라우트 인증 방식 데코레이터 (백엔드 §5.6 경로별 인증·CSRF 표, M3-02 규약 1).
// 라우트마다 방식은 하나다. 아무것도 붙이지 않으면 관리자 JWT(기본 차단)다.

export const AUTH_METHODS = {
  PUBLIC: 'public',
  OAUTH_FLOW: 'oauth-flow',
  REFRESH_AUTH: 'refresh-auth',
  INTERNAL_ONLY: 'internal-only',
  ADMIN_JWT: 'admin-jwt',
} as const;

export type AuthMethod = (typeof AUTH_METHODS)[keyof typeof AUTH_METHODS];
// 데코레이터로 지정할 수 있는 방식. 관리자 JWT는 "지정 없음"으로만 고른다.
type DeclarableAuthMethod = Exclude<AuthMethod, typeof AUTH_METHODS.ADMIN_JWT>;

const AUTH_METHODS_METADATA = Symbol('jblog:auth-methods');

// SetMetadata는 같은 키를 덮어써 "데코레이터 둘"을 알아챌 수 없다. 그래서 붙일 때마다 목록에 쌓고,
// 부팅 검사(auth-metadata.validator)가 목록 길이로 위반을 찾는다.
function appendAuthMethod(target: object, method: DeclarableAuthMethod): void {
  const declared = readDeclaredAuthMethods(target);
  Reflect.defineMetadata(AUTH_METHODS_METADATA, [...declared, method], target);
}

function authMethodDecorator(method: DeclarableAuthMethod): ClassDecorator & MethodDecorator {
  return (target: object, _key?: string | symbol, descriptor?: PropertyDescriptor) => {
    // 메서드에 붙으면 핸들러 함수에, 클래스에 붙으면 클래스(생성자)에 기록한다.
    appendAuthMethod((descriptor?.value as object | undefined) ?? target, method);
  };
}

/** 컨트롤러 클래스나 핸들러 함수에 직접 붙은 방식 목록(붙인 순서대로, 중복 포함). */
export function readDeclaredAuthMethods(target: object): DeclarableAuthMethod[] {
  const declared: unknown = Reflect.getOwnMetadata(AUTH_METHODS_METADATA, target);
  return Array.isArray(declared) ? (declared as DeclarableAuthMethod[]) : [];
}

/** 인증 없음 방식 하나(모든 검사 생략이 아니다). 공개 조회·health·문서용. */
export const Public = (): ClassDecorator & MethodDecorator =>
  authMethodDecorator(AUTH_METHODS.PUBLIC);

/** GitHub OAuth 시작·콜백. 콜백은 state 쿠키로 요청을 대조한다. */
export const OAuthFlow = (): ClassDecorator & MethodDecorator =>
  authMethodDecorator(AUTH_METHODS.OAUTH_FLOW);

/** refresh·logout. refresh 쿠키로 인증하고 만료된 access JWT는 보지 않는다. */
export const RefreshAuth = (): ClassDecorator & MethodDecorator =>
  authMethodDecorator(AUTH_METHODS.REFRESH_AUTH);

/** 프론트 서버 전용 /internal/*. X-Internal-Key만 보고 JWT는 보지 않는다. */
export const InternalOnly = (): ClassDecorator & MethodDecorator =>
  authMethodDecorator(AUTH_METHODS.INTERNAL_ONLY);
