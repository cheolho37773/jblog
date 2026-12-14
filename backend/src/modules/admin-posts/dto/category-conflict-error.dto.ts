import { ApiProperty } from '@nestjs/swagger';
import { ErrorResponseDto } from '../../../common/errors/error-response.dto';
import { AdminCategoryDto } from './admin-post-response.dto';

// CATEGORY_HAS_POSTS·CATEGORY_POSTS_CHANGED 의 409 본문. 화면이 글 처리 방법을 다시 고르도록 현재 글 수를 준다.
export class CategoryPostCountsErrorDto extends ErrorResponseDto {
  @ApiProperty({ type: 'integer', description: '공개본 카테고리가 이것인 글 수(모든 상태)' })
  postCount!: number;

  @ApiProperty({
    type: 'integer',
    description: '공개본 카테고리는 다르고 작업본만 이 카테고리를 고른 글 수',
  })
  draftOnlyCount!: number;
}

// CATEGORY_ORDER_OUTDATED 의 409 본문. 그사이 생성·삭제가 있었으므로 현재 관리자 목록을 준다.
export class CategoryOrderOutdatedErrorDto extends ErrorResponseDto {
  @ApiProperty({ type: [AdminCategoryDto] })
  categories!: AdminCategoryDto[];
}
