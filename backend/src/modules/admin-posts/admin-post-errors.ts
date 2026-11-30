import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../common/errors/app.exception';
import { ERROR_CODES, type ErrorCode } from '../../common/errors/error-codes';
import { VALIDATION_FAILED_CODE } from '../../common/errors/validation-failed';
import type { AdminPostDetailDto } from './dto/admin-post-response.dto';

export function postNotFound(): AppException {
  return new AppException(HttpStatus.NOT_FOUND, ERROR_CODES.POST_NOT_FOUND, 'Post not found');
}

export function validationFailed(message: string): AppException {
  return new AppException(HttpStatus.BAD_REQUEST, VALIDATION_FAILED_CODE, message);
}

// 상태·버전 충돌 409. 클라이언트가 비교·재시도하도록 서버의 최신 상태를 싣는다(백엔드 §5.1).
export function postConflict(
  code: ErrorCode,
  message: string,
  latest: AdminPostDetailDto,
): AppException {
  return new AppException(HttpStatus.CONFLICT, code, message).withExtras({ latest });
}

export function slugReserved(suggestions: string[]): AppException {
  return new AppException(
    HttpStatus.CONFLICT,
    ERROR_CODES.SLUG_RESERVED,
    'Slug already reserved',
  ).withExtras({ suggestions });
}
