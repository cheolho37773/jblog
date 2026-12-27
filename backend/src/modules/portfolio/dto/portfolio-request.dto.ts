import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsEmail,
  IsEnum,
  IsInt,
  IsOptional,
  MaxLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  BooleanField,
  DateField,
  SlugField,
  TextField,
  trimString,
  UrlField,
} from './portfolio-field-decorators';
import { TechStackScope } from '../../../generated/prisma/client';
import { SocialLinkDto } from './portfolio-response.dto';

// 포트폴리오 관리자 요청 DTO (백엔드 §5.1-e, M4-01 계약 5절).
// 수정(PATCH)은 보낸 필드만 바꾼다. null로 비울 수 있는 필드(nullable)와 달리 나머지는 null이면 400이다.

const PROJECT_TITLE_MAX = 200;
const PROJECT_SUMMARY_MAX = 60;
const PROJECT_ROLE_MAX = 100;
const PROJECT_CONTENT_MAX = 200_000;
const PROJECT_TECH_STACKS_MAX = 20;
const EXPERIENCE_TEXT_MAX = 100;
const EXPERIENCE_DESCRIPTION_MAX = 5000;
const TECH_STACK_NAME_MAX = 50;
const TECH_STACK_CATEGORY_MAX = 50;
const ICON_KEY_MAX = 100;
const ICON_KEY_PATTERN = /^[a-z0-9]+$/;
const PROFILE_NAME_MAX = 50;
const PROFILE_TITLE_MAX = 100;
const PROFILE_HEADLINE_MAX = 200;
const PROFILE_INTRO_MAX = 1000;
const PROFILE_BIO_MAX = 5000;
const EMAIL_MAX = 254;
const SOCIAL_LINKS_MAX = 10;

const isSent = (_object: object, value: unknown): boolean => value !== undefined;

// 배열 순서가 곧 카드에 보이는 순서다. 연결 전체를 이 배열로 바꾼다(수정).
function TechStackIdsField(): PropertyDecorator {
  return (target, key) => {
    ApiPropertyOptional({
      type: 'integer',
      isArray: true,
      maxItems: PROJECT_TECH_STACKS_MAX,
      description:
        '프로젝트에 연결할 기술스택 id. 배열 순서 = 카드에 보이는 순서(앞 3개). 중복 불가',
    })(target, key);
    ValidateIf(isSent)(target, key);
    IsArray()(target, key);
    ArrayMaxSize(PROJECT_TECH_STACKS_MAX)(target, key);
    ArrayUnique()(target, key);
    IsInt({ each: true })(target, key);
  };
}

export class CreateProjectDto {
  @TextField({ min: 1, max: PROJECT_TITLE_MAX }, { example: '개인 블로그' })
  title!: string;

  @TextField({ min: 1, max: PROJECT_SUMMARY_MAX }, { description: '카드용 한 줄 설명' })
  summary!: string;

  @SlugField({
    optional: true,
    description:
      '없으면 제목으로 만들고(남는 글자가 없으면 project-<id>), 겹치면 -2, -3을 붙인다. 직접 적은 slug가 겹치면 409 PROJECT_SLUG_TAKEN',
  })
  slug?: string;

  @TextField({ max: PROJECT_CONTENT_MAX }, { nullable: true })
  contentMd?: string | null;

  @UrlField('media', {
    nullable: true,
    description: '공개(isPublished)하려면 필수. 없으면 422 THUMBNAIL_REQUIRED',
  })
  thumbnailUrl?: string | null;

  @TextField({ min: 1, max: PROJECT_ROLE_MAX }, { nullable: true })
  role?: string | null;

  @DateField({ nullable: true })
  startedOn?: string | null;

  @DateField({ nullable: true, notBefore: 'startedOn', description: 'null이면 진행 중' })
  endedOn?: string | null;

  @UrlField('link', { nullable: true })
  githubUrl?: string | null;

  @UrlField('link', { nullable: true })
  demoUrl?: string | null;

  @BooleanField({ optional: true, defaultValue: false })
  isFeatured?: boolean;

  @BooleanField({ optional: true, defaultValue: false })
  isPublished?: boolean;

  @TechStackIdsField()
  techStackIds?: number[];
}

// 모든 필드가 선택이다. title·summary·slug·isFeatured·isPublished·techStackIds는 null로 비울 수 없다.
export class UpdateProjectDto {
  @TextField({ min: 1, max: PROJECT_TITLE_MAX }, { optional: true })
  title?: string;

  @TextField({ min: 1, max: PROJECT_SUMMARY_MAX }, { optional: true })
  summary?: string;

  @SlugField({ optional: true, description: '다른 프로젝트와 겹치면 409 PROJECT_SLUG_TAKEN' })
  slug?: string;

  @TextField({ max: PROJECT_CONTENT_MAX }, { nullable: true })
  contentMd?: string | null;

  @UrlField('media', {
    nullable: true,
    description: '공개 중인 프로젝트를 null로 비우면 422 THUMBNAIL_REQUIRED',
  })
  thumbnailUrl?: string | null;

  @TextField({ min: 1, max: PROJECT_ROLE_MAX }, { nullable: true })
  role?: string | null;

  @DateField({ nullable: true })
  startedOn?: string | null;

  @DateField({ nullable: true, notBefore: 'startedOn' })
  endedOn?: string | null;

  @UrlField('link', { nullable: true })
  githubUrl?: string | null;

  @UrlField('link', { nullable: true })
  demoUrl?: string | null;

  @BooleanField({ optional: true })
  isFeatured?: boolean;

  @BooleanField({ optional: true })
  isPublished?: boolean;

  @TechStackIdsField()
  techStackIds?: number[];
}

export class CreateExperienceDto {
  @TextField({ min: 1, max: EXPERIENCE_TEXT_MAX })
  company!: string;

  @TextField({ min: 1, max: EXPERIENCE_TEXT_MAX })
  role!: string;

  @DateField()
  startedOn!: string;

  @TextField({ min: 1, max: EXPERIENCE_DESCRIPTION_MAX })
  description!: string;

  @UrlField('media', { nullable: true })
  logoUrl?: string | null;

  @DateField({ nullable: true, notBefore: 'startedOn', description: 'null이면 현재(Present)' })
  endedOn?: string | null;
}

// 모든 필드가 선택이다. logoUrl·endedOn만 null로 비울 수 있다.
export class UpdateExperienceDto {
  @TextField({ min: 1, max: EXPERIENCE_TEXT_MAX }, { optional: true })
  company?: string;

  @TextField({ min: 1, max: EXPERIENCE_TEXT_MAX }, { optional: true })
  role?: string;

  @DateField({ optional: true })
  startedOn?: string;

  @TextField({ min: 1, max: EXPERIENCE_DESCRIPTION_MAX }, { optional: true })
  description?: string;

  @UrlField('media', { nullable: true })
  logoUrl?: string | null;

  @DateField({ nullable: true, notBefore: 'startedOn' })
  endedOn?: string | null;
}

// scope: ABOUT(About 화면·Home 로고 줄) 또는 PROJECT(프로젝트의 기술), 없으면 ABOUT.
// OpenAPI에서 인라인 열거형으로 나가게 enumName을 쓰지 않는다(allOf 래핑 방지).

export class CreateTechStackDto {
  @ApiPropertyOptional({ enum: TechStackScope })
  @IsOptional()
  @IsEnum(TechStackScope)
  scope?: TechStackScope;

  @TextField(
    { min: 1, max: TECH_STACK_NAME_MAX },
    { description: '겹치면 409 TECH_STACK_NAME_TAKEN' },
  )
  name!: string;

  @TextField(
    { min: 1, max: ICON_KEY_MAX, pattern: ICON_KEY_PATTERN },
    { description: 'simple-icons slug', example: 'typescript' },
  )
  iconKey!: string;

  @SlugField({
    optional: true,
    description:
      '없으면 이름으로 만들고(남는 글자가 없으면 tech-<id>), 겹치면 -2, -3을 붙인다. 직접 적은 slug가 겹치면 409 TECH_STACK_SLUG_TAKEN',
  })
  slug?: string;

  @TextField({ min: 1, max: TECH_STACK_CATEGORY_MAX }, { nullable: true })
  category?: string | null;

  @BooleanField({
    optional: true,
    description:
      '없으면 ABOUT은 true, PROJECT는 false. PROJECT에 true를 보내면 400 VALIDATION_FAILED',
  })
  showOnHome?: boolean;
}

// 모든 필드가 선택이다. category만 null로 비울 수 있다.
export class UpdateTechStackDto {
  @TextField({ min: 1, max: TECH_STACK_NAME_MAX }, { optional: true })
  name?: string;

  @TextField({ min: 1, max: ICON_KEY_MAX, pattern: ICON_KEY_PATTERN }, { optional: true })
  iconKey?: string;

  @SlugField({ optional: true })
  slug?: string;

  @TextField({ min: 1, max: TECH_STACK_CATEGORY_MAX }, { nullable: true })
  category?: string | null;

  @BooleanField({
    optional: true,
    description: 'PROJECT 기술에 true를 보내면 400 VALIDATION_FAILED',
  })
  showOnHome?: boolean;
}

// 전체 교체(PUT)라 모든 필드가 필수다. 비울 수 있는 두 URL도 생략하지 않고 null로 보낸다.
export class UpdateProfileDto {
  @TextField({ min: 1, max: PROFILE_NAME_MAX })
  name!: string;

  @TextField({ min: 1, max: PROFILE_TITLE_MAX })
  title!: string;

  @TextField(
    { min: 1, max: PROFILE_HEADLINE_MAX },
    { description: '`**강조**`와 줄바꿈을 쓸 수 있다' },
  )
  headline!: string;

  @TextField({ min: 1, max: PROFILE_INTRO_MAX })
  intro!: string;

  @TextField({ min: 1, max: PROFILE_BIO_MAX })
  bio!: string;

  @ApiProperty({ type: String, format: 'email', maxLength: EMAIL_MAX })
  @Transform(trimString)
  @MaxLength(EMAIL_MAX)
  @IsEmail()
  email!: string;

  // 필수지만 값은 null일 수 있다: 생략과 구분하려고 IsOptional을 쓰지 않고 null만 통과시킨다.
  @UrlField('media', { nullable: true, required: true })
  avatarUrl!: string | null;

  @UrlField('media', { nullable: true, required: true })
  resumeUrl!: string | null;

  @ApiProperty({ type: [SocialLinkDto], maxItems: SOCIAL_LINKS_MAX })
  @IsArray()
  @ArrayMaxSize(SOCIAL_LINKS_MAX)
  @ValidateNested({ each: true })
  @Type(() => SocialLinkDto)
  socialLinks!: SocialLinkDto[];
}

export class ReorderIdsDto {
  @ApiProperty({
    type: 'integer',
    isArray: true,
    description: '모든 id를 원하는 순서로 한 번씩. 서버의 집합과 다르면 409 *_ORDER_OUTDATED',
  })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @IsInt({ each: true })
  ids!: number[];
}

// 기술스택의 순서 변경은 목록(scope) 안에서만 한다. ids는 그 목록의 모든 기술이어야 한다.
export class TechStackOrderDto extends ReorderIdsDto {
  @ApiPropertyOptional({ enum: TechStackScope })
  @IsOptional()
  @IsEnum(TechStackScope)
  scope?: TechStackScope;
}
