import type { AdminCategory } from './category-api';

// 카테고리 생성·편집 입력 검사와 순서 바꾸기 도구 (지시서 M3-18 규약 5·7·8).

export const NAME_MAX_LENGTH = 50;
export const SLUG_MAX_LENGTH = 100;
const SLUG_PATTERN = /^[a-z0-9-]+$/;

export const NAME_ERROR = `이름은 1~${NAME_MAX_LENGTH}자로 입력해 주세요.`;
export const SLUG_ERROR = `slug는 영문 소문자·숫자·하이픈(-)으로 ${SLUG_MAX_LENGTH}자까지 입력해 주세요.`;
export const SLUG_REQUIRED_ERROR = 'slug를 입력해 주세요.';

export type CategoryFormErrors = { name?: string; slug?: string };
export type CategoryFormMode = 'create' | 'edit';

/** 보내기 전 검사. 새 카테고리는 slug를 비워도 되지만(서버가 이름으로 만든다) 편집은 비울 수 없다. */
export function validateCategoryForm(
  input: { name: string; slug: string },
  mode: CategoryFormMode,
): CategoryFormErrors {
  const errors: CategoryFormErrors = {};
  const nameLength = input.name.trim().length;
  if (nameLength < 1 || nameLength > NAME_MAX_LENGTH) errors.name = NAME_ERROR;

  if (input.slug === '') {
    if (mode === 'edit') errors.slug = SLUG_REQUIRED_ERROR;
  } else if (input.slug.length > SLUG_MAX_LENGTH || !SLUG_PATTERN.test(input.slug)) {
    errors.slug = SLUG_ERROR;
  }
  return errors;
}

/** 원본과 다른 필드만 모은다. 이름은 앞뒤 공백을 제거한 값으로 비교·전송한다. */
export function changedFields(
  original: AdminCategory,
  input: { name: string; slug: string; isActive: boolean },
): { name?: string; slug?: string; isActive?: boolean } {
  const name = input.name.trim();
  return {
    ...(name !== original.name && { name }),
    ...(input.slug !== original.slug && { slug: input.slug }),
    ...(input.isActive !== original.isActive && { isActive: input.isActive }),
  };
}

/** 이웃과 자리를 바꾼 새 배열. 맨 위의 위로·맨 아래의 아래로는 그대로다. */
export function swapOrder(ids: number[], index: number, direction: 'up' | 'down'): number[] {
  const neighbor = direction === 'up' ? index - 1 : index + 1;
  const next = [...ids];
  if (neighbor < 0 || neighbor >= ids.length) return next;
  [next[index], next[neighbor]] = [next[neighbor]!, next[index]!];
  return next;
}

export type CategoryFormInput = { name: string; slug: string; isActive: boolean };

/** 저장 버튼을 눌렀을 때 화면이 할 일. 입력 검사·바뀐 필드 판정·비활성 확인 필요 여부를 한곳에서 정한다(규약 7·8). */
export type SavePlan =
  | { type: 'invalid'; errors: CategoryFormErrors }
  | { type: 'create'; input: { name: string; slug?: string; isActive: boolean } }
  | { type: 'unchanged' }
  | {
      type: 'update';
      change: { name?: string; slug?: string; isActive?: boolean };
      hidesPosts: boolean;
    };

export function planSave(original: AdminCategory | undefined, input: CategoryFormInput): SavePlan {
  const errors = validateCategoryForm(input, original ? 'edit' : 'create');
  if (errors.name || errors.slug) return { type: 'invalid', errors };
  if (!original) {
    const { slug, ...rest } = input;
    return { type: 'create', input: { ...rest, name: input.name.trim(), ...(slug && { slug }) } };
  }
  const change = changedFields(original, input);
  if (Object.keys(change).length === 0) return { type: 'unchanged' };
  // 글이 있는 카테고리를 끄면 공개 사이트에서 글이 숨겨지므로 저장 전에 확인한다.
  return {
    type: 'update',
    change,
    hidesPosts: change.isActive === false && original.postCount > 0,
  };
}
