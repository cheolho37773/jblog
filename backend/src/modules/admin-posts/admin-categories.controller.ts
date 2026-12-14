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
import { AdminCategoriesService } from './admin-categories.service';
import {
  CreateCategoryDto,
  DeleteCategoryQueryDto,
  ReorderCategoriesDto,
  UpdateCategoryDto,
} from './dto/admin-category-requests.dto';
import { AdminCategoryDto } from './dto/admin-post-response.dto';
import {
  CategoryOrderOutdatedErrorDto,
  CategoryPostCountsErrorDto,
} from './dto/category-conflict-error.dto';

const ApiCategoryNotFound = (): MethodDecorator =>
  ApiNotFoundResponse({ description: ERROR_CODES.CATEGORY_NOT_FOUND, type: ErrorResponseDto });

const ApiCategoryNameOrSlugTaken = (): MethodDecorator =>
  ApiConflictOneOf(
    `${ERROR_CODES.CATEGORY_NAME_TAKEN} · ${ERROR_CODES.CATEGORY_SLUG_TAKEN}`,
    ErrorResponseDto,
  );

// 관리자 카테고리 API (백엔드 §4.4·§5.1-b). 규칙·잠금·캐시 이벤트는 모두 Service가 맡는다.
@ApiTags('admin-posts')
@AdminApi()
@Controller('admin/categories')
export class AdminCategoriesController {
  constructor(private readonly categories: AdminCategoriesService) {}

  @Get()
  @ApiOperation({ summary: '카테고리 목록 (비활성 포함, sortOrder·id 순, 글 수 포함)' })
  @ApiOkResponse({ type: [AdminCategoryDto] })
  list(): Promise<AdminCategoryDto[]> {
    return this.categories.list();
  }

  @Post()
  @AdminMutationApi()
  @ApiOperation({ summary: '카테고리 생성 (맨 뒤에 추가)' })
  @ApiCreatedResponse({ type: AdminCategoryDto })
  @ApiCategoryNameOrSlugTaken()
  create(@Body() body: CreateCategoryDto): Promise<AdminCategoryDto> {
    return this.categories.create(body);
  }

  // `order`가 `:id`로 해석돼 id 검증(400)에 걸리지 않도록 `:id`보다 먼저 선언한다.
  @Patch('order')
  @AdminMutationApi()
  @ApiOperation({ summary: '카테고리 순서 변경 (모든 id를 원하는 순서로)' })
  @ApiOkResponse({ type: [AdminCategoryDto] })
  @ApiConflictOneOf(ERROR_CODES.CATEGORY_ORDER_OUTDATED, CategoryOrderOutdatedErrorDto)
  reorder(@Body() body: ReorderCategoriesDto): Promise<AdminCategoryDto[]> {
    return this.categories.reorder(body);
  }

  @Patch(':id')
  @AdminMutationApi()
  @ApiOperation({ summary: '카테고리 수정 (보낸 필드만, 활성 토글 포함)' })
  @ApiOkResponse({ type: AdminCategoryDto })
  @ApiCategoryNameOrSlugTaken()
  @ApiCategoryNotFound()
  update(
    @Param() params: IntIdParamDto,
    @Body() body: UpdateCategoryDto,
  ): Promise<AdminCategoryDto> {
    return this.categories.update(params.id, body);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @AdminMutationApi()
  @ApiOperation({ summary: '카테고리 삭제 (이 카테고리를 쓰는 글은 postAction대로 처리)' })
  @ApiNoContentResponse()
  @ApiConflictOneOf(
    `${ERROR_CODES.CATEGORY_HAS_POSTS} · ${ERROR_CODES.CATEGORY_POSTS_CHANGED}`,
    CategoryPostCountsErrorDto,
  )
  @ApiCategoryNotFound()
  remove(@Param() params: IntIdParamDto, @Query() query: DeleteCategoryQueryDto): Promise<void> {
    return this.categories.remove(params.id, query);
  }
}
