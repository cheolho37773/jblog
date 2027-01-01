import { isPossibleRowId } from '../../common/db/int4';
import { validationFailed } from './admin-post-errors';
import type { Tx } from './admin-post-transaction';

// 작성자가 요약을 비우면(빈 문자열·공백) null로 저장해 읽을 때 본문에서 자동 요약하게 한다.
export function normalizeExcerpt(excerpt: string | null): string | null {
  const trimmed = excerpt?.trim() ?? '';
  return trimmed === '' ? null : trimmed;
}

// 요청 본문에서 null을 받는 필드(백엔드 §5.1 "비우기"). DTO의 nullable 필드와 같은 집합이다.
export const NULLABLE_CONTENT_FIELDS: readonly string[] = [
  'coverImageUrl',
  'categoryId',
  'excerpt',
  'seoTitle',
  'seoDescription',
];

// 선택 필드의 검증(IsOptional)은 null도 통과시키므로, 서비스 진입에서 비울 수 있는 필드를 뺀 모든 필드의
// null을 거부한다(안 그러면 contentMd·tags의 null이 500이 된다).
// DTO 데코레이터를 고치지 않은 이유: PartialType이 모든 필드에 IsOptional을 다시 붙인다.
export function assertNoNullFields(dto: object): void {
  const nullFields = Object.entries(dto)
    .filter(([field, value]) => value === null && !NULLABLE_CONTENT_FIELDS.includes(field))
    .map(([field]) => field);
  if (nullFields.length > 0) {
    throw validationFailed(`${nullFields.join(', ')} must not be null`);
  }
}

// 글 저장이 쓸 카테고리 행을 FOR SHARE로 잠그고 존재를 확인한다(§5.1-b 잠금 순서: 글 행 → 카테고리).
// 확인 없이 외래 키 검사에만 맡기면 카테고리 삭제와 겹칠 때 500이 나고, 외래 키가 없는 작업본은 지워진
// 카테고리를 그대로 저장한다. 삭제가 이 행을 FOR UPDATE로 쥐고 있으면 끝날 때까지 기다린 뒤 "없음"으로 읽힌다.
// 잡은 잠금은 커밋까지 유지돼, 저장이 끝나기 전에는 삭제가 이 카테고리를 지울 수 없다.
// 비활성 카테고리도 고를 수 있으므로 활성 여부는 보지 않는다.
// 호출자는 글 행 잠금을 먼저 잡아야 한다(생성은 잠글 글이 없다). 글 행 잠금 뒤에는 다른 글 행을 잠그지 않는다.
export async function lockCategoryForShare(tx: Tx, categoryId: number): Promise<boolean> {
  if (!isPossibleRowId(categoryId)) return false;
  const rows = await tx.$queryRaw<Array<{ id: number }>>`
    SELECT id FROM categories WHERE id = ${categoryId} FOR SHARE`;
  return rows.length > 0;
}

// categoryId가 없거나 null(비우기)이면 확인할 카테고리가 없다.
export async function assertCategoryExists(
  tx: Tx,
  categoryId: number | undefined | null,
): Promise<void> {
  if (categoryId === undefined || categoryId === null) return;
  if (!(await lockCategoryForShare(tx, categoryId))) {
    throw validationFailed('categoryId does not exist');
  }
}
