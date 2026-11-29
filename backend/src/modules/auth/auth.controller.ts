/* eslint-disable @typescript-eslint/no-unused-vars -- 계약 단계: 입력 DTO는 문서화·검증용으로만 선언하고 핸들러는 501을 던진다. 구현 작업(M3-02~)에서 쓴다 */
import { Controller, Get, HttpCode, HttpStatus, Post, Query } from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { ERROR_CODES } from '../../common/errors/error-codes';
import { ErrorResponseDto } from '../../common/errors/error-response.dto';
import { createNotImplementedException } from '../../common/errors/not-implemented';
import { ACCESS_COOKIE_NAME, CsrfProtectedApi } from '../../common/http/admin-api.decorators';
import { GithubCallbackQueryDto, LogoutQueryDto, MeDto } from './dto/auth.dto';

// 인증 API (백엔드 §4.3·§5.6). 동작은 M3-02·03에서 구현한다.
@ApiTags('auth')
@Controller('auth')
export class AuthController {
  @Get('github')
  @ApiOperation({ summary: 'GitHub 로그인 시작 (state 발급 후 GitHub authorize로 이동)' })
  @ApiResponse({ status: HttpStatus.FOUND, description: 'GitHub authorize로 redirect' })
  @ApiTooManyRequestsResponse({
    description: ERROR_CODES.TOO_MANY_REQUESTS,
    type: ErrorResponseDto,
  })
  startGithubLogin(): never {
    throw createNotImplementedException();
  }

  @Get('github/callback')
  @ApiOperation({ summary: 'GitHub OAuth 콜백 (허용 목록 확인 후 쿠키 발급)' })
  @ApiResponse({
    status: HttpStatus.FOUND,
    description: '/admin 으로 redirect. 실패하면 /admin/login?error=not_allowed 또는 ?error=failed',
  })
  handleGithubCallback(@Query() _query: GithubCallbackQueryDto): never {
    throw createNotImplementedException();
  }

  @Post('refresh')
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
