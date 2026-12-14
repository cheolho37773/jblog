// 인증 방식 데코레이터(M3-02 규약 1)를 테스트에서 쓰는 입구.
// ①(구현 전)에는 실행 시 require 로 불러왔고, 구현 뒤(③) 정적 import 로 바꿨다. 테스트 코드는 이 함수들만 쓴다.
import {
  InternalOnly,
  OAuthFlow,
  Public,
  RefreshAuth,
} from '../../src/common/auth/auth-method.decorators';

/** 지시서 규약 1의 네 데코레이터. 클래스(컨트롤러)와 메서드(핸들러) 양쪽에 붙일 수 있다. */
export interface AuthMethodDecorators {
  Public(): ClassDecorator & MethodDecorator;
  OAuthFlow(): ClassDecorator & MethodDecorator;
  RefreshAuth(): ClassDecorator & MethodDecorator;
  InternalOnly(): ClassDecorator & MethodDecorator;
}

export function loadAuthMethodDecorators(): AuthMethodDecorators {
  return { Public, OAuthFlow, RefreshAuth, InternalOnly };
}

/** 기존 기능 검증용 테스트 컨트롤러(probe)에 붙이는 @Public(). */
export function publicForProbe(): ClassDecorator {
  return Public();
}
