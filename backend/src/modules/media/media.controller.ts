import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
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
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import { UuidIdParamDto } from '../../common/dto/id-params.dto';
import { ERROR_CODES } from '../../common/errors/error-codes';
import { ErrorResponseDto } from '../../common/errors/error-response.dto';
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
  MediaUsageListResponseDto,
  UploadMediaDto,
} from './dto/media.dto';
import { UploadMediaFieldsDto } from './dto/upload-media-fields.dto';
import type { UploadedFile as UploadedFileData } from './media-file-inspector';
import { MediaService } from './media.service';
import { MediaUploadInterceptor } from './media-upload.interceptor';

// 미디어 API (백엔드 §5.5). 파일 검증·변환·저장은 MediaService가 맡는다.
@ApiTags('admin-media')
@AdminApi()
@Controller('admin/media')
export class MediaController {
  constructor(private readonly media: MediaService) {}

  @Post()
  @AdminMutationApi()
  @UseInterceptors(MediaUploadInterceptor)
  @ApiOperation({ summary: '파일 업로드 (MIME·매직바이트 검증, 10MB 이하)' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({ type: UploadMediaDto })
  @ApiCreatedResponse({ type: MediaDto })
  @ApiBadRequestResponse({ description: ERROR_CODES.MEDIA_INVALID, type: ErrorResponseDto })
  @ApiPayloadTooLargeResponse({ description: ERROR_CODES.MEDIA_TOO_LARGE, type: ErrorResponseDto })
  @ApiServiceUnavailableResponse({
    description: ERROR_CODES.MEDIA_STORAGE_UNAVAILABLE,
    type: ErrorResponseDto,
  })
  upload(
    @UploadedFile() file: UploadedFileData | undefined,
    @Body() body: UploadMediaFieldsDto,
  ): Promise<MediaDto> {
    return this.media.upload(file, body.kind);
  }

  @Get()
  @ApiOperation({ summary: '미디어 목록 (사용처 수 포함)' })
  @ApiOkResponse({ type: MediaListResponseDto })
  list(@Query() query: MediaListQueryDto): Promise<MediaListResponseDto> {
    return this.media.list(query);
  }

  @Get(':id/usages')
  @ApiOperation({ summary: '미디어 사용처 목록 (이름 포함, 삭제 거부 때와 같은 범위)' })
  @ApiOkResponse({ type: MediaUsageListResponseDto })
  @ApiBadRequestResponse({
    description: '경로 id 검증 실패 (VALIDATION_FAILED)',
    type: ErrorResponseDto,
  })
  @ApiNotFoundResponse({ description: ERROR_CODES.MEDIA_NOT_FOUND, type: ErrorResponseDto })
  listUsages(@Param() params: UuidIdParamDto): Promise<MediaUsageListResponseDto> {
    return this.media.listUsages(params.id);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @AdminMutationApi()
  @ApiOperation({ summary: '미디어 삭제 (사용 중이면 409)' })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: ERROR_CODES.MEDIA_NOT_FOUND, type: ErrorResponseDto })
  @ApiConflictOneOf(ERROR_CODES.MEDIA_IN_USE, MediaInUseErrorDto)
  remove(@Param() params: UuidIdParamDto): Promise<void> {
    return this.media.remove(params.id);
  }
}
