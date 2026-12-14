import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsArray, IsInt, IsOptional, IsString, Length, MaxLength } from 'class-validator';

export const MAX_TITLE_LENGTH = 200;
export const MAX_EXCERPT_LENGTH = 300;

// null을 받는 필드(PATCH는 비우기, 생성·작업본은 없음). 서비스의 null 거부 허용 목록(admin-post-input.ts)과 같은 집합이다.
// `string | null` 유니온은 반영된 타입이 Object가 되므로 type을 직접 적는다.
// class-validator는 IsOptional이 null도 통과시키고 값이 있으면 아래 검증을 그대로 적용한다.
const NULLABLE_DESCRIPTION = '`null` = 비우기(PATCH) / 없음(생성·작업본)';

// 글 생성·작업본 저장이 함께 쓰는 본문 필드 (백엔드 §4.4 CreatePostDto).
export class PostContentFieldsDto {
  @ApiProperty({ minLength: 1, maxLength: MAX_TITLE_LENGTH })
  @IsString()
  @Length(1, MAX_TITLE_LENGTH)
  title!: string;

  @ApiPropertyOptional({
    type: 'string',
    maxLength: MAX_EXCERPT_LENGTH,
    nullable: true,
    description: NULLABLE_DESCRIPTION,
  })
  @IsOptional()
  @IsString()
  @MaxLength(MAX_EXCERPT_LENGTH)
  excerpt?: string | null;

  @ApiProperty({ description: 'Markdown 원문' })
  @IsString()
  contentMd!: string;

  @ApiPropertyOptional({ type: 'string', nullable: true, description: NULLABLE_DESCRIPTION })
  @IsOptional()
  @IsString()
  coverImageUrl?: string | null;

  @ApiPropertyOptional({ type: 'integer', nullable: true, description: NULLABLE_DESCRIPTION })
  @IsOptional()
  @IsInt()
  categoryId?: number | null;

  @ApiProperty({ type: [String], description: '태그 이름 배열 (없으면 새로 만든다)' })
  @IsArray()
  @IsString({ each: true })
  tags!: string[];

  @ApiPropertyOptional({ type: 'string', nullable: true, description: NULLABLE_DESCRIPTION })
  @IsOptional()
  @IsString()
  seoTitle?: string | null;

  @ApiPropertyOptional({ type: 'string', nullable: true, description: NULLABLE_DESCRIPTION })
  @IsOptional()
  @IsString()
  seoDescription?: string | null;
}
