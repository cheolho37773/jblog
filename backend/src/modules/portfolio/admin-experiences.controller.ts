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
import { AdminExperiencesService } from './admin-experiences.service';
import { ApiNotFoundCode } from './portfolio-api.decorators';

// 관리자 경력 API (백엔드 §4.4·§5.1-e). 규칙·잠금·캐시 이벤트는 모두 Service가 맡는다.
@ApiTags('admin-portfolio')
@AdminApi()
@Controller('admin/experiences')
export class AdminExperiencesController {
  constructor(private readonly experiences: AdminExperiencesService) {}

  @Get()
  @ApiOperation({ summary: '경력 목록 (공개와 같은 순서)' })
  @ApiOkResponse({ type: [AdminExperienceDto] })
  list(): Promise<AdminExperienceDto[]> {
    return this.experiences.list();
  }

  @Post()
  @AdminMutationApi()
  @ApiOperation({ summary: '경력 생성 (맨 뒤에 추가)' })
  @ApiCreatedResponse({ type: AdminExperienceDto })
  create(@Body() body: CreateExperienceDto): Promise<AdminExperienceDto> {
    return this.experiences.create(body);
  }

  // `order`가 `:id`로 해석돼 id 검증(400)에 걸리지 않도록 `:id`보다 먼저 선언한다.
  @Patch('order')
  @AdminMutationApi()
  @ApiOperation({ summary: '경력 순서 변경 (모든 id를 원하는 순서로)' })
  @ApiOkResponse({ type: [AdminExperienceDto] })
  @ApiConflictOneOf(ERROR_CODES.EXPERIENCE_ORDER_OUTDATED, ExperienceOrderOutdatedErrorDto)
  reorder(@Body() body: ReorderIdsDto): Promise<AdminExperienceDto[]> {
    return this.experiences.reorder(body);
  }

  @Patch(':id')
  @AdminMutationApi()
  @ApiOperation({ summary: '경력 수정 (보낸 필드만)' })
  @ApiOkResponse({ type: AdminExperienceDto })
  @ApiNotFoundCode(ERROR_CODES.EXPERIENCE_NOT_FOUND)
  update(
    @Param() params: IntIdParamDto,
    @Body() body: UpdateExperienceDto,
  ): Promise<AdminExperienceDto> {
    return this.experiences.update(params.id, body);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @AdminMutationApi()
  @ApiOperation({ summary: '경력 삭제' })
  @ApiNoContentResponse()
  @ApiNotFoundCode(ERROR_CODES.EXPERIENCE_NOT_FOUND)
  remove(@Param() params: IntIdParamDto): Promise<void> {
    return this.experiences.remove(params.id);
  }
}
