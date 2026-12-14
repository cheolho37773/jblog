import { Body, Controller, HttpCode, HttpStatus, Post, Res } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { IsOptional, Matches } from 'class-validator';
import type { Response } from 'express';
import { Public } from '../../common/auth/auth-method.decorators';
import { setSessionCookies } from '../auth/auth-cookies';
import { TestSessionService } from './test-session.service';

const GITHUB_ID_PATTERN = /^[1-9]\d*$/;

class TestSessionRequestDto {
  @IsOptional()
  @Matches(GITHUB_ID_PATTERN, { message: '$property must be a positive integer string' })
  githubId?: string;
}

// NODE_ENV=test 전용 세션 발급 (접근 통제 04 §1.6, M3-02 규약 12). 로그인 화면·GitHub 없이 E2E가 관리자 세션을 얻는다.
// 운영·개발 앱에는 이 모듈 자체를 불러오지 않는다(app.module의 조건부 require). 문서(OpenAPI)에도 넣지 않는다.
@ApiExcludeController()
@Controller('test-auth')
@Public()
export class TestAuthController {
  constructor(private readonly testSessions: TestSessionService) {}

  @Post('session')
  @HttpCode(HttpStatus.NO_CONTENT)
  async createSession(
    @Body() body: TestSessionRequestDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    setSessionCookies(response, await this.testSessions.create(body.githubId));
  }
}
