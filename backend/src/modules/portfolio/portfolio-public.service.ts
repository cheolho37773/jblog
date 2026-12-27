import { Injectable } from '@nestjs/common';
import { TechStackScope } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { ExperienceDto, ProfileDto, TechStackDto } from './dto/portfolio-response.dto';
import { profileNotFound } from './portfolio-errors';
import { toExperience, toProfile, toTechStack } from './portfolio-mapper';

// 프로필은 단일 행(id = 1)이다.
const PROFILE_ROW_ID = 1;
// ?home= 은 이 값일 때만 필터가 된다. 그 밖의 값은 필터 없음(400이 아니다, 규약 P2).
const HOME_FILTER_ON = 'true';
// ?scope= 는 이 값일 때만 프로젝트 목록이다. 그 밖의 값·생략은 About 목록이다(400이 아니다).
const PROJECT_SCOPE_PARAM = 'PROJECT';

// 공개 포트폴리오 조회 (백엔드 §4.4·§5.1-e). 관리자용 필드는 매퍼가 처음부터 담지 않는다.
@Injectable()
export class PortfolioPublicService {
  constructor(private readonly prisma: PrismaService) {}

  async getProfile(): Promise<ProfileDto> {
    const row = await this.prisma.profile.findUnique({ where: { id: PROFILE_ROW_ID } });
    if (row === null) throw profileNotFound();
    return toProfile(row);
  }

  async listTechStacks(
    home: string | undefined,
    scope: string | undefined,
  ): Promise<TechStackDto[]> {
    const rows = await this.prisma.techStack.findMany({
      where: {
        scope: scope === PROJECT_SCOPE_PARAM ? TechStackScope.PROJECT : TechStackScope.ABOUT,
        ...(home === HOME_FILTER_ON && { showOnHome: true }),
      },
      orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
    });
    return rows.map(toTechStack);
  }

  async listExperiences(): Promise<ExperienceDto[]> {
    const rows = await this.prisma.experience.findMany({
      orderBy: [{ sortOrder: 'asc' }, { startedOn: 'desc' }, { id: 'asc' }],
    });
    return rows.map(toExperience);
  }
}
