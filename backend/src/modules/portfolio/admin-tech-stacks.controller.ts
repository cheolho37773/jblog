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
import { TechStackOrderOutdatedErrorDto } from './dto/portfolio-conflict-error.dto';
import { CreateTechStackDto, ReorderIdsDto, UpdateTechStackDto } from './dto/portfolio-request.dto';
import { AdminTechStackDto } from './dto/portfolio-response.dto';
import { ApiNotFoundCode } from './portfolio-api.decorators';

const ApiTechStackNameOrSlugTaken = (): MethodDecorator =>
  ApiConflictOneOf(
    `${ERROR_CODES.TECH_STACK_NAME_TAKEN} · ${ERROR_CODES.TECH_STACK_SLUG_TAKEN}`,
    ErrorResponseDto,
  );

// 관리자 기술스택 API (백엔드 §4.4·§5.1-e). 동작은 M4-03에서 구현하므로 지금은 가드·검증 뒤 501이다.
@ApiTags('admin-portfolio')
@AdminApi()
@Controller('admin/tech-stacks')
export class AdminTechStacksController {
  @Get()
  @ApiOperation({ summary: '기술스택 목록 (sortOrder·id 순, 연결된 프로젝트 수 포함)' })
  @ApiOkResponse({ type: [AdminTechStackDto] })
  list(): Promise<AdminTechStackDto[]> {
    throw createNotImplementedException();
  }

  @Post()
  @AdminMutationApi()
  @ApiOperation({ summary: '기술스택 생성 (맨 뒤에 추가)' })
  @ApiCreatedResponse({ type: AdminTechStackDto })
  @ApiTechStackNameOrSlugTaken()
  create(@Body() _body: CreateTechStackDto): Promise<AdminTechStackDto> {
    throw createNotImplementedException();
  }

  // `order`가 `:id`로 해석돼 id 검증(400)에 걸리지 않도록 `:id`보다 먼저 선언한다.
  @Patch('order')
  @AdminMutationApi()
  @ApiOperation({ summary: '기술스택 순서 변경 (모든 id를 원하는 순서로)' })
  @ApiOkResponse({ type: [AdminTechStackDto] })
  @ApiConflictOneOf(ERROR_CODES.TECH_STACK_ORDER_OUTDATED, TechStackOrderOutdatedErrorDto)
  reorder(@Body() _body: ReorderIdsDto): Promise<AdminTechStackDto[]> {
    throw createNotImplementedException();
  }

  @Patch(':id')
  @AdminMutationApi()
  @ApiOperation({ summary: '기술스택 수정 (보낸 필드만)' })
  @ApiOkResponse({ type: AdminTechStackDto })
  @ApiTechStackNameOrSlugTaken()
  @ApiNotFoundCode(ERROR_CODES.TECH_STACK_NOT_FOUND)
  update(
    @Param() _params: IntIdParamDto,
    @Body() _body: UpdateTechStackDto,
  ): Promise<AdminTechStackDto> {
    throw createNotImplementedException();
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @AdminMutationApi()
  @ApiOperation({ summary: '기술스택 삭제 (프로젝트 연결도 함께 지워진다)' })
  @ApiNoContentResponse()
  @ApiNotFoundCode(ERROR_CODES.TECH_STACK_NOT_FOUND)
  remove(@Param() _params: IntIdParamDto): Promise<void> {
    throw createNotImplementedException();
  }
}
