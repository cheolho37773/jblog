/* eslint-disable @typescript-eslint/no-unused-vars -- 계약 단계: 입력 DTO는 문서화·검증용으로만 선언하고 핸들러는 501을 던진다. 구현 작업(M3-02~)에서 쓴다 */
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { IntIdParamDto } from '../../common/dto/id-params.dto';
import { ERROR_CODES } from '../../common/errors/error-codes';
import { ErrorResponseDto } from '../../common/errors/error-response.dto';
import { createNotImplementedException } from '../../common/errors/not-implemented';
import {
  AdminApi,
  AdminMutationApi,
  ApiConflictOneOf,
} from '../../common/http/admin-api.decorators';
import { AdminPostDetailDto, AdminPostListResponseDto } from './dto/admin-post-response.dto';
import {
  AdminPostListQueryDto,
  ChangeScheduleDto,
  ChangeSlugDto,
  CreatePostDto,
  DeletePostQueryDto,
  DiscardDraftQueryDto,
  PublishDraftDto,
  PublishPostDto,
  SaveDraftDto,
  SetFeaturedDto,
  UnpublishPostDto,
  UpdateDraftPostDto,
} from './dto/admin-post-requests.dto';
import { PostConflictErrorDto, SlugReservedErrorDto } from './dto/post-conflict-error.dto';

// 관리자 글 API (백엔드 §4.4·§5.1). 동작은 M3-04~07에서 구현한다.
// 상태·필드별 반영 규칙과 버전 검사는 모두 Service에서 한다(M7 MCP가 재사용).
@ApiTags('admin-posts')
@AdminApi()
@Controller('admin/posts')
export class AdminPostsController {
  @Get()
  @ApiOperation({ summary: '글 목록 (상태 필터·제목 검색)' })
  @ApiOkResponse({ type: AdminPostListResponseDto })
  @ApiBadRequestResponse({ description: 'VALIDATION_FAILED', type: ErrorResponseDto })
  list(@Query() _query: AdminPostListQueryDto): never {
    throw createNotImplementedException();
  }

  @Get(':id')
  @ApiOperation({ summary: '글 상세 (공개본 + 작업본)' })
  @ApiOkResponse({ type: AdminPostDetailDto })
  @ApiNotFoundResponse({ description: ERROR_CODES.POST_NOT_FOUND, type: ErrorResponseDto })
  detail(@Param() _params: IntIdParamDto): never {
    throw createNotImplementedException();
  }

  @Post()
  @AdminMutationApi()
  @ApiOperation({ summary: '글 생성 (발행되지 않은 상태로 저장)' })
  @ApiCreatedResponse({ type: AdminPostDetailDto })
  @ApiConflictOneOf(ERROR_CODES.SLUG_RESERVED, SlugReservedErrorDto)
  create(@Body() _body: CreatePostDto): never {
    throw createNotImplementedException();
  }

  @Patch(':id')
  @AdminMutationApi()
  @ApiOperation({ summary: '발행한 적 없는 글 직접 수정 (발행된 글은 작업본을 쓴다)' })
  @ApiOkResponse({ type: AdminPostDetailDto })
  @ApiConflictOneOf(
    `${ERROR_CODES.VERSION_CONFLICT} · ${ERROR_CODES.POST_PUBLISHED_USE_DRAFT} · ${ERROR_CODES.SLUG_RESERVED}`,
    PostConflictErrorDto,
    SlugReservedErrorDto,
  )
  update(@Param() _params: IntIdParamDto, @Body() _body: UpdateDraftPostDto): never {
    throw createNotImplementedException();
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @AdminMutationApi()
  @ApiOperation({ summary: '글 삭제' })
  @ApiNoContentResponse()
  @ApiConflictOneOf(ERROR_CODES.VERSION_CONFLICT, PostConflictErrorDto)
  remove(@Param() _params: IntIdParamDto, @Query() _query: DeletePostQueryDto): never {
    throw createNotImplementedException();
  }

  @Post(':id/publish')
  @HttpCode(HttpStatus.OK)
  @AdminMutationApi()
  @ApiOperation({ summary: '발행 (publishedAt이 미래면 예약)' })
  @ApiOkResponse({ type: AdminPostDetailDto })
  @ApiConflictOneOf(ERROR_CODES.VERSION_CONFLICT, PostConflictErrorDto)
  publish(@Param() _params: IntIdParamDto, @Body() _body: PublishPostDto): never {
    throw createNotImplementedException();
  }

  @Post(':id/unpublish')
  @HttpCode(HttpStatus.OK)
  @AdminMutationApi()
  @ApiOperation({ summary: '비공개 전환 (작업본이 있으면 합칠지 버릴지 선택)' })
  @ApiOkResponse({ type: AdminPostDetailDto })
  @ApiConflictOneOf(
    `${ERROR_CODES.VERSION_CONFLICT} · ${ERROR_CODES.DRAFT_EXISTS} · ${ERROR_CODES.DRAFT_REPLACED} · ${ERROR_CODES.DRAFT_BASE_OUTDATED}`,
    PostConflictErrorDto,
  )
  unpublish(@Param() _params: IntIdParamDto, @Body() _body: UnpublishPostDto): never {
    throw createNotImplementedException();
  }

  @Put(':id/draft')
  @AdminMutationApi()
  @ApiOperation({ summary: '발행된 글의 작업본 저장 (최초 생성 또는 재저장)' })
  @ApiOkResponse({ type: AdminPostDetailDto })
  @ApiConflictOneOf(
    `${ERROR_CODES.DRAFT_EXISTS} · ${ERROR_CODES.POST_CHANGED} · ${ERROR_CODES.DRAFT_REPLACED} · ${ERROR_CODES.VERSION_CONFLICT} · ${ERROR_CODES.POST_NOT_PUBLISHED}`,
    PostConflictErrorDto,
  )
  saveDraft(@Param() _params: IntIdParamDto, @Body() _body: SaveDraftDto): never {
    throw createNotImplementedException();
  }

  @Post(':id/draft/publish')
  @HttpCode(HttpStatus.OK)
  @AdminMutationApi()
  @ApiOperation({ summary: '작업본을 공개본에 반영' })
  @ApiOkResponse({ type: AdminPostDetailDto })
  @ApiConflictOneOf(
    `${ERROR_CODES.DRAFT_REPLACED} · ${ERROR_CODES.VERSION_CONFLICT} · ${ERROR_CODES.DRAFT_BASE_OUTDATED}`,
    PostConflictErrorDto,
  )
  publishDraft(@Param() _params: IntIdParamDto, @Body() _body: PublishDraftDto): never {
    throw createNotImplementedException();
  }

  @Delete(':id/draft')
  @AdminMutationApi()
  @ApiOperation({ summary: '작업본 폐기' })
  @ApiOkResponse({ type: AdminPostDetailDto })
  @ApiConflictOneOf(
    `${ERROR_CODES.DRAFT_REPLACED} · ${ERROR_CODES.VERSION_CONFLICT}`,
    PostConflictErrorDto,
  )
  discardDraft(@Param() _params: IntIdParamDto, @Query() _query: DiscardDraftQueryDto): never {
    throw createNotImplementedException();
  }

  @Patch(':id/featured')
  @AdminMutationApi()
  @ApiOperation({ summary: '추천 글 설정·해제 (작업본과 무관하게 공개본에 바로 반영)' })
  @ApiOkResponse({ type: AdminPostDetailDto })
  @ApiConflictOneOf(ERROR_CODES.VERSION_CONFLICT, PostConflictErrorDto)
  setFeatured(@Param() _params: IntIdParamDto, @Body() _body: SetFeaturedDto): never {
    throw createNotImplementedException();
  }

  @Post(':id/slug')
  @HttpCode(HttpStatus.OK)
  @AdminMutationApi()
  @ApiOperation({ summary: 'slug 변경 (이전 slug는 redirect용으로 보존)' })
  @ApiOkResponse({ type: AdminPostDetailDto })
  @ApiConflictOneOf(
    `${ERROR_CODES.VERSION_CONFLICT} · ${ERROR_CODES.SLUG_RESERVED}`,
    PostConflictErrorDto,
    SlugReservedErrorDto,
  )
  changeSlug(@Param() _params: IntIdParamDto, @Body() _body: ChangeSlugDto): never {
    throw createNotImplementedException();
  }

  @Post(':id/schedule')
  @HttpCode(HttpStatus.OK)
  @AdminMutationApi()
  @ApiOperation({ summary: '예약 시각 변경 (예약 상태인 글만)' })
  @ApiOkResponse({ type: AdminPostDetailDto })
  @ApiConflictOneOf(
    `${ERROR_CODES.VERSION_CONFLICT} · ${ERROR_CODES.POST_NOT_SCHEDULED}`,
    PostConflictErrorDto,
  )
  changeSchedule(@Param() _params: IntIdParamDto, @Body() _body: ChangeScheduleDto): never {
    throw createNotImplementedException();
  }
}
