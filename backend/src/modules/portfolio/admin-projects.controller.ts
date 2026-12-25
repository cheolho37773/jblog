/* eslint-disable @typescript-eslint/no-unused-vars -- 501 핸들러라 매개변수를 쓰지 않는다. 요청 검증(DTO)만 먼저 동작시키려고 선언했고, M4-02·M4-03이 구현하며 이 줄을 지운다 */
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
import { createNotImplementedException } from '../../common/errors/not-implemented';
import {
  AdminApi,
  AdminMutationApi,
  ApiConflictOneOf,
} from '../../common/http/admin-api.decorators';
import { ProjectOrderOutdatedErrorDto } from './dto/portfolio-conflict-error.dto';
import { CreateProjectDto, ReorderIdsDto, UpdateProjectDto } from './dto/portfolio-request.dto';
import { AdminProjectDto, AdminProjectListItemDto } from './dto/portfolio-response.dto';
import { ApiNotFoundCode, ApiUnprocessableCode } from './portfolio-api.decorators';

const ApiProjectSlugTaken = (): MethodDecorator =>
  ApiConflictOneOf(ERROR_CODES.PROJECT_SLUG_TAKEN, ErrorResponseDto);

// 관리자 프로젝트 API (백엔드 §4.4·§5.1-e). 동작은 M4-03에서 구현하므로 지금은 가드·검증 뒤 501이다.
@ApiTags('admin-portfolio')
@AdminApi()
@Controller('admin/projects')
export class AdminProjectsController {
  @Get()
  @ApiOperation({ summary: '프로젝트 목록 (비공개 포함, sortOrder·id 순)' })
  @ApiOkResponse({ type: [AdminProjectListItemDto] })
  list(): Promise<AdminProjectListItemDto[]> {
    throw createNotImplementedException();
  }

  @Post()
  @AdminMutationApi()
  @ApiOperation({ summary: '프로젝트 생성 (맨 뒤에 추가)' })
  @ApiCreatedResponse({ type: AdminProjectDto })
  @ApiProjectSlugTaken()
  @ApiUnprocessableCode(ERROR_CODES.THUMBNAIL_REQUIRED)
  create(@Body() _body: CreateProjectDto): Promise<AdminProjectDto> {
    throw createNotImplementedException();
  }

  // `order`가 `:id`로 해석돼 id 검증(400)에 걸리지 않도록 `:id`보다 먼저 선언한다.
  @Patch('order')
  @AdminMutationApi()
  @ApiOperation({ summary: '프로젝트 순서 변경 (모든 id를 원하는 순서로)' })
  @ApiOkResponse({ type: [AdminProjectListItemDto] })
  @ApiConflictOneOf(ERROR_CODES.PROJECT_ORDER_OUTDATED, ProjectOrderOutdatedErrorDto)
  reorder(@Body() _body: ReorderIdsDto): Promise<AdminProjectListItemDto[]> {
    throw createNotImplementedException();
  }

  @Get(':id')
  @ApiOperation({ summary: '프로젝트 상세 (원문·기술스택 포함)' })
  @ApiOkResponse({ type: AdminProjectDto })
  @ApiNotFoundCode(ERROR_CODES.PROJECT_NOT_FOUND)
  detail(@Param() _params: IntIdParamDto): Promise<AdminProjectDto> {
    throw createNotImplementedException();
  }

  @Patch(':id')
  @AdminMutationApi()
  @ApiOperation({ summary: '프로젝트 수정 (보낸 필드만, techStackIds를 보내면 연결 전체 교체)' })
  @ApiOkResponse({ type: AdminProjectDto })
  @ApiProjectSlugTaken()
  @ApiUnprocessableCode(ERROR_CODES.THUMBNAIL_REQUIRED)
  @ApiNotFoundCode(ERROR_CODES.PROJECT_NOT_FOUND)
  update(
    @Param() _params: IntIdParamDto,
    @Body() _body: UpdateProjectDto,
  ): Promise<AdminProjectDto> {
    throw createNotImplementedException();
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @AdminMutationApi()
  @ApiOperation({ summary: '프로젝트 삭제' })
  @ApiNoContentResponse()
  @ApiNotFoundCode(ERROR_CODES.PROJECT_NOT_FOUND)
  remove(@Param() _params: IntIdParamDto): Promise<void> {
    throw createNotImplementedException();
  }
}
