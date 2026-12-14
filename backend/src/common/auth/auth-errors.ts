import { HttpStatus } from '@nestjs/common';
import { AppException } from '../errors/app.exception';
import { ERROR_CODES } from '../errors/error-codes';

// 거부 사유(쿠키 없음·서명·만료·tv·허용 목록·키 불일치)와 관계없이 같은 문구를 쓴다.
// 사유를 알려 주면 공격자가 어느 단계까지 통과했는지 알 수 있다(M3-02 규약 2).
const UNAUTHORIZED_MESSAGE = 'Unauthorized';
const CSRF_REQUIRED_MESSAGE = 'CSRF header required';

export function createUnauthorizedException(): AppException {
  return new AppException(HttpStatus.UNAUTHORIZED, ERROR_CODES.UNAUTHORIZED, UNAUTHORIZED_MESSAGE);
}

export function createCsrfRequiredException(): AppException {
  return new AppException(HttpStatus.FORBIDDEN, ERROR_CODES.CSRF_REQUIRED, CSRF_REQUIRED_MESSAGE);
}
