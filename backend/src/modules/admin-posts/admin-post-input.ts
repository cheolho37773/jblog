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

export async function categoryExists(tx: Tx, categoryId: number): Promise<boolean> {
  const category = await tx.category.findUnique({
    where: { id: categoryId },
    select: { id: true },
  });
  return category !== null;
}

export async function assertCategoryExists(
  tx: Tx,
  categoryId: number | undefined | null,
): Promise<void> {
  if (categoryId === undefined || categoryId === null) return;
  if (!(await categoryExists(tx, categoryId))) throw validationFailed('categoryId does not exist');
}
