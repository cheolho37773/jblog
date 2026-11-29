// 인증 방식 데코레이터(M3-02 규약 1, 지시서 "테스트 대상 인터페이스")를 테스트에서 불러온다.
//
// 테스트를 구현보다 먼저 쓰므로(①) 아직 없는 모듈을 정적으로 import 하면 typecheck 가 깨진다.
// 그래서 실행 시 require 로 불러오고, 기대하는 모양은 아래 인터페이스로 적는다.
// 구현이 들어온 뒤(③)에는 정적 import 로 바꿔도 된다.

/** 지시서 규약 1의 네 데코레이터. 클래스(컨트롤러)와 메서드(핸들러) 양쪽에 붙일 수 있다. */
export interface AuthMethodDecorators {
  Public(): ClassDecorator & MethodDecorator;
  OAuthFlow(): ClassDecorator & MethodDecorator;
  RefreshAuth(): ClassDecorator & MethodDecorator;
  InternalOnly(): ClassDecorator & MethodDecorator;
}

// 이 파일 기준 상대 경로. 지시서 위치: backend/src/common/auth/auth-method.decorators.ts
const AUTH_METHOD_DECORATORS_MODULE = '../../src/common/auth/auth-method.decorators';
const MODULE_NOT_FOUND = 'MODULE_NOT_FOUND';

function requireDecorators(): AuthMethodDecorators {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- 구현 전에도 typecheck 가 통과하도록 경로를 실행 시 푼다
  return require(AUTH_METHOD_DECORATORS_MODULE) as AuthMethodDecorators;
}

/** 데코레이터 모듈을 불러온다. 모듈이 없으면(구현 전) 그대로 실패한다. */
export function loadAuthMethodDecorators(): AuthMethodDecorators {
  return requireDecorators();
}

function isModuleNotFound(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error
    ? error.code === MODULE_NOT_FOUND
    : false;
}

/**
 * 기존 기능 검증용 테스트 컨트롤러(probe)에 붙이는 @Public().
 * 구현 전에는 글로벌 가드도 없으므로 아무것도 하지 않는 데코레이터로 대신한다(기존 테스트가 계속 돈다).
 * 구현 뒤 모듈 경로가 지시서와 다르면 probe 가 관리자 JWT 를 요구하게 되어 기존 테스트가 401로 드러난다.
 */
export function publicForProbe(): ClassDecorator {
  try {
    return requireDecorators().Public();
  } catch (error) {
    if (!isModuleNotFound(error)) throw error;
    return () => undefined;
  }
}
