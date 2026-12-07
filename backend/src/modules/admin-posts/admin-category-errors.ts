import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../common/errors/app.exception';
import { ERROR_CODES } from '../../common/errors/error-codes';
import type { AdminCategoryDto } from './dto/admin-post-response.dto';

// 카테고리를 쓰는 글 수(§5.1-b). 409 본문과 목록 항목이 같은 정의를 쓴다.
export interface CategoryPostCounts {
  postCount: number;
  draftOnlyCount: number;
}

export function categoryNotFound(): AppException {
  return new AppException(
    HttpStatus.NOT_FOUND,
    ERROR_CODES.CATEGORY_NOT_FOUND,
    'Category not found',
  );
}

export function categoryNameTaken(): AppException {
  return new AppException(
    HttpStatus.CONFLICT,
    ERROR_CODES.CATEGORY_NAME_TAKEN,
    'Category name already in use',
  );
}

export function categorySlugTaken(): AppException {
  return new AppException(
    HttpStatus.CONFLICT,
    ERROR_CODES.CATEGORY_SLUG_TAKEN,
    'Category slug already in use',
  );
}

export function categoryOrderOutdated(categories: AdminCategoryDto[]): AppException {
  return new AppException(
    HttpStatus.CONFLICT,
    ERROR_CODES.CATEGORY_ORDER_OUTDATED,
    'Categories were added or removed; reload and reorder',
  ).withExtras({ categories });
}

export function categoryHasPosts(counts: CategoryPostCounts): AppException {
  return new AppException(
    HttpStatus.CONFLICT,
    ERROR_CODES.CATEGORY_HAS_POSTS,
    'Choose what to do with the posts of this category',
  ).withExtras({ ...counts });
}

export function categoryPostsChanged(counts: CategoryPostCounts): AppException {
  return new AppException(
    HttpStatus.CONFLICT,
    ERROR_CODES.CATEGORY_POSTS_CHANGED,
    'The posts of this category changed after confirmation',
  ).withExtras({ ...counts });
}
