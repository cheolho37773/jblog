import {
  Controller,
  createParamDecorator,
  type ExecutionContext,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { createUnauthorizedException } from '../../common/auth/auth-errors';
import { OAuthFlow, RefreshAuth } from '../../common/auth/auth-method.decorators';
import { readCookie } from '../../common/auth/read-cookie';
import { AppException } from '../../common/errors/app.exception';
import { ERROR_CODES } from '../../common/errors/error-codes';
import { ErrorResponseDto } from '../../common/errors/error-response.dto';
import { ACCESS_COOKIE_NAME, CsrfProtectedApi } from '../../common/http/admin-api.decorators';
import {
  clearOAuthStateCookie,
  clearSessionCookies,
  OAUTH_STATE_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
  setOAuthStateCookie,
  setSessionCookies,
} from './auth-cookies';
import { type AuthenticatedAdmin, CurrentAdmin } from './authenticated-admin';
import { LogoutQueryDto, MeDto } from './dto/auth.dto';
import { GithubLoginService } from './github-login.service';
import type { LoginClient } from './login-audit';
import { LOGIN_THROTTLE, LoginThrottlerGuard } from './login-throttler.guard';
import { type RefreshOutcome, RefreshSessionService } from './refresh-session.service';

// 콜백 쿼리를 검증 파이프 없이 그대로 받는다. GitHub는 취소 시 code 없이 error를 보내는데,
// 그것도 400이 아니라 로그인 실패(302 ?error=failed)로 돌려보내야 한다(M3-02 판정 1).
// 커스텀 파라미터 데코레이터는 전역 ValidationPipe가 검사하지 않는다(validateCustomDecorators 기본값 false).
const RawQuery = createParamDecorator(
  (_unused: unknown, context: ExecutionContext): Record<string, unknown> =>
    context.switchToHttp().getRequest<Request>().query as Record<string, unknown>,
);

const FOUND = HttpStatus.FOUND;
const LOGIN_RATE_LIMIT = { [LOGIN_THROTTLE.name]: LOGIN_THROTTLE };

function loginClientOf(request: Request): LoginClient {
  return { ip: request.ip ?? '', userAgent: request.header('user-agent') ?? null };
}

function createRefreshInProgressException(): AppException {
  return new AppException(
    HttpStatus.CONFLICT,
    ERROR_CODES.REFRESH_IN_PROGRESS,
    'Refresh in progress',
  );
}

/**
 * refresh 결과를 응답 쿠키로 옮긴다(M3-03 규약 2·3, 가정 2).
 * 409는 쿠키를 건드리지 않는다: 먼저 회전한 다른 탭·요청이 받은 새 쿠키를 지우면 안 되기 때문이다.
 * 401은 남은 jb_at·jb_rt를 지워 브라우저가 죽은 세션을 계속 보내지 않게 한다.
 */
function applyRefreshOutcome(outcome: RefreshOutcome, response: Response): void {
  switch (outcome.kind) {
    case 'rotated':
      setSessionCookies(response, outcome.tokens);
      return;
    case 'inProgress':
      throw createRefreshInProgressException();
    case 'rejected':
      clearSessionCookies(response);
      throw createUnauthorizedException();
  }
}

// 인증 API (백엔드 §4.3·§5.6).
@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly logins: GithubLoginService,
    private readonly refreshSessions: RefreshSessionService,
  ) {}

  @Get('github')
  @OAuthFlow()
  @UseGuards(LoginThrottlerGuard)
  @Throttle(LOGIN_RATE_LIMIT)
  @ApiOperation({ summary: 'GitHub 로그인 시작 (state 발급 후 GitHub authorize로 이동)' })
  @ApiResponse({ status: HttpStatus.FOUND, description: 'GitHub authorize로 redirect' })
  @ApiTooManyRequestsResponse({
    description: ERROR_CODES.TOO_MANY_REQUESTS,
    type: ErrorResponseDto,
  })
  startGithubLogin(@Res() response: Response): void {
    const { state, authorizeUrl } = this.logins.start();
    setOAuthStateCookie(response, state);
    response.redirect(FOUND, authorizeUrl);
  }

  @Get('github/callback')
  @OAuthFlow()
  @UseGuards(LoginThrottlerGuard)
  @Throttle(LOGIN_RATE_LIMIT)
  @ApiOperation({ summary: 'GitHub OAuth 콜백 (허용 목록 확인 후 쿠키 발급)' })
  @ApiResponse({
    status: HttpStatus.FOUND,
    description: '/admin 으로 redirect. 실패하면 /admin/login?error=not_allowed 또는 ?error=failed',
  })
  @ApiTooManyRequestsResponse({
    description: ERROR_CODES.TOO_MANY_REQUESTS,
    type: ErrorResponseDto,
  })
  // 문서의 쿼리 파라미터는 RawQuery가 드러내지 않으므로 직접 적는다(계약 M3-01과 같은 모양).
  // 데코레이터는 아래에서 위로 적용되므로 문서 순서(code, state)의 역순으로 적는다.
  @ApiQuery({ name: 'state', required: true, type: String })
  @ApiQuery({ name: 'code', required: true, type: String })
  async handleGithubCallback(
    @RawQuery() query: Record<string, unknown>,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const outcome = await this.logins.complete({
      query,
      stateCookie: readCookie(request, OAUTH_STATE_COOKIE_NAME),
      client: loginClientOf(request),
    });
    clearOAuthStateCookie(response);
    if (outcome.session) setSessionCookies(response, outcome.session);
    response.redirect(FOUND, outcome.location);
  }

  @Post('refresh')
  @RefreshAuth()
  @HttpCode(HttpStatus.NO_CONTENT)
  @CsrfProtectedApi()
  @ApiOperation({ summary: '토큰 갱신 (refresh 쿠키 jb_rt, 원자적 회전)' })
  @ApiResponse({ status: HttpStatus.NO_CONTENT, description: '새 쿠키 발급' })
  @ApiUnauthorizedResponse({ description: ERROR_CODES.UNAUTHORIZED, type: ErrorResponseDto })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description: ERROR_CODES.REFRESH_IN_PROGRESS,
    type: ErrorResponseDto,
  })
  async refresh(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    const outcome = await this.refreshSessions.rotate(readCookie(request, REFRESH_COOKIE_NAME));
    applyRefreshOutcome(outcome, response);
  }

  @Post('logout')
  @RefreshAuth()
  @HttpCode(HttpStatus.NO_CONTENT)
  @CsrfProtectedApi()
  @ApiOperation({ summary: '로그아웃 (all=true면 모든 기기)' })
  @ApiResponse({ status: HttpStatus.NO_CONTENT })
  async logout(
    @Query() query: LogoutQueryDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.refreshSessions.logout(readCookie(request, REFRESH_COOKIE_NAME), {
      all: query.all === true,
    });
    // 토큰을 찾지 못했어도 이 브라우저의 쿠키는 지운다(규약 4).
    clearSessionCookies(response);
  }

  @Get('me')
  @ApiOperation({ summary: '현재 로그인한 관리자' })
  @ApiCookieAuth(ACCESS_COOKIE_NAME)
  @ApiOkResponse({ type: MeDto })
  @ApiUnauthorizedResponse({ description: ERROR_CODES.UNAUTHORIZED, type: ErrorResponseDto })
  me(@CurrentAdmin() admin: AuthenticatedAdmin): MeDto {
    return { id: admin.id, githubLogin: admin.githubLogin, avatarUrl: admin.avatarUrl };
  }
}
