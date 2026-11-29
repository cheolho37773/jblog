import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsArray, IsInt, IsOptional, IsString, Length, MaxLength } from 'class-validator';

export const MAX_TITLE_LENGTH = 200;
export const MAX_EXCERPT_LENGTH = 300;

// 글 생성·작업본 저장이 함께 쓰는 본문 필드 (백엔드 §4.4 CreatePostDto).
export class PostContentFieldsDto {
  @ApiProperty({ minLength: 1, maxLength: MAX_TITLE_LENGTH })
  @IsString()
  @Length(1, MAX_TITLE_LENGTH)
  title!: string;

  @ApiPropertyOptional({ maxLength: MAX_EXCERPT_LENGTH })
  @IsOptional()
  @IsString()
  @MaxLength(MAX_EXCERPT_LENGTH)
  excerpt?: string;

  @ApiProperty({ description: 'Markdown 원문' })
  @IsString()
  contentMd!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  coverImageUrl?: string;

  @ApiPropertyOptional({ type: 'integer' })
  @IsOptional()
  @IsInt()
  categoryId?: number;

  @ApiProperty({ type: [String], description: '태그 이름 배열 (없으면 새로 만든다)' })
  @IsArray()
  @IsString({ each: true })
  tags!: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  seoTitle?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  seoDescription?: string;
}
