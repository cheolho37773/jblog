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
import { AdminPostsService } from './admin-posts.service';
import { PostDraftsService } from './post-drafts.service';
import { PostInstantActionsService } from './post-instant-actions.service';

// 대상 글이 없을 때의 404 (변경 요청 공통, GET /{id}와 같은 형식)
const ApiPostNotFound = (): MethodDecorator =>
  ApiNotFoundResponse({ description: ERROR_CODES.POST_NOT_FOUND, type: ErrorResponseDto });

// 관리자 글 API (백엔드 §4.4·§5.1). 즉시 반영(featured·slug·schedule)은 PostInstantActionsService가 맡는다.
// 상태·필드별 반영 규칙과 버전 검사는 모두 Service에서 한다(M7 MCP가 재사용).
@ApiTags('admin-posts')
@AdminApi()
@Controller('admin/posts')
export class AdminPostsController {
  constructor(
    private readonly posts: AdminPostsService,
    private readonly drafts: PostDraftsService,
    private readonly instant: PostInstantActionsService,
  ) {}

  @Get()
  @ApiOperation({ summary: '글 목록 (상태 필터·제목 검색)' })
  @ApiOkResponse({ type: AdminPostListResponseDto })
  list(@Query() query: AdminPostListQueryDto): Promise<AdminPostListResponseDto> {
    return this.posts.list(query);
  }

  @Get(':id')
  @ApiOperation({ summary: '글 상세 (공개본 + 작업본)' })
  @ApiOkResponse({ type: AdminPostDetailDto })
  @ApiPostNotFound()
  detail(@Param() params: IntIdParamDto): Promise<AdminPostDetailDto> {
    return this.posts.detail(params.id);
  }

  @Post()
  @AdminMutationApi()
  @ApiOperation({ summary: '글 생성 (발행되지 않은 상태로 저장)' })
  @ApiCreatedResponse({ type: AdminPostDetailDto })
  @ApiConflictOneOf(ERROR_CODES.SLUG_RESERVED, SlugReservedErrorDto)
  create(@Body() body: CreatePostDto): Promise<AdminPostDetailDto> {
    return this.posts.create(body);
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
  @ApiPostNotFound()
  update(
    @Param() params: IntIdParamDto,
    @Body() body: UpdateDraftPostDto,
  ): Promise<AdminPostDetailDto> {
    return this.posts.update(params.id, body);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @AdminMutationApi()
  @ApiOperation({ summary: '글 삭제' })
  @ApiNoContentResponse()
  @ApiConflictOneOf(ERROR_CODES.VERSION_CONFLICT, PostConflictErrorDto)
  @ApiPostNotFound()
  remove(@Param() params: IntIdParamDto, @Query() query: DeletePostQueryDto): Promise<void> {
    return this.posts.remove(params.id, query.expectedVersion);
  }

  @Post(':id/publish')
  @HttpCode(HttpStatus.OK)
  @AdminMutationApi()
  @ApiOperation({ summary: '발행 (publishedAt이 미래면 예약)' })
  @ApiOkResponse({ type: AdminPostDetailDto })
  @ApiConflictOneOf(
    `${ERROR_CODES.VERSION_CONFLICT} · ${ERROR_CODES.POST_ALREADY_PUBLISHED}`,
    PostConflictErrorDto,
  )
  @ApiPostNotFound()
  publish(
    @Param() params: IntIdParamDto,
    @Body() body: PublishPostDto,
  ): Promise<AdminPostDetailDto> {
    return this.posts.publish(params.id, body);
  }

  @Post(':id/unpublish')
  @HttpCode(HttpStatus.OK)
  @AdminMutationApi()
  @ApiOperation({ summary: '비공개 전환 (작업본이 있으면 합칠지 버릴지 선택)' })
  @ApiOkResponse({ type: AdminPostDetailDto })
  @ApiConflictOneOf(
    `${ERROR_CODES.VERSION_CONFLICT} · ${ERROR_CODES.DRAFT_EXISTS} · ${ERROR_CODES.DRAFT_REPLACED} · ${ERROR_CODES.DRAFT_BASE_OUTDATED} · ${ERROR_CODES.POST_NOT_PUBLISHED}`,
    PostConflictErrorDto,
  )
  @ApiPostNotFound()
  unpublish(
    @Param() params: IntIdParamDto,
    @Body() body: UnpublishPostDto,
  ): Promise<AdminPostDetailDto> {
    return this.posts.unpublish(params.id, body);
  }

  @Put(':id/draft')
  @AdminMutationApi()
  @ApiOperation({ summary: '발행된 글의 작업본 저장 (최초 생성 또는 재저장)' })
  @ApiOkResponse({ type: AdminPostDetailDto })
  @ApiConflictOneOf(
    `${ERROR_CODES.DRAFT_EXISTS} · ${ERROR_CODES.POST_CHANGED} · ${ERROR_CODES.DRAFT_REPLACED} · ${ERROR_CODES.VERSION_CONFLICT} · ${ERROR_CODES.POST_NOT_PUBLISHED}`,
    PostConflictErrorDto,
  )
  @ApiPostNotFound()
  saveDraft(
    @Param() params: IntIdParamDto,
    @Body() body: SaveDraftDto,
  ): Promise<AdminPostDetailDto> {
    return this.drafts.save(params.id, body);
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
  @ApiPostNotFound()
  publishDraft(
    @Param() params: IntIdParamDto,
    @Body() body: PublishDraftDto,
  ): Promise<AdminPostDetailDto> {
    return this.drafts.publish(params.id, body);
  }

  @Delete(':id/draft')
  @AdminMutationApi()
  @ApiOperation({ summary: '작업본 폐기' })
  @ApiOkResponse({ type: AdminPostDetailDto })
  @ApiConflictOneOf(
    `${ERROR_CODES.DRAFT_REPLACED} · ${ERROR_CODES.VERSION_CONFLICT}`,
    PostConflictErrorDto,
  )
  @ApiPostNotFound()
  discardDraft(
    @Param() params: IntIdParamDto,
    @Query() query: DiscardDraftQueryDto,
  ): Promise<AdminPostDetailDto> {
    return this.drafts.discard(params.id, query);
  }

  @Patch(':id/featured')
  @AdminMutationApi()
  @ApiOperation({ summary: '추천 글 설정·해제 (작업본과 무관하게 공개본에 바로 반영)' })
  @ApiOkResponse({ type: AdminPostDetailDto })
  @ApiConflictOneOf(
    `${ERROR_CODES.VERSION_CONFLICT} · ${ERROR_CODES.POST_NOT_PUBLISHED}`,
    PostConflictErrorDto,
  )
  @ApiPostNotFound()
  setFeatured(
    @Param() params: IntIdParamDto,
    @Body() body: SetFeaturedDto,
  ): Promise<AdminPostDetailDto> {
    return this.instant.setFeatured(params.id, body);
  }

  @Post(':id/slug')
  @HttpCode(HttpStatus.OK)
  @AdminMutationApi()
  @ApiOperation({ summary: 'slug 변경 (이전 slug는 redirect용으로 보존)' })
  @ApiOkResponse({ type: AdminPostDetailDto })
  @ApiConflictOneOf(
    `${ERROR_CODES.VERSION_CONFLICT} · ${ERROR_CODES.SLUG_RESERVED} · ${ERROR_CODES.POST_NOT_PUBLISHED}`,
    PostConflictErrorDto,
    SlugReservedErrorDto,
  )
  @ApiPostNotFound()
  changeSlug(
    @Param() params: IntIdParamDto,
    @Body() body: ChangeSlugDto,
  ): Promise<AdminPostDetailDto> {
    return this.instant.changeSlug(params.id, body);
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
  @ApiPostNotFound()
  changeSchedule(
    @Param() params: IntIdParamDto,
    @Body() body: ChangeScheduleDto,
  ): Promise<AdminPostDetailDto> {
    return this.instant.changeSchedule(params.id, body);
  }
}
