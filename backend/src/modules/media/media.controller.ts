/* eslint-disable @typescript-eslint/no-unused-vars -- 계약 단계: 입력 DTO는 문서화·검증용으로만 선언하고 핸들러는 501을 던진다. 구현 작업(M3-02~)에서 쓴다 */
import { Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiConsumes,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiPayloadTooLargeResponse,
  ApiTags,
} from '@nestjs/swagger';
import { UuidIdParamDto } from '../../common/dto/id-params.dto';
import { ERROR_CODES } from '../../common/errors/error-codes';
import { ErrorResponseDto } from '../../common/errors/error-response.dto';
import { createNotImplementedException } from '../../common/errors/not-implemented';
import {
  AdminApi,
  AdminMutationApi,
  ApiConflictOneOf,
} from '../../common/http/admin-api.decorators';
import {
  MediaDto,
  MediaInUseErrorDto,
  MediaListQueryDto,
  MediaListResponseDto,
  UploadMediaDto,
} from './dto/media.dto';

// 미디어 API (백엔드 §5.5). 업로드 처리(multipart 파싱·검증·변환)는 M3-08에서 구현한다.
@ApiTags('admin-media')
@AdminApi()
@Controller('admin/media')
export class MediaController {
  @Post()
  @AdminMutationApi()
  @ApiOperation({ summary: '파일 업로드 (MIME·매직바이트 검증, 10MB 이하)' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({ type: UploadMediaDto })
  @ApiCreatedResponse({ type: MediaDto })
  @ApiBadRequestResponse({ description: ERROR_CODES.MEDIA_INVALID, type: ErrorResponseDto })
  @ApiPayloadTooLargeResponse({ description: ERROR_CODES.MEDIA_TOO_LARGE, type: ErrorResponseDto })
  upload(): never {
    throw createNotImplementedException();
  }

  @Get()
  @ApiOperation({ summary: '미디어 목록 (사용처 수 포함)' })
  @ApiOkResponse({ type: MediaListResponseDto })
  list(@Query() _query: MediaListQueryDto): never {
    throw createNotImplementedException();
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @AdminMutationApi()
  @ApiOperation({ summary: '미디어 삭제 (사용 중이면 409)' })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: ERROR_CODES.MEDIA_NOT_FOUND, type: ErrorResponseDto })
  @ApiConflictOneOf(ERROR_CODES.MEDIA_IN_USE, MediaInUseErrorDto)
  remove(@Param() _params: UuidIdParamDto): never {
    throw createNotImplementedException();
  }
}
