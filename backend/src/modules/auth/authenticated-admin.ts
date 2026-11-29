import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import { createUnauthorizedException } from '../../common/auth/auth-errors';

/** 관리자 JWT 검증을 통과한 사용자와 지금 세션. 가드가 요청에 싣고 핸들러가 읽는다(M3-03 규약 5). */
export interface AuthenticatedAdmin {
  id: string;
  githubLogin: string;
  avatarUrl: string | null;
  /** jb_at의 sid = 지금 세션의 RefreshToken.id */
  sessionId: string;
}

// 다른 미들웨어가 쓰는 요청 속성과 부딪히지 않게 심볼 키를 쓴다.
const AUTHENTICATED_ADMIN = Symbol('authenticatedAdmin');

type RequestWithAdmin = Request & { [AUTHENTICATED_ADMIN]?: AuthenticatedAdmin };

export function attachAuthenticatedAdmin(request: Request, admin: AuthenticatedAdmin): void {
  (request as RequestWithAdmin)[AUTHENTICATED_ADMIN] = admin;
}

/**
 * 가드가 실은 관리자. 가드가 이미 DB에서 읽은 값이라 핸들러가 User를 다시 조회하지 않는다.
 * 관리자 JWT 라우트에서만 쓴다. 다른 방식 라우트에서 쓰면 값이 없으므로 열지 않고 401로 막는다.
 */
export const CurrentAdmin = createParamDecorator(
  (_unused: unknown, context: ExecutionContext): AuthenticatedAdmin => {
    const admin = context.switchToHttp().getRequest<RequestWithAdmin>()[AUTHENTICATED_ADMIN];
    if (!admin) throw createUnauthorizedException();
    return admin;
  },
);
