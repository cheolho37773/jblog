import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsInt,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Min,
} from 'class-validator';
import { AdminPageQueryDto } from '../../../common/dto/admin-page-query.dto';
import { ADMIN_POST_LIST_STATUSES, type AdminPostListStatus } from './admin-post-state';
import { PostContentFieldsDto } from './post-content-fields.dto';

// 소문자·숫자·하이픈만 허용 (백엔드 §4.4)
export const SLUG_PATTERN = /^[a-z0-9-]+$/;

const VERSION_PROPERTY = { type: 'integer', minimum: 1 } as const;

export class AdminPostListQueryDto extends AdminPageQueryDto {
  @ApiPropertyOptional({ enum: ADMIN_POST_LIST_STATUSES, default: 'all' })
  @IsOptional()
  @IsIn(ADMIN_POST_LIST_STATUSES)
  status?: AdminPostListStatus;

  @ApiPropertyOptional({ description: '제목 검색어' })
  @IsOptional()
  @IsString()
  q?: string;
}

export class CreatePostDto extends PostContentFieldsDto {
  @ApiPropertyOptional({
    pattern: SLUG_PATTERN.source,
    description: '없으면 title로 만들고, 충돌하면 -2, -3을 붙인다',
  })
  @IsOptional()
  @Matches(SLUG_PATTERN)
  slug?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isFeatured?: boolean;
}

// 한 번도 발행하지 않은 글의 직접 수정. 발행된 글은 409 POST_PUBLISHED_USE_DRAFT.
export class UpdateDraftPostDto extends PartialType(PostContentFieldsDto) {
  @ApiPropertyOptional({ pattern: SLUG_PATTERN.source })
  @IsOptional()
  @Matches(SLUG_PATTERN)
  slug?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isFeatured?: boolean;

  @ApiProperty(VERSION_PROPERTY)
  @IsInt()
  @Min(1)
  expectedVersion!: number;
}

export class DeletePostQueryDto {
  @ApiProperty(VERSION_PROPERTY)
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedVersion!: number;
}

export class PublishPostDto {
  @ApiProperty(VERSION_PROPERTY)
  @IsInt()
  @Min(1)
  expectedVersion!: number;

  @ApiPropertyOptional({ format: 'date-time', description: '미래면 예약 발행, 없으면 지금' })
  @IsOptional()
  @IsDateString()
  publishedAt?: string;
}

// 작업본이 있으면 mergeDraft·draftId·expectedDraftVersion이 필요하다 (백엔드 §5.1, 서비스에서 검사).
export class UnpublishPostDto {
  @ApiProperty(VERSION_PROPERTY)
  @IsInt()
  @Min(1)
  expectedVersion!: number;

  @ApiPropertyOptional({ description: '작업본을 공개본에 합친 뒤 비공개할지' })
  @IsOptional()
  @IsBoolean()
  mergeDraft?: boolean;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  draftId?: string;

  @ApiPropertyOptional(VERSION_PROPERTY)
  @IsOptional()
  @IsInt()
  @Min(1)
  expectedDraftVersion?: number;

  @ApiPropertyOptional({ description: '작업본의 기준이 오래돼도 덮어쓴다는 확인' })
  @IsOptional()
  @IsBoolean()
  force?: boolean;

  @ApiPropertyOptional({ ...VERSION_PROPERTY, description: 'force 확인 시점에 본 공개본 version' })
  @IsOptional()
  @IsInt()
  @Min(1)
  confirmedPostVersion?: number;
}

// 최초 저장은 expectedPostVersion, 재저장은 draftId + expectedVersion을 보낸다.
export class SaveDraftDto extends PostContentFieldsDto {
  @ApiPropertyOptional({ ...VERSION_PROPERTY, description: '최초 생성: 공개본 version' })
  @IsOptional()
  @IsInt()
  @Min(1)
  expectedPostVersion?: number;

  @ApiPropertyOptional({ format: 'uuid', description: '재저장: 작업본 ID' })
  @IsOptional()
  @IsUUID()
  draftId?: string;

  @ApiPropertyOptional({ ...VERSION_PROPERTY, description: '재저장: 작업본 version' })
  @IsOptional()
  @IsInt()
  @Min(1)
  expectedVersion?: number;
}

export class PublishDraftDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  draftId!: string;

  @ApiProperty(VERSION_PROPERTY)
  @IsInt()
  @Min(1)
  expectedVersion!: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  force?: boolean;

  @ApiPropertyOptional(VERSION_PROPERTY)
  @IsOptional()
  @IsInt()
  @Min(1)
  confirmedPostVersion?: number;
}

export class DiscardDraftQueryDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  draftId!: string;

  @ApiProperty(VERSION_PROPERTY)
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedVersion!: number;
}

export class SetFeaturedDto {
  @ApiProperty(VERSION_PROPERTY)
  @IsInt()
  @Min(1)
  expectedVersion!: number;

  @ApiProperty()
  @IsBoolean()
  isFeatured!: boolean;
}

export class ChangeSlugDto {
  @ApiProperty(VERSION_PROPERTY)
  @IsInt()
  @Min(1)
  expectedVersion!: number;

  @ApiProperty({ pattern: SLUG_PATTERN.source })
  @Matches(SLUG_PATTERN)
  slug!: string;
}

export class ChangeScheduleDto {
  @ApiProperty(VERSION_PROPERTY)
  @IsInt()
  @Min(1)
  expectedVersion!: number;

  @ApiProperty({ format: 'date-time', description: '미래 시각 (서비스에서 검사)' })
  @IsDateString()
  publishedAt!: string;
}
