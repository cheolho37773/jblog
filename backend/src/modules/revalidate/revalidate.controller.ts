/* eslint-disable @typescript-eslint/no-unused-vars -- 계약 단계: 입력 DTO는 문서화·검증용으로만 선언하고 핸들러는 501을 던진다. 구현 작업(M3-02~)에서 쓴다 */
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
import { createNotImplementedException } from '../../common/errors/not-implemented';
import { AdminApi, AdminMutationApi } from '../../common/http/admin-api.decorators';
import { RevalidateEventListQueryDto, RevalidateEventListResponseDto } from './dto/revalidate.dto';

// 캐시 갱신 관리 (백엔드 §5.7-④). 실패한 이벤트 확인·재시도·전체 갱신. 동작은 M3-09에서 구현한다.
@ApiTags('admin-revalidate')
@AdminApi()
@Controller('admin/revalidate')
export class RevalidateController {
  @Get('events')
  @ApiOperation({ summary: '캐시 갱신 이벤트 목록' })
  @ApiOkResponse({ type: RevalidateEventListResponseDto })
  listEvents(@Query() _query: RevalidateEventListQueryDto): never {
    throw createNotImplementedException();
  }

  @Post('events/:id/retry')
  @HttpCode(HttpStatus.NO_CONTENT)
  @AdminMutationApi()
  @ApiOperation({ summary: '실패한 이벤트 재시도' })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: ERROR_CODES.EVENT_NOT_FOUND, type: ErrorResponseDto })
  retry(@Param() _params: BigIntIdParamDto): never {
    throw createNotImplementedException();
  }

  @Post('all')
  @HttpCode(HttpStatus.ACCEPTED)
  @AdminMutationApi()
  @ApiOperation({ summary: '전체 캐시 갱신 요청 (비동기)' })
  @ApiAcceptedResponse()
  revalidateAll(): never {
    throw createNotImplementedException();
  }
}
