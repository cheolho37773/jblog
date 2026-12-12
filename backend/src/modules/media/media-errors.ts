import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../common/errors/app.exception';
import { ERROR_CODES } from '../../common/errors/error-codes';
import type { MediaUsageDto } from './dto/media.dto';

export function mediaInvalid(message: string): AppException {
  return new AppException(HttpStatus.BAD_REQUEST, ERROR_CODES.MEDIA_INVALID, message);
}

export function mediaTooLarge(): AppException {
  return new AppException(
    HttpStatus.PAYLOAD_TOO_LARGE,
    ERROR_CODES.MEDIA_TOO_LARGE,
    'File is too large',
  );
}

export function mediaNotFound(): AppException {
  return new AppException(HttpStatus.NOT_FOUND, ERROR_CODES.MEDIA_NOT_FOUND, 'Media not found');
}

// 원인(저장소 오류 내용)은 응답에 싣지 않고 호출 측이 로그에 남긴다.
export function mediaStorageUnavailable(): AppException {
  return new AppException(
    HttpStatus.SERVICE_UNAVAILABLE,
    ERROR_CODES.MEDIA_STORAGE_UNAVAILABLE,
    'Media storage is unavailable',
  );
}

// 어디서 쓰는지 사용처 목록을 함께 준다(백엔드 §5.5).
export function mediaInUse(usages: MediaUsageDto[]): AppException {
  return new AppException(
    HttpStatus.CONFLICT,
    ERROR_CODES.MEDIA_IN_USE,
    'Media is in use',
  ).withExtras({ usages });
}
