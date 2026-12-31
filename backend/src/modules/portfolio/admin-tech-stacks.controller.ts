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
import { TechStackOrderOutdatedErrorDto } from './dto/portfolio-conflict-error.dto';
import { AdminTechStacksQueryDto } from './dto/portfolio-query.dto';
import {
  CreateTechStackDto,
  TechStackOrderDto,
  UpdateTechStackDto,
} from './dto/portfolio-request.dto';
import { AdminTechStackDto } from './dto/portfolio-response.dto';
import { AdminTechStacksService } from './admin-tech-stacks.service';
import { ApiNotFoundCode } from './portfolio-api.decorators';

const ApiTechStackNameOrSlugTaken = (): MethodDecorator =>
  ApiConflictOneOf(
    `${ERROR_CODES.TECH_STACK_NAME_TAKEN} · ${ERROR_CODES.TECH_STACK_SLUG_TAKEN}`,
    ErrorResponseDto,
  );

// 관리자 기술스택 API (백엔드 §4.4·§5.1-e). 규칙·잠금·캐시 이벤트는 모두 Service가 맡는다.
@ApiTags('admin-portfolio')
@AdminApi()
@Controller('admin/tech-stacks')
export class AdminTechStacksController {
  constructor(private readonly techStacks: AdminTechStacksService) {}

  @Get()
  @ApiOperation({
    summary:
      '기술스택 목록 (?scope 목록만, 생략하면 ABOUT. sortOrder·id 순, 연결된 프로젝트 수 포함)',
  })
  @ApiOkResponse({ type: [AdminTechStackDto] })
  list(@Query() query: AdminTechStacksQueryDto): Promise<AdminTechStackDto[]> {
    return this.techStacks.list(query.scope);
  }

  @Post()
  @AdminMutationApi()
  @ApiOperation({ summary: '기술스택 생성 (맨 뒤에 추가)' })
  @ApiCreatedResponse({ type: AdminTechStackDto })
  @ApiTechStackNameOrSlugTaken()
  create(@Body() body: CreateTechStackDto): Promise<AdminTechStackDto> {
    return this.techStacks.create(body);
  }

  // `order`가 `:id`로 해석돼 id 검증(400)에 걸리지 않도록 `:id`보다 먼저 선언한다.
  @Patch('order')
  @AdminMutationApi()
  @ApiOperation({ summary: '기술스택 순서 변경 (그 목록의 모든 id를 원하는 순서로)' })
  @ApiOkResponse({ type: [AdminTechStackDto] })
  @ApiConflictOneOf(ERROR_CODES.TECH_STACK_ORDER_OUTDATED, TechStackOrderOutdatedErrorDto)
  reorder(@Body() body: TechStackOrderDto): Promise<AdminTechStackDto[]> {
    return this.techStacks.reorder(body);
  }

  @Patch(':id')
  @AdminMutationApi()
  @ApiOperation({ summary: '기술스택 수정 (보낸 필드만)' })
  @ApiOkResponse({ type: AdminTechStackDto })
  @ApiTechStackNameOrSlugTaken()
  @ApiNotFoundCode(ERROR_CODES.TECH_STACK_NOT_FOUND)
  update(
    @Param() params: IntIdParamDto,
    @Body() body: UpdateTechStackDto,
  ): Promise<AdminTechStackDto> {
    return this.techStacks.update(params.id, body);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @AdminMutationApi()
  @ApiOperation({ summary: '기술스택 삭제 (프로젝트 연결도 함께 지워진다)' })
  @ApiNoContentResponse()
  @ApiNotFoundCode(ERROR_CODES.TECH_STACK_NOT_FOUND)
  remove(@Param() params: IntIdParamDto): Promise<void> {
    return this.techStacks.remove(params.id);
  }
}
