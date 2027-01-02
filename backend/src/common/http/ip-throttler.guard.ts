import { HttpStatus } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { Request } from 'express';
import { AppException } from '../errors/app.exception';
import { ERROR_CODES } from '../errors/error-codes';

// IP별 요청 제한의 공통 부분. 기본 ThrottlerGuard에 두 가지만 바꾼다:
// - 키는 req.ip다. trust proxy 1이라 Nginx가 넘긴 X-Forwarded-For의 클라이언트 IP다(백엔드 §5.2).
// - 429를 공통 에러 형식의 TOO_MANY_REQUESTS로 보낸다(백엔드 §4.1).
export abstract class IpThrottlerGuard extends ThrottlerGuard {
  protected override getTracker(request: Record<string, unknown>): Promise<string> {
    return Promise.resolve((request as unknown as Request).ip ?? '');
  }

  protected override throwThrottlingException(): Promise<void> {
    throw new AppException(
      HttpStatus.TOO_MANY_REQUESTS,
      ERROR_CODES.TOO_MANY_REQUESTS,
      'Too many requests',
    );
  }
}
