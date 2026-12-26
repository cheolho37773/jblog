import type { ProfileFormErrors, ProfileFormInput } from './profile-form';

// 폼 입력 요소의 id와 포커스 순서. 화면 순서(위에서부터)가 곧 첫 오류 필드를 고르는 순서다 (규약 9).

export type ScalarField = Exclude<keyof ProfileFormInput, 'socialLinks'>;

export const SCALAR_FIELD_ORDER: readonly ScalarField[] = [
  'name',
  'title',
  'headline',
  'intro',
  'bio',
  'email',
  'avatarUrl',
  'resumeUrl',
];

export const fieldId = (base: string, field: ScalarField) => `${base}-${field}`;
export const linkTypeId = (base: string, rowKey: number) => `${base}-link-${rowKey}-type`;
export const linkUrlId = (base: string, rowKey: number) => `${base}-link-${rowKey}-url`;
export const linkRemoveId = (base: string, rowKey: number) => `${base}-link-${rowKey}-remove`;

/** 첫 오류 필드의 입력 id. 줄 번호(index)는 rowKeys로 줄의 안정된 key로 바꾼다. */
export function firstErrorId(
  base: string,
  errors: ProfileFormErrors,
  rowKeys: readonly number[],
): string | undefined {
  const field = SCALAR_FIELD_ORDER.find((name) => errors[name] !== undefined);
  if (field) return fieldId(base, field);
  const rowIndex = rowKeys.findIndex((_, index) => errors.socialLinks?.[index] !== undefined);
  return rowIndex < 0 ? undefined : linkUrlId(base, rowKeys[rowIndex]!);
}
export const linkAddId = (base: string) => `${base}-link-add`;
