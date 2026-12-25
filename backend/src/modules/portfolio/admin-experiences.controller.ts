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
import { createNotImplementedException } from '../../common/errors/not-implemented';
import {
  AdminApi,
  AdminMutationApi,
  ApiConflictOneOf,
} from '../../common/http/admin-api.decorators';
import { ExperienceOrderOutdatedErrorDto } from './dto/portfolio-conflict-error.dto';
import {
  CreateExperienceDto,
  ReorderIdsDto,
  UpdateExperienceDto,
} from './dto/portfolio-request.dto';
import { AdminExperienceDto } from './dto/portfolio-response.dto';
import { ApiNotFoundCode } from './portfolio-api.decorators';

// 관리자 경력 API (백엔드 §4.4·§5.1-e). 동작은 M4-03에서 구현하므로 지금은 가드·검증 뒤 501이다.
@ApiTags('admin-portfolio')
@AdminApi()
@Controller('admin/experiences')
export class AdminExperiencesController {
  @Get()
  @ApiOperation({ summary: '경력 목록 (공개와 같은 순서)' })
  @ApiOkResponse({ type: [AdminExperienceDto] })
  list(): Promise<AdminExperienceDto[]> {
    throw createNotImplementedException();
  }

  @Post()
  @AdminMutationApi()
  @ApiOperation({ summary: '경력 생성 (맨 뒤에 추가)' })
  @ApiCreatedResponse({ type: AdminExperienceDto })
  create(@Body() _body: CreateExperienceDto): Promise<AdminExperienceDto> {
    throw createNotImplementedException();
  }

  // `order`가 `:id`로 해석돼 id 검증(400)에 걸리지 않도록 `:id`보다 먼저 선언한다.
  @Patch('order')
  @AdminMutationApi()
  @ApiOperation({ summary: '경력 순서 변경 (모든 id를 원하는 순서로)' })
  @ApiOkResponse({ type: [AdminExperienceDto] })
  @ApiConflictOneOf(ERROR_CODES.EXPERIENCE_ORDER_OUTDATED, ExperienceOrderOutdatedErrorDto)
  reorder(@Body() _body: ReorderIdsDto): Promise<AdminExperienceDto[]> {
    throw createNotImplementedException();
  }

  @Patch(':id')
  @AdminMutationApi()
  @ApiOperation({ summary: '경력 수정 (보낸 필드만)' })
  @ApiOkResponse({ type: AdminExperienceDto })
  @ApiNotFoundCode(ERROR_CODES.EXPERIENCE_NOT_FOUND)
  update(
    @Param() _params: IntIdParamDto,
    @Body() _body: UpdateExperienceDto,
  ): Promise<AdminExperienceDto> {
    throw createNotImplementedException();
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @AdminMutationApi()
  @ApiOperation({ summary: '경력 삭제' })
  @ApiNoContentResponse()
  @ApiNotFoundCode(ERROR_CODES.EXPERIENCE_NOT_FOUND)
  remove(@Param() _params: IntIdParamDto): Promise<void> {
    throw createNotImplementedException();
  }
}
