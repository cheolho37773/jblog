/* eslint-disable @typescript-eslint/no-unused-vars -- 501 핸들러라 매개변수를 쓰지 않는다. 요청 검증(DTO)만 먼저 동작시키려고 선언했고, M4-02·M4-03이 구현하며 이 줄을 지운다 */
import { Controller, Get, Header, Param, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { Public } from '../../common/auth/auth-method.decorators';
import { ERROR_CODES } from '../../common/errors/error-codes';
import { createNotImplementedException } from '../../common/errors/not-implemented';
import { CACHE_CONTROL_PUBLIC } from '../../common/http/cache-control';
import { PublicProjectsQueryDto, PublicTechStacksQueryDto } from './dto/portfolio-query.dto';
import {
  ExperienceDto,
  ProfileDto,
  ProjectDetailDto,
  ProjectSummaryDto,
  TechStackDto,
} from './dto/portfolio-response.dto';
import { ApiNotFoundCode } from './portfolio-api.decorators';

// 공개 포트폴리오 조회 (백엔드 §4.4·§5.1-e). 동작은 M4-02에서 구현하므로 지금은 모두 501이다.
@ApiTags('portfolio')
@Controller()
@Public()
export class PortfolioController {
  @Get('profile')
  @Header('Cache-Control', CACHE_CONTROL_PUBLIC)
  @ApiOperation({ summary: '프로필 (행이 없으면 404 PROFILE_NOT_FOUND)' })
  @ApiOkResponse({ type: ProfileDto })
  @ApiNotFoundCode(ERROR_CODES.PROFILE_NOT_FOUND)
  profile(): Promise<ProfileDto> {
    throw createNotImplementedException();
  }

  @Get('tech-stacks')
  @Header('Cache-Control', CACHE_CONTROL_PUBLIC)
  @ApiOperation({ summary: '기술스택 목록 (sortOrder·id 순, 없으면 빈 배열)' })
  @ApiOkResponse({ type: [TechStackDto] })
  techStacks(@Query() _query: PublicTechStacksQueryDto): Promise<TechStackDto[]> {
    throw createNotImplementedException();
  }

  @Get('experiences')
  @Header('Cache-Control', CACHE_CONTROL_PUBLIC)
  @ApiOperation({ summary: '경력 목록 (sortOrder, startedOn 내림차순, id 순, 없으면 빈 배열)' })
  @ApiOkResponse({ type: [ExperienceDto] })
  experiences(): Promise<ExperienceDto[]> {
    throw createNotImplementedException();
  }

  @Get('projects')
  @Header('Cache-Control', CACHE_CONTROL_PUBLIC)
  @ApiOperation({ summary: '공개 프로젝트 목록 (sortOrder·id 순, 기술스택은 앞 3개까지)' })
  @ApiOkResponse({ type: [ProjectSummaryDto] })
  projects(@Query() _query: PublicProjectsQueryDto): Promise<ProjectSummaryDto[]> {
    throw createNotImplementedException();
  }

  @Get('projects/:slug')
  @Header('Cache-Control', CACHE_CONTROL_PUBLIC)
  @ApiOperation({ summary: '공개 프로젝트 상세 (메타만, 원문 없음)' })
  @ApiParam({ name: 'slug', type: String })
  @ApiOkResponse({ type: ProjectDetailDto })
  @ApiNotFoundCode(ERROR_CODES.PROJECT_NOT_FOUND)
  project(@Param('slug') _slug: string): Promise<ProjectDetailDto> {
    throw createNotImplementedException();
  }
}
