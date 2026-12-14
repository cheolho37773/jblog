import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import type { Request, Response } from 'express';
import { createUnauthorizedException } from '../../common/auth/auth-errors';
import { AUTH_METHODS, type AuthMethod } from '../../common/auth/auth-method.decorators';
import { resolveAuthMethod } from '../../common/auth/auth-method.resolver';
import { assertCsrfHeader } from '../../common/auth/csrf';
import { readCookie } from '../../common/auth/read-cookie';
import { INTERNAL_KEY_HEADER, InternalKeyVerifier } from '../../common/auth/internal-key.verifier';
import { ACCESS_COOKIE_NAME } from '../../common/http/admin-api.decorators';
import { CACHE_CONTROL_PRIVATE_NO_STORE } from '../../common/http/cache-control';
import { AdminAuthenticator } from './admin-authenticator.service';
import { attachAuthenticatedAdmin } from './authenticated-admin';

// 글로벌 가드: 라우트에 지정된 인증 방식 하나만 검사한다(백엔드 §5.6, M3-02 규약 2~4).
// 방식이 없는 라우트는 관리자 JWT를 요구한다(기본 차단). 새 엔드포인트가 실수로 열리지 않게 하기 위해서다.
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly admins: AdminAuthenticator,
    private readonly internalKeys: InternalKeyVerifier,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const method = this.authMethodOf(context);
    if (method === AUTH_METHODS.PUBLIC) return true;

    const http = context.switchToHttp();
    // 인증이 걸린 응답(관리자·인증·내부)은 공유 캐시에 남기지 않는다(백엔드 §5.7-①).
    // 가드는 핸들러보다 먼저 돌므로 여기서 붙이면 401·403·429·501·302가 모두 같은 값이다.
    http.getResponse<Response>().setHeader('Cache-Control', CACHE_CONTROL_PRIVATE_NO_STORE);
    await this.verify(method, http.getRequest<Request>());
    return true;
  }

  private authMethodOf(context: ExecutionContext): AuthMethod {
    const resolution = resolveAuthMethod(context.getClass(), context.getHandler());
    // 부팅 검사(AuthMetadataValidator)가 위반을 막으므로 여기 오면 안 된다. 와도 열지 않고 막는다.
    if (!resolution.ok) throw createUnauthorizedException();
    return resolution.method;
  }

  private async verify(method: AuthMethod, request: Request): Promise<void> {
    switch (method) {
      case AUTH_METHODS.OAUTH_FLOW:
        // state 대조는 콜백 처리(GithubLoginService)가 한다. 실패도 401이 아니라 로그인 화면 redirect여야 해서다.
        return;
      case AUTH_METHODS.INTERNAL_ONLY:
        if (!this.internalKeys.isValid(request.header(INTERNAL_KEY_HEADER))) {
          throw createUnauthorizedException();
        }
        return;
      case AUTH_METHODS.REFRESH_AUTH:
        // refresh 쿠키 검증은 refresh·logout 핸들러가 한다(M3-03). 만료된 access JWT는 보지 않는다.
        // 결과(204·401·409)마다 쿠키 처리가 달라 가드가 아니라 핸들러가 판정한다.
        assertCsrfHeader(request);
        return;
      case AUTH_METHODS.ADMIN_JWT:
        await this.verifyAdmin(request);
        return;
      case AUTH_METHODS.PUBLIC:
        return;
    }
  }

  // 인증 실패(401)를 CSRF(403)보다 먼저 판정한다(규약 4). 자격 없는 요청에 CSRF 규칙을 알려 주지 않는다.
  private async verifyAdmin(request: Request): Promise<void> {
    const admin = await this.admins.authenticate(readCookie(request, ACCESS_COOKIE_NAME));
    if (!admin) throw createUnauthorizedException();
    assertCsrfHeader(request);
    attachAuthenticatedAdmin(request, admin);
  }
}
