import { ApiProperty } from '@nestjs/swagger';
import { IsIn } from 'class-validator';
import { TechStackScope } from '../../../generated/prisma/client';
import { UrlField } from './portfolio-field-decorators';

// 포트폴리오 공개·관리자 응답 DTO (백엔드 §4.2·§4.4·§5.1-e, M4-01 계약 3·5절).
// 응답의 모든 필드는 필수다. 비울 수 있는 값은 빼지 않고 null로 준다(C3).

export const SOCIAL_LINK_TYPES = ['github', 'linkedin', 'x', 'youtube', 'website'] as const;
export type SocialLinkType = (typeof SOCIAL_LINK_TYPES)[number];

const NULLABLE_TEXT = { type: String, nullable: true } as const;
const DATE = { type: String, format: 'date' } as const;
const NULLABLE_DATE = { ...DATE, nullable: true } as const;
const DATE_TIME = { type: String, format: 'date-time' } as const;
const ID = { type: 'integer' } as const;

// 요청(UpdateProfileDto.socialLinks)과 응답이 같은 형식이라 검증 데코레이터도 여기에 함께 둔다.
export class SocialLinkDto {
  // enumName을 주지 않아 OpenAPI에 인라인 enum으로 나간다(생성 타입이 문자열 합집합이 된다).
  @ApiProperty({ enum: SOCIAL_LINK_TYPES })
  @IsIn(SOCIAL_LINK_TYPES)
  type!: SocialLinkType;

  @UrlField('link', { example: 'https://github.com/example' })
  url!: string;
}

export class ProfileDto {
  @ApiProperty({ example: '홍길동' })
  name!: string;

  @ApiProperty({ example: 'Backend Developer' })
  title!: string;

  @ApiProperty({ description: '`**강조**`와 줄바꿈을 쓸 수 있다' })
  headline!: string;

  @ApiProperty()
  intro!: string;

  @ApiProperty()
  bio!: string;

  @ApiProperty(NULLABLE_TEXT)
  avatarUrl!: string | null;

  @ApiProperty(NULLABLE_TEXT)
  resumeUrl!: string | null;

  @ApiProperty({ example: 'dev@example.com' })
  email!: string;

  @ApiProperty({ type: [SocialLinkDto] })
  socialLinks!: SocialLinkDto[];
}

export class AdminProfileDto extends ProfileDto {
  @ApiProperty(DATE_TIME)
  updatedAt!: string;
}

export class TechStackDto {
  @ApiProperty({ example: 'TypeScript' })
  name!: string;

  @ApiProperty({ example: 'typescript' })
  slug!: string;

  @ApiProperty({ description: 'simple-icons slug', example: 'typescript' })
  iconKey!: string;

  @ApiProperty({ ...NULLABLE_TEXT, description: 'Language / Framework / DB / Infra 같은 묶음' })
  category!: string | null;
}

export class ExperienceDto {
  @ApiProperty(ID)
  id!: number;

  @ApiProperty()
  company!: string;

  @ApiProperty()
  role!: string;

  @ApiProperty(NULLABLE_TEXT)
  logoUrl!: string | null;

  @ApiProperty(DATE)
  startedOn!: string;

  @ApiProperty({ ...NULLABLE_DATE, description: 'null이면 현재 진행 중(Present)' })
  endedOn!: string | null;

  @ApiProperty()
  description!: string;
}

// 프로젝트 응답 안의 기술은 이 프로젝트에서 관리자가 고른 순서(ProjectTechStack.sortOrder)로 준다.
export class ProjectTechStackDto {
  @ApiProperty()
  name!: string;

  @ApiProperty()
  slug!: string;

  @ApiProperty()
  iconKey!: string;
}

export class ProjectSummaryDto {
  @ApiProperty()
  slug!: string;

  @ApiProperty()
  title!: string;

  @ApiProperty({ description: '카드용 한 줄 설명(최대 60자)' })
  summary!: string;

  @ApiProperty({ description: '공개 프로젝트는 항상 썸네일이 있다' })
  thumbnailUrl!: string;

  @ApiProperty(NULLABLE_TEXT)
  role!: string | null;

  @ApiProperty(NULLABLE_DATE)
  startedOn!: string | null;

  @ApiProperty({ ...NULLABLE_DATE, description: 'null이면 진행 중' })
  endedOn!: string | null;

  @ApiProperty()
  isFeatured!: boolean;

  @ApiProperty({
    type: [ProjectTechStackDto],
    description: '목록(카드)에서는 고른 순서의 앞 3개까지, 상세에서는 전부',
  })
  techStacks!: ProjectTechStackDto[];
}

export class ProjectDetailDto extends ProjectSummaryDto {
  @ApiProperty(NULLABLE_TEXT)
  githubUrl!: string | null;

  @ApiProperty(NULLABLE_TEXT)
  demoUrl!: string | null;

  @ApiProperty(DATE_TIME)
  updatedAt!: string;
}

// 원문(contentMd)은 공개 API에 넣지 않는다. 내부 API만 준다(백엔드 §4.5).
export class InternalProjectDetailDto extends ProjectDetailDto {
  @ApiProperty(NULLABLE_TEXT)
  contentMd!: string | null;
}

export class InternalProjectDto {
  @ApiProperty({ type: InternalProjectDetailDto })
  project!: InternalProjectDetailDto;
}

export class AdminProjectListItemDto {
  @ApiProperty(ID)
  id!: number;

  @ApiProperty()
  slug!: string;

  @ApiProperty()
  title!: string;

  @ApiProperty()
  summary!: string;

  @ApiProperty(NULLABLE_TEXT)
  thumbnailUrl!: string | null;

  @ApiProperty()
  isPublished!: boolean;

  @ApiProperty()
  isFeatured!: boolean;

  @ApiProperty({ ...ID, description: '목록 순서(작을수록 앞)' })
  sortOrder!: number;

  @ApiProperty(DATE_TIME)
  updatedAt!: string;
}

export class AdminProjectTechStackDto extends ProjectTechStackDto {
  @ApiProperty(ID)
  id!: number;
}

export class AdminProjectDto extends AdminProjectListItemDto {
  @ApiProperty(NULLABLE_TEXT)
  contentMd!: string | null;

  @ApiProperty(NULLABLE_TEXT)
  role!: string | null;

  @ApiProperty(NULLABLE_DATE)
  startedOn!: string | null;

  @ApiProperty(NULLABLE_DATE)
  endedOn!: string | null;

  @ApiProperty(NULLABLE_TEXT)
  githubUrl!: string | null;

  @ApiProperty(NULLABLE_TEXT)
  demoUrl!: string | null;

  @ApiProperty({ type: [AdminProjectTechStackDto], description: '관리자가 고른 순서' })
  techStacks!: AdminProjectTechStackDto[];
}

export class AdminExperienceDto extends ExperienceDto {
  @ApiProperty({ ...ID, description: '목록 순서(작을수록 앞)' })
  sortOrder!: number;
}

export class AdminTechStackDto extends TechStackDto {
  @ApiProperty(ID)
  id!: number;

  @ApiProperty({ enum: TechStackScope })
  scope!: TechStackScope;

  @ApiProperty({ description: '홈의 "EXPERIENCE WITH"에 보일지' })
  showOnHome!: boolean;

  @ApiProperty({ ...ID, description: '목록 순서(작을수록 앞)' })
  sortOrder!: number;

  @ApiProperty({ ...ID, description: '연결된 프로젝트 수(공개 여부와 무관)' })
  projectCount!: number;
}
