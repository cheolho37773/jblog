import { Controller, Get, HttpCode, HttpStatus, Param, Post, Query } from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { BigIntIdParamDto } from '../../common/dto/id-params.dto';
import { ERROR_CODES } from '../../common/errors/error-codes';
import { ErrorResponseDto } from '../../common/errors/error-response.dto';
import { AdminApi, AdminMutationApi } from '../../common/http/admin-api.decorators';
import { RevalidateEventListQueryDto, RevalidateEventListResponseDto } from './dto/revalidate.dto';
import { RevalidateAdminService } from './revalidate-admin.service';

// 캐시 갱신 관리 (백엔드 §5.7-④). 실패한 이벤트 확인·재시도·전체 갱신.
@ApiTags('admin-revalidate')
@AdminApi()
@Controller('admin/revalidate')
export class RevalidateController {
  constructor(private readonly admin: RevalidateAdminService) {}

  @Get('events')
  @ApiOperation({ summary: '캐시 갱신 이벤트 목록' })
  @ApiOkResponse({ type: RevalidateEventListResponseDto })
  listEvents(@Query() query: RevalidateEventListQueryDto): Promise<RevalidateEventListResponseDto> {
    return this.admin.list(query);
  }

  @Post('events/:id/retry')
  @HttpCode(HttpStatus.NO_CONTENT)
  @AdminMutationApi()
  @ApiOperation({ summary: '실패한 이벤트 재시도' })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: ERROR_CODES.EVENT_NOT_FOUND, type: ErrorResponseDto })
  retry(@Param() params: BigIntIdParamDto): Promise<void> {
    return this.admin.retry(params.id);
  }

  @Post('all')
  @HttpCode(HttpStatus.ACCEPTED)
  @AdminMutationApi()
  @ApiOperation({ summary: '전체 캐시 갱신 요청 (비동기)' })
  @ApiAcceptedResponse()
  revalidateAll(): Promise<void> {
    return this.admin.revalidateAll();
  }
}
