import type { ProfileFormErrors, ProfileFormInput } from './profile-form';

// 폼 입력 요소의 id와 포커스 순서. 화면 순서(위에서부터)가 곧 첫 오류 필드를 고르는 순서다 (규약 9).

export type ScalarField = Exclude<keyof ProfileFormInput, 'socialLinks'>;

// 화면 순서: 아바타 → 이름·직함 → 이메일 → 헤드라인·소개문·Bio → (소셜 링크) → 이력서.
// 소셜 링크 줄은 이 목록에 없고 Bio와 이력서 사이에 온다(아래 firstErrorId).
const FIELDS_BEFORE_LINKS: readonly ScalarField[] = [
  'avatarUrl',
  'name',
  'title',
  'email',
  'headline',
  'intro',
  'bio',
];
const FIELDS_AFTER_LINKS: readonly ScalarField[] = ['resumeUrl'];

export const SCALAR_FIELD_ORDER: readonly ScalarField[] = [
  ...FIELDS_BEFORE_LINKS,
  ...FIELDS_AFTER_LINKS,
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
  const hasError = (name: ScalarField) => errors[name] !== undefined;
  const before = FIELDS_BEFORE_LINKS.find(hasError);
  if (before) return fieldId(base, before);
  const rowIndex = rowKeys.findIndex((_, index) => errors.socialLinks?.[index] !== undefined);
  if (rowIndex >= 0) return linkUrlId(base, rowKeys[rowIndex]!);
  const after = FIELDS_AFTER_LINKS.find(hasError);
  return after ? fieldId(base, after) : undefined;
}
export const linkAddId = (base: string) => `${base}-link-add`;
