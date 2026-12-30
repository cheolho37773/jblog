import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsOptional, IsString } from 'class-validator';
import { AdminPageQueryDto } from '../../../common/dto/admin-page-query.dto';
import { toBoolean } from '../../../common/dto/query-transforms';
import { ErrorResponseDto } from '../../../common/errors/error-response.dto';

// 요청의 kind는 소문자, 응답의 kind는 DB enum(MediaKind)과 같은 대문자다.
export const MEDIA_KIND_REQUEST_VALUES = ['image', 'document'] as const;
export type MediaKindRequest = (typeof MEDIA_KIND_REQUEST_VALUES)[number];
export const MEDIA_KIND_VALUES = ['IMAGE', 'DOCUMENT'] as const;
export type MediaKindValue = (typeof MEDIA_KIND_VALUES)[number];
export const MEDIA_OWNER_TYPES = [
  'post',
  'post_draft',
  'project',
  'experience',
  'profile',
] as const;
export type MediaOwnerType = (typeof MEDIA_OWNER_TYPES)[number];

// multipart 요청 본문. file은 업로드 인터셉터가 읽으므로 검증 데코레이터를 두지 않는다(M3-08).
export class UploadMediaDto {
  @ApiProperty({ type: 'string', format: 'binary' })
  file!: unknown;

  @ApiProperty({ enum: MEDIA_KIND_REQUEST_VALUES })
  @IsIn(MEDIA_KIND_REQUEST_VALUES)
  kind!: MediaKindRequest;
}

export class MediaListQueryDto extends AdminPageQueryDto {
  @ApiPropertyOptional({ enum: MEDIA_KIND_REQUEST_VALUES })
  @IsOptional()
  @IsIn(MEDIA_KIND_REQUEST_VALUES)
  kind?: MediaKindRequest;

  @ApiPropertyOptional({ type: Boolean, description: 'true면 사용처 0건만' })
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  unused?: boolean;

  @ApiPropertyOptional({ description: '원래 파일 이름 검색어' })
  @IsOptional()
  @IsString()
  q?: string;
}

export class MediaDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: MEDIA_KIND_VALUES })
  kind!: MediaKindValue;

  @ApiProperty({ example: '/uploads/2026/11/0b3f.webp' })
  url!: string;

  @ApiProperty()
  originalName!: string;

  @ApiProperty({ example: 'image/webp' })
  mimeType!: string;

  @ApiProperty({ type: 'integer' })
  sizeBytes!: number;

  @ApiProperty({ type: 'integer', nullable: true, description: '이미지만' })
  width!: number | null;

  @ApiProperty({ type: 'integer', nullable: true, description: '이미지만' })
  height!: number | null;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;
}

export class MediaListItemDto extends MediaDto {
  @ApiProperty({ type: 'integer', description: '사용처 수' })
  usageCount!: number;
}

export class MediaListResponseDto {
  @ApiProperty({ type: [MediaListItemDto] })
  items!: MediaListItemDto[];

  @ApiProperty({ type: 'integer', example: 1 })
  page!: number;

  @ApiProperty({ type: 'integer', example: 20 })
  size!: number;

  @ApiProperty({ type: 'integer', example: 0 })
  totalItems!: number;

  @ApiProperty({ type: 'integer', example: 0 })
  totalPages!: number;
}

export class MediaUsageDto {
  @ApiProperty({ enum: MEDIA_OWNER_TYPES })
  ownerType!: MediaOwnerType;

  @ApiProperty({ description: '소유 대상 ID (글 ID, 작업본 ID 등)' })
  ownerId!: string;
}

// 사용처 보기 항목(백엔드 §5.5). 대상이 없어졌거나 이름이 없는 종류(프로필)는 title·postId가 null이다.
export class MediaUsageItemDto extends MediaUsageDto {
  @ApiProperty({
    type: 'string',
    nullable: true,
    description: '글·작업본·프로젝트는 제목, 경력은 회사 이름, 프로필·대상 없음은 null',
  })
  title!: string | null;

  @ApiProperty({ type: 'integer', nullable: true, description: '글·작업본이 속한 글 ID' })
  postId!: number | null;
}

export class MediaUsageListResponseDto {
  @ApiProperty({ type: [MediaUsageItemDto] })
  items!: MediaUsageItemDto[];
}

// MEDIA_IN_USE 409 본문. 어디서 쓰는지 사용처 목록을 함께 준다(백엔드 §5.5).
export class MediaInUseErrorDto extends ErrorResponseDto {
  @ApiProperty({ type: [MediaUsageDto] })
  usages!: MediaUsageDto[];
}
