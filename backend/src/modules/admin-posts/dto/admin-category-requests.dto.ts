import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsString,
  Length,
  Matches,
  Min,
  ValidateIf,
} from 'class-validator';
import { SLUG_PATTERN } from './admin-post-requests.dto';

// 카테고리 이름·slug 길이(백엔드 §5.1-b)
export const CATEGORY_NAME_MAX_LENGTH = 50;
export const CATEGORY_SLUG_MAX_LENGTH = 100;

// 삭제 때 이 카테고리를 쓰는 글의 처리(§5.1-b 표)
export const CATEGORY_POST_ACTIONS = ['UNSET', 'MOVE', 'DELETE_POSTS'] as const;
export type CategoryPostAction = (typeof CATEGORY_POST_ACTIONS)[number];

// 이름은 앞뒤 공백을 뺀 뒤 길이를 검사한다(공백뿐인 이름은 빈 이름). 문자열이 아니면 그대로 두어 검증에서 거절한다.
function trimString({ value }: { value: unknown }): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

// IsOptional은 null도 통과시키지만 카테고리의 세 필드는 null을 받지 않는다(§5.1-b, 400 VALIDATION_FAILED).
// 그래서 "보내지 않음(undefined)"일 때만 검사를 건너뛴다.
const isSent = (_object: object, value: unknown): boolean => value !== undefined;

const NAME_PROPERTY = {
  minLength: 1,
  maxLength: CATEGORY_NAME_MAX_LENGTH,
  example: '백엔드',
  description: '앞뒤 공백을 뺀 뒤 1~50자. 다른 카테고리와 정확히 같으면 409 CATEGORY_NAME_TAKEN',
} as const;

const SLUG_PROPERTY = {
  pattern: SLUG_PATTERN.source,
  minLength: 1,
  maxLength: CATEGORY_SLUG_MAX_LENGTH,
  example: 'backend',
} as const;

export class CreateCategoryDto {
  @ApiProperty(NAME_PROPERTY)
  @Transform(trimString)
  @IsString()
  @Length(1, CATEGORY_NAME_MAX_LENGTH)
  name!: string;

  @ApiPropertyOptional({
    ...SLUG_PROPERTY,
    description:
      '없으면 이름으로 만들고(남는 글자가 없으면 category-<id>), 겹치면 -2, -3을 붙인다. 직접 적은 slug가 겹치면 409 CATEGORY_SLUG_TAKEN',
  })
  @ValidateIf(isSent)
  @IsString()
  @Length(1, CATEGORY_SLUG_MAX_LENGTH)
  @Matches(SLUG_PATTERN)
  slug?: string;

  @ApiPropertyOptional({ default: true })
  @ValidateIf(isSent)
  @IsBoolean()
  isActive?: boolean;
}

// 보낸 필드만 바꾼다. 이름을 바꿔도 slug는 그대로다.
export class UpdateCategoryDto {
  @ApiPropertyOptional(NAME_PROPERTY)
  @ValidateIf(isSent)
  @Transform(trimString)
  @IsString()
  @Length(1, CATEGORY_NAME_MAX_LENGTH)
  name?: string;

  @ApiPropertyOptional({
    ...SLUG_PROPERTY,
    description: '다른 카테고리와 겹치면 409 CATEGORY_SLUG_TAKEN. 이전 slug는 예약하지 않는다',
  })
  @ValidateIf(isSent)
  @IsString()
  @Length(1, CATEGORY_SLUG_MAX_LENGTH)
  @Matches(SLUG_PATTERN)
  slug?: string;

  @ApiPropertyOptional({
    description: 'false면 카테고리와 그 글을 공개에서 숨긴다(확인 없이 반영)',
  })
  @ValidateIf(isSent)
  @IsBoolean()
  isActive?: boolean;
}

export class ReorderCategoriesDto {
  @ApiProperty({
    type: 'integer',
    isArray: true,
    description:
      '모든 카테고리 id를 원하는 순서로 한 번씩. 서버의 카테고리 집합과 다르면 409 CATEGORY_ORDER_OUTDATED',
  })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @IsInt({ each: true })
  ids!: number[];
}

// 조합 규칙(MOVE만 targetCategoryId, DELETE_POSTS만 expectedPostCount)은 서비스가 검사한다.
export class DeleteCategoryQueryDto {
  @ApiPropertyOptional({
    enum: CATEGORY_POST_ACTIONS,
    enumName: 'CategoryPostAction',
    description: '이 카테고리를 쓰는 글이 있으면 필수(없으면 409 CATEGORY_HAS_POSTS)',
  })
  @ValidateIf(isSent)
  @IsIn(CATEGORY_POST_ACTIONS)
  postAction?: CategoryPostAction;

  @ApiPropertyOptional({
    type: 'integer',
    minimum: 1,
    description:
      'MOVE의 이동 대상 카테고리(필수, 삭제 대상과 달라야 한다). 다른 postAction에서는 보내지 않는다',
  })
  @ValidateIf(isSent)
  @Type(() => Number)
  @IsInt()
  @Min(1)
  targetCategoryId?: number;

  @ApiPropertyOptional({
    type: 'integer',
    minimum: 0,
    description:
      'DELETE_POSTS에서 필수: 화면이 보여 준 postCount. 실행 시점의 수와 다르면 409 CATEGORY_POSTS_CHANGED. 다른 postAction에서는 보내지 않는다',
  })
  @ValidateIf(isSent)
  @Type(() => Number)
  @IsInt()
  @Min(0)
  expectedPostCount?: number;
}
