import { HttpStatus, Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { Request } from 'express';
import { AppException } from '../../common/errors/app.exception';
import { ERROR_CODES } from '../../common/errors/error-codes';

// 로그인 시작·콜백 시도 제한: 10회/분/IP (백엔드 §4.3, M3-02 규약 9).
export const LOGIN_THROTTLE = { name: 'login', limit: 10, ttl: 60_000 } as const;

// 기본 ThrottlerGuard에 두 가지만 바꾼다:
// - 키는 req.ip다. trust proxy 1이라 Nginx가 넘긴 X-Forwarded-For의 클라이언트 IP다(백엔드 §5.2).
// - 429를 공통 에러 형식의 TOO_MANY_REQUESTS로 보낸다(백엔드 §4.1).
@Injectable()
export class LoginThrottlerGuard extends ThrottlerGuard {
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
