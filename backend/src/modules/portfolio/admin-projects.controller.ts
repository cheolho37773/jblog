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
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiNoContentResponse,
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
import { ProjectOrderOutdatedErrorDto } from './dto/portfolio-conflict-error.dto';
import { CreateProjectDto, ReorderIdsDto, UpdateProjectDto } from './dto/portfolio-request.dto';
import { AdminProjectDto, AdminProjectListItemDto } from './dto/portfolio-response.dto';
import { AdminProjectsService } from './admin-projects.service';
import { ApiNotFoundCode, ApiUnprocessableCode } from './portfolio-api.decorators';

const ApiProjectSlugTaken = (): MethodDecorator =>
  ApiConflictOneOf(ERROR_CODES.PROJECT_SLUG_TAKEN, ErrorResponseDto);

// 관리자 프로젝트 API (백엔드 §4.4·§5.1-e). 규칙·잠금·캐시 이벤트는 모두 Service가 맡는다.
@ApiTags('admin-portfolio')
@AdminApi()
@Controller('admin/projects')
export class AdminProjectsController {
  constructor(private readonly projects: AdminProjectsService) {}

  @Get()
  @ApiOperation({ summary: '프로젝트 목록 (비공개 포함, sortOrder·id 순)' })
  @ApiOkResponse({ type: [AdminProjectListItemDto] })
  list(): Promise<AdminProjectListItemDto[]> {
    return this.projects.list();
  }

  @Post()
  @AdminMutationApi()
  @ApiOperation({ summary: '프로젝트 생성 (맨 뒤에 추가)' })
  @ApiCreatedResponse({ type: AdminProjectDto })
  @ApiProjectSlugTaken()
  @ApiUnprocessableCode(ERROR_CODES.THUMBNAIL_REQUIRED)
  create(@Body() body: CreateProjectDto): Promise<AdminProjectDto> {
    return this.projects.create(body);
  }

  // `order`가 `:id`로 해석돼 id 검증(400)에 걸리지 않도록 `:id`보다 먼저 선언한다.
  @Patch('order')
  @AdminMutationApi()
  @ApiOperation({ summary: '프로젝트 순서 변경 (모든 id를 원하는 순서로)' })
  @ApiOkResponse({ type: [AdminProjectListItemDto] })
  @ApiConflictOneOf(ERROR_CODES.PROJECT_ORDER_OUTDATED, ProjectOrderOutdatedErrorDto)
  reorder(@Body() body: ReorderIdsDto): Promise<AdminProjectListItemDto[]> {
    return this.projects.reorder(body);
  }

  @Get(':id')
  @ApiOperation({ summary: '프로젝트 상세 (원문·기술스택 포함)' })
  @ApiOkResponse({ type: AdminProjectDto })
  @ApiNotFoundCode(ERROR_CODES.PROJECT_NOT_FOUND)
  detail(@Param() params: IntIdParamDto): Promise<AdminProjectDto> {
    return this.projects.detail(params.id);
  }

  @Patch(':id')
  @AdminMutationApi()
  @ApiOperation({ summary: '프로젝트 수정 (보낸 필드만, techStackIds를 보내면 연결 전체 교체)' })
  @ApiOkResponse({ type: AdminProjectDto })
  @ApiProjectSlugTaken()
  @ApiUnprocessableCode(ERROR_CODES.THUMBNAIL_REQUIRED)
  @ApiNotFoundCode(ERROR_CODES.PROJECT_NOT_FOUND)
  update(@Param() params: IntIdParamDto, @Body() body: UpdateProjectDto): Promise<AdminProjectDto> {
    return this.projects.update(params.id, body);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @AdminMutationApi()
  @ApiOperation({ summary: '프로젝트 삭제' })
  @ApiNoContentResponse()
  @ApiNotFoundCode(ERROR_CODES.PROJECT_NOT_FOUND)
  remove(@Param() params: IntIdParamDto): Promise<void> {
    return this.projects.remove(params.id);
  }
}
