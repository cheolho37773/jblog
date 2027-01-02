import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { assertCsrfHeader } from './csrf';

// 로그인 없이 상태를 바꾸는 공개 API(조회 기록·좋아요)에 붙인다(백엔드 §5.6 경로별 인증·CSRF 표).
// 글로벌 AuthGuard는 @Public 라우트를 검사하지 않고 통과시키므로 따로 둔다.
@Injectable()
export class CsrfHeaderGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    assertCsrfHeader(context.switchToHttp().getRequest<Request>());
    return true;
  }
}
