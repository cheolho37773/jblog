import type { AdminTechStack, TechStackCreateInput, TechStackPatch } from './tech-stack-api';

// 기술스택 생성·편집 입력 검사 (지시서 M4-08a 규약 9·10).

export const NAME_MAX_LENGTH = 50;
export const SLUG_MAX_LENGTH = 100;
export const ICON_KEY_MAX_LENGTH = 100;
const SLUG_PATTERN = /^[a-z0-9-]+$/;
const ICON_KEY_PATTERN = /^[a-z0-9]+$/;

export const NAME_ERROR = `이름은 1~${NAME_MAX_LENGTH}자로 입력해 주세요.`;
export const SLUG_ERROR = `slug는 영문 소문자·숫자·하이픈(-)으로 ${SLUG_MAX_LENGTH}자까지 입력해 주세요.`;
export const SLUG_REQUIRED_ERROR = 'slug를 입력해 주세요.';
export const ICON_KEY_ERROR = `아이콘 키는 영문 소문자·숫자로 ${ICON_KEY_MAX_LENGTH}자까지 입력해 주세요. 아래에서 로고를 골라도 됩니다.`;

export type TechStackFormInput = {
  name: string;
  slug: string;
  iconKey: string;
  showOnHome: boolean;
};
export type TechStackFormErrors = { name?: string; slug?: string; iconKey?: string };

/** 저장 버튼을 눌렀을 때 화면이 할 일. */
export type TechStackSavePlan =
  | { type: 'invalid'; errors: TechStackFormErrors }
  | { type: 'create'; input: TechStackCreateInput }
  | { type: 'unchanged' }
  | { type: 'update'; change: TechStackPatch };

/** 새 기술은 slug를 비워도 되지만(서버가 이름으로 만든다) 편집은 비울 수 없다. */
function slugError(slug: string, isEdit: boolean): string | undefined {
  if (slug === '') return isEdit ? SLUG_REQUIRED_ERROR : undefined;
  const valid = slug.length <= SLUG_MAX_LENGTH && SLUG_PATTERN.test(slug);
  return valid ? undefined : SLUG_ERROR;
}

function validate(input: TechStackFormInput, isEdit: boolean): TechStackFormErrors {
  const nameLength = input.name.trim().length;
  const iconKey = input.iconKey.trim();
  const iconKeyValid = iconKey.length <= ICON_KEY_MAX_LENGTH && ICON_KEY_PATTERN.test(iconKey);
  return {
    ...(nameLength < 1 || nameLength > NAME_MAX_LENGTH ? { name: NAME_ERROR } : {}),
    ...withError('slug', slugError(input.slug, isEdit)),
    ...(iconKeyValid ? {} : { iconKey: ICON_KEY_ERROR }),
  };
}

const withError = (field: keyof TechStackFormErrors, message: string | undefined) =>
  message ? { [field]: message } : {};

/** 원본과 다른 필드만 모은다. 이름·아이콘 키는 앞뒤 공백을 뺀 값으로 비교·전송한다. */
function changedFields(
  original: AdminTechStack,
  input: TechStackFormInput,
  withHome: boolean,
): TechStackPatch {
  const name = input.name.trim();
  const iconKey = input.iconKey.trim();
  return {
    ...(name !== original.name && { name }),
    ...(input.slug !== original.slug && { slug: input.slug }),
    ...(iconKey !== original.iconKey && { iconKey }),
    ...(withHome && input.showOnHome !== original.showOnHome && { showOnHome: input.showOnHome }),
  };
}

export function planTechStackSave(
  original: AdminTechStack | undefined,
  input: TechStackFormInput,
  /** 프로젝트용 화면은 Home 노출이 없어 요청에 싣지 않는다. */
  withHome = true,
): TechStackSavePlan {
  const errors = validate(input, original !== undefined);
  if (Object.keys(errors).length > 0) return { type: 'invalid', errors };

  if (!original) {
    return {
      type: 'create',
      input: {
        name: input.name.trim(),
        iconKey: input.iconKey.trim(),
        ...(input.slug && { slug: input.slug }),
        ...(withHome && { showOnHome: input.showOnHome }),
      },
    };
  }
  const change = changedFields(original, input, withHome);
  if (Object.keys(change).length === 0) return { type: 'unchanged' };
  return { type: 'update', change };
}
