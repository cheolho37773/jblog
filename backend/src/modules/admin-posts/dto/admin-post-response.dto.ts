import { ApiProperty } from '@nestjs/swagger';
import { CategoryRefDto } from '../../posts/dto/category-ref.dto';
import { TagRefDto } from '../../posts/dto/tag-ref.dto';
import {
  ADMIN_POST_STATE_ENUM_NAME,
  ADMIN_POST_STATES,
  type AdminPostState,
} from './admin-post-state';

const STATE_PROPERTY = {
  enum: ADMIN_POST_STATES,
  enumName: ADMIN_POST_STATE_ENUM_NAME,
} as const;

export class AdminCategoryDto {
  @ApiProperty({ type: 'integer' })
  id!: number;

  @ApiProperty({ example: '백엔드' })
  name!: string;

  @ApiProperty({ example: 'backend' })
  slug!: string;
}

export class AdminPostSummaryDto {
  @ApiProperty({ type: 'integer' })
  id!: number;

  @ApiProperty()
  slug!: string;

  @ApiProperty()
  title!: string;

  @ApiProperty(STATE_PROPERTY)
  state!: AdminPostState;

  @ApiProperty({ description: '작업본이 있는지' })
  hasDraft!: boolean;

  @ApiProperty()
  isFeatured!: boolean;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  publishedAt!: string | null;

  @ApiProperty({ format: 'date-time' })
  updatedAt!: string;

  @ApiProperty({ type: 'integer', description: '낙관적 잠금 버전' })
  version!: number;

  @ApiProperty({ type: () => CategoryRefDto, nullable: true })
  category!: CategoryRefDto | null;
}

export class AdminPostListResponseDto {
  @ApiProperty({ type: [AdminPostSummaryDto] })
  items!: AdminPostSummaryDto[];

  @ApiProperty({ type: 'integer', example: 1 })
  page!: number;

  @ApiProperty({ type: 'integer', example: 20 })
  size!: number;

  @ApiProperty({ type: 'integer', example: 0 })
  totalItems!: number;

  @ApiProperty({ type: 'integer', example: 0 })
  totalPages!: number;
}

// 공개본. 관리자 화면 전용이라 원문(contentMd)과 version을 담는다.
export class AdminPostDto {
  @ApiProperty({ type: 'integer' })
  id!: number;

  @ApiProperty()
  slug!: string;

  @ApiProperty()
  title!: string;

  @ApiProperty({ type: String, nullable: true })
  excerpt!: string | null;

  @ApiProperty()
  contentMd!: string;

  @ApiProperty({ type: String, nullable: true })
  coverImageUrl!: string | null;

  @ApiProperty({ type: 'integer', nullable: true })
  categoryId!: number | null;

  @ApiProperty({ type: [TagRefDto] })
  tags!: TagRefDto[];

  @ApiProperty()
  isFeatured!: boolean;

  @ApiProperty({ type: String, nullable: true })
  seoTitle!: string | null;

  @ApiProperty({ type: String, nullable: true })
  seoDescription!: string | null;

  @ApiProperty(STATE_PROPERTY)
  state!: AdminPostState;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  publishedAt!: string | null;

  @ApiProperty({ type: 'integer' })
  readingMinutes!: number;

  @ApiProperty({ type: 'integer', description: '낙관적 잠금 버전' })
  version!: number;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ format: 'date-time' })
  updatedAt!: string;
}

// 발행된 글의 작업본. 태그는 이름 배열로 저장한다.
export class PostDraftDto {
  @ApiProperty({ format: 'uuid', description: '작업본 ID. 폐기 후 재생성하면 달라진다' })
  draftId!: string;

  @ApiProperty({ type: 'integer', description: '작업본을 만든 시점의 공개본 version' })
  baseVersion!: number;

  @ApiProperty({ type: 'integer', description: '작업본 자체의 낙관적 잠금 버전' })
  version!: number;

  @ApiProperty()
  title!: string;

  @ApiProperty({ type: String, nullable: true })
  excerpt!: string | null;

  @ApiProperty()
  contentMd!: string;

  @ApiProperty({ type: String, nullable: true })
  coverImageUrl!: string | null;

  @ApiProperty({ type: 'integer', nullable: true })
  categoryId!: number | null;

  @ApiProperty({ type: [String] })
  tags!: string[];

  @ApiProperty({ type: String, nullable: true })
  seoTitle!: string | null;

  @ApiProperty({ type: String, nullable: true })
  seoDescription!: string | null;

  @ApiProperty({ format: 'date-time' })
  updatedAt!: string;
}

export class AdminPostDetailDto {
  @ApiProperty({ type: () => AdminPostDto })
  post!: AdminPostDto;

  @ApiProperty({ type: () => PostDraftDto, nullable: true })
  draft!: PostDraftDto | null;
}
