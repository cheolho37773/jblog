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
import { CACHE_CONTROL_PRIVATE_NO_STORE } from '../../common/http/cache-control';
import { InternalProjectDto } from './dto/portfolio-response.dto';
import { ApiNotFoundCode } from './portfolio-api.decorators';
import { ProjectsPublicService } from './projects-public.service';

// 프론트 서버 전용 프로젝트 원문 조회(백엔드 §4.5). 전역 prefix 밖(/internal/*)에 둔다(bootstrap.ts 참고).
// 이전 slug 리다이렉트는 없다(§5.1-e).
@ApiTags('internal')
@Controller('internal/projects')
@InternalOnly()
export class InternalProjectsController {
  constructor(private readonly projects: ProjectsPublicService) {}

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
  detail(@Param('slug') slug: string): Promise<InternalProjectDto> {
    return this.projects.getInternalDetail(slug);
  }
}
