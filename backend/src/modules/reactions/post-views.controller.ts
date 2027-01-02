import { Controller, HttpCode, HttpStatus, Param, Post, Req, UseGuards } from '@nestjs/common';
import {
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { Public } from '../../common/auth/auth-method.decorators';
import { CsrfHeaderGuard } from '../../common/auth/csrf-header.guard';
import { readCookie } from '../../common/auth/read-cookie';
import { AppException } from '../../common/errors/app.exception';
import { ERROR_CODES } from '../../common/errors/error-codes';
import { ErrorResponseDto } from '../../common/errors/error-response.dto';
import { ACCESS_COOKIE_NAME, CsrfProtectedApi } from '../../common/http/admin-api.decorators';
import { AdminAuthenticator } from '../auth/admin-authenticator.service';
import { isBotUserAgent } from './bot-user-agent';
import { PostViewsService } from './post-views.service';
import { ReactionsEnabledGuard } from './reactions-enabled.guard';
import { ViewThrottlerGuard } from './view-throttler.guard';

@ApiTags('reactions')
@Controller('posts/:slug/views')
@Public()
export class PostViewsController {
  constructor(
    private readonly views: PostViewsService,
    private readonly admins: AdminAuthenticator,
  ) {}

  // 가드는 적힌 순서대로 돈다: 스위치(404) → CSRF(403) → 요청 제한(429).
  @Post()
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(ReactionsEnabledGuard, CsrfHeaderGuard, ViewThrottlerGuard)
  @CsrfProtectedApi()
  @ApiOperation({
    summary: '조회 기록 (같은 방문자는 한국 시간 기준 하루 1회)',
    description:
      '이미 센 방문자, 봇, 로그인한 관리자도 204를 받지만 세지 않는다. FEATURE_REACTIONS가 꺼져 있으면 404',
  })
  @ApiParam({ name: 'slug', type: String, description: '글의 현재 slug' })
  @ApiNoContentResponse({ description: '처리됨 (센 것인지는 알려 주지 않는다)' })
  @ApiNotFoundResponse({
    description: '공개된 글이 없음 (POST_NOT_FOUND) 또는 기능이 꺼져 있음',
    type: ErrorResponseDto,
  })
  @ApiTooManyRequestsResponse({
    description: '1분에 30회 초과 (TOO_MANY_REQUESTS)',
    type: ErrorResponseDto,
  })
  async record(@Param('slug') slug: string, @Req() request: Request): Promise<void> {
    const visitor = { ip: request.ip ?? '', userAgent: request.header('user-agent') ?? '' };
    const published = (await this.isExcluded(request, visitor.userAgent))
      ? await this.views.isPublished(slug)
      : (await this.views.record(slug, visitor)) !== 'post-missing';
    if (!published) {
      throw new AppException(HttpStatus.NOT_FOUND, ERROR_CODES.POST_NOT_FOUND, 'Post not found');
    }
  }

  private async isExcluded(request: Request, userAgent: string): Promise<boolean> {
    if (isBotUserAgent(userAgent)) return true;
    const admin = await this.admins.authenticate(readCookie(request, ACCESS_COOKIE_NAME));
    return admin !== null;
  }
}
