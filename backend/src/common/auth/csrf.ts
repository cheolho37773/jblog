import type { Request } from 'express';
import { CSRF_HEADER_NAME, CSRF_HEADER_VALUE } from '../http/admin-api.decorators';
import { createCsrfRequiredException } from './auth-errors';

// 상태를 바꾸는 메서드. GET·HEAD·OPTIONS는 읽기라 CSRF 헤더를 요구하지 않는다(M3-02 규약 4).
const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

// 다른 사이트의 폼·링크는 커스텀 헤더를 붙일 수 없으므로, 헤더가 있으면 같은 사이트의 스크립트 요청이다.
// SameSite=Lax 쿠키와 함께 쓰는 두 번째 방어선이다(백엔드 §5.6 CSRF).
export function assertCsrfHeader(request: Request): void {
  if (!STATE_CHANGING_METHODS.has(request.method)) return;
  if (request.header(CSRF_HEADER_NAME) === CSRF_HEADER_VALUE) return;
  throw createCsrfRequiredException();
}
