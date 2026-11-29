/* eslint-disable @typescript-eslint/no-unused-vars -- 계약 단계: refresh·logout 입력 DTO는 문서화·검증용으로만 선언하고 핸들러는 501을 던진다. M3-03에서 쓴다 */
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
import { OAuthFlow, RefreshAuth } from '../../common/auth/auth-method.decorators';
import { readCookie } from '../../common/auth/read-cookie';
import { ERROR_CODES } from '../../common/errors/error-codes';
import { ErrorResponseDto } from '../../common/errors/error-response.dto';
import { createNotImplementedException } from '../../common/errors/not-implemented';
import { ACCESS_COOKIE_NAME, CsrfProtectedApi } from '../../common/http/admin-api.decorators';
import {
  clearOAuthStateCookie,
  OAUTH_STATE_COOKIE_NAME,
  setOAuthStateCookie,
  setSessionCookies,
} from './auth-cookies';
import { LogoutQueryDto, MeDto } from './dto/auth.dto';
import { GithubLoginService } from './github-login.service';
import type { LoginClient } from './login-audit';
import { LOGIN_THROTTLE, LoginThrottlerGuard } from './login-throttler.guard';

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

// 인증 API (백엔드 §4.3·§5.6). refresh·logout·me는 M3-03에서 구현한다.
@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly logins: GithubLoginService) {}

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
  refresh(): never {
    throw createNotImplementedException();
  }

  @Post('logout')
  @RefreshAuth()
  @HttpCode(HttpStatus.NO_CONTENT)
  @CsrfProtectedApi()
  @ApiOperation({ summary: '로그아웃 (all=true면 모든 기기)' })
  @ApiResponse({ status: HttpStatus.NO_CONTENT })
  logout(@Query() _query: LogoutQueryDto): never {
    throw createNotImplementedException();
  }

  @Get('me')
  @ApiOperation({ summary: '현재 로그인한 관리자' })
  @ApiCookieAuth(ACCESS_COOKIE_NAME)
  @ApiOkResponse({ type: MeDto })
  @ApiUnauthorizedResponse({ description: ERROR_CODES.UNAUTHORIZED, type: ErrorResponseDto })
  me(): never {
    throw createNotImplementedException();
  }
}
