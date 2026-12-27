import { Controller, Get, Header, Param, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { Public } from '../../common/auth/auth-method.decorators';
import { ERROR_CODES } from '../../common/errors/error-codes';
import { CACHE_CONTROL_PUBLIC } from '../../common/http/cache-control';
import { PortfolioPublicService } from './portfolio-public.service';
import { PublicProjectsQueryDto, PublicTechStacksQueryDto } from './dto/portfolio-query.dto';
import {
  ExperienceDto,
  ProfileDto,
  ProjectDetailDto,
  ProjectSummaryDto,
  TechStackDto,
} from './dto/portfolio-response.dto';
import { ApiNotFoundCode } from './portfolio-api.decorators';
import { ProjectsPublicService } from './projects-public.service';

// 공개 포트폴리오 조회 (백엔드 §4.4·§5.1-e).
@ApiTags('portfolio')
@Controller()
@Public()
export class PortfolioController {
  constructor(
    private readonly portfolio: PortfolioPublicService,
    private readonly publicProjects: ProjectsPublicService,
  ) {}

  @Get('profile')
  @Header('Cache-Control', CACHE_CONTROL_PUBLIC)
  @ApiOperation({ summary: '프로필 (행이 없으면 404 PROFILE_NOT_FOUND)' })
  @ApiOkResponse({ type: ProfileDto })
  @ApiNotFoundCode(ERROR_CODES.PROFILE_NOT_FOUND)
  profile(): Promise<ProfileDto> {
    return this.portfolio.getProfile();
  }

  @Get('tech-stacks')
  @Header('Cache-Control', CACHE_CONTROL_PUBLIC)
  @ApiOperation({ summary: '기술스택 목록 (sortOrder·id 순, 없으면 빈 배열)' })
  @ApiOkResponse({ type: [TechStackDto] })
  techStacks(@Query() query: PublicTechStacksQueryDto): Promise<TechStackDto[]> {
    return this.portfolio.listTechStacks(query.home, query.scope);
  }

  @Get('experiences')
  @Header('Cache-Control', CACHE_CONTROL_PUBLIC)
  @ApiOperation({ summary: '경력 목록 (sortOrder, startedOn 내림차순, id 순, 없으면 빈 배열)' })
  @ApiOkResponse({ type: [ExperienceDto] })
  experiences(): Promise<ExperienceDto[]> {
    return this.portfolio.listExperiences();
  }

  @Get('projects')
  @Header('Cache-Control', CACHE_CONTROL_PUBLIC)
  @ApiOperation({ summary: '공개 프로젝트 목록 (sortOrder·id 순, 기술스택은 앞 3개까지)' })
  @ApiOkResponse({ type: [ProjectSummaryDto] })
  projects(@Query() query: PublicProjectsQueryDto): Promise<ProjectSummaryDto[]> {
    return this.publicProjects.list(query);
  }

  @Get('projects/:slug')
  @Header('Cache-Control', CACHE_CONTROL_PUBLIC)
  @ApiOperation({ summary: '공개 프로젝트 상세 (메타만, 원문 없음)' })
  @ApiParam({ name: 'slug', type: String })
  @ApiOkResponse({ type: ProjectDetailDto })
  @ApiNotFoundCode(ERROR_CODES.PROJECT_NOT_FOUND)
  project(@Param('slug') slug: string): Promise<ProjectDetailDto> {
    return this.publicProjects.getDetail(slug);
  }
}
