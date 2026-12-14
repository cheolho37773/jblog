import { AUTH_METHODS, type AuthMethod, readDeclaredAuthMethods } from './auth-method.decorators';

export type AuthMethodResolution = { ok: true; method: AuthMethod } | { ok: false; reason: string };

// 규약 1: 한 대상(핸들러 또는 클래스)에 데코레이터는 하나만, 클래스·메서드 방식이 서로 다르면 위반이다.
// 같은 방식을 클래스와 메서드에 함께 붙이면 결과가 한 방식이므로 허용한다(M3-02 판정 3).
export function resolveAuthMethod(controller: object, handler: object): AuthMethodResolution {
  const onClass = readDeclaredAuthMethods(controller);
  const onHandler = readDeclaredAuthMethods(handler);
  if (onClass.length > 1) return { ok: false, reason: '컨트롤러에 인증 방식 데코레이터가 둘 이상' };
  if (onHandler.length > 1) return { ok: false, reason: '핸들러에 인증 방식 데코레이터가 둘 이상' };

  const [classMethod] = onClass;
  const [handlerMethod] = onHandler;
  if (classMethod && handlerMethod && classMethod !== handlerMethod) {
    return { ok: false, reason: '컨트롤러와 핸들러의 인증 방식이 다름' };
  }
  return { ok: true, method: handlerMethod ?? classMethod ?? AUTH_METHODS.ADMIN_JWT };
}
