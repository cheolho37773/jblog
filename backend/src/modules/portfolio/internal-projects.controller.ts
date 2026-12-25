/* eslint-disable @typescript-eslint/no-unused-vars -- 501 핸들러라 매개변수를 쓰지 않는다. 요청 검증(DTO)만 먼저 동작시키려고 선언했고, M4-02·M4-03이 구현하며 이 줄을 지운다 */
import { Controller, Get, Header, Param } from '@nestjs/common';
import {
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { InternalOnly } from '../../common/auth/auth-method.decorators';
import { INTERNAL_KEY_HEADER } from '../../common/auth/internal-key.verifier';
import { ERROR_CODES } from '../../common/errors/error-codes';
import { ErrorResponseDto } from '../../common/errors/error-response.dto';
import { createNotImplementedException } from '../../common/errors/not-implemented';
import { CACHE_CONTROL_PRIVATE_NO_STORE } from '../../common/http/cache-control';
import { InternalProjectDto } from './dto/portfolio-response.dto';
import { ApiNotFoundCode } from './portfolio-api.decorators';

// 프론트 서버 전용 프로젝트 원문 조회(백엔드 §4.5). 전역 prefix 밖(/internal/*)에 둔다(bootstrap.ts 참고).
// 이전 slug 리다이렉트는 없다(§5.1-e). 동작은 M4-02에서 구현한다.
@ApiTags('internal')
@Controller('internal/projects')
@InternalOnly()
export class InternalProjectsController {
  @Get(':slug')
  @Header('Cache-Control', CACHE_CONTROL_PRIVATE_NO_STORE)
  @ApiOperation({ summary: '프로젝트 원문 조회 (내부 전용)' })
  @ApiHeader({ name: INTERNAL_KEY_HEADER, required: true, description: '내부 API 키' })
  @ApiParam({ name: 'slug', type: String })
  @ApiOkResponse({ type: InternalProjectDto })
  @ApiUnauthorizedResponse({
    description: `키 없음·불일치 (${ERROR_CODES.UNAUTHORIZED})`,
    type: ErrorResponseDto,
  })
  @ApiNotFoundCode(ERROR_CODES.PROJECT_NOT_FOUND)
  detail(@Param('slug') _slug: string): Promise<InternalProjectDto> {
    throw createNotImplementedException();
  }
}
