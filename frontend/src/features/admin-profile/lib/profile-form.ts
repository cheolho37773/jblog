import type { SocialType } from '@/lib/social-link';
import type { AdminProfile, ProfileInput } from './profile-api';

// 프로필 입력 검사 (지시서 M4-08b 규약 7·8). 서버 규칙(DTO 데코레이터)과 같은 값을 받고 거른다.

export type SocialLinkInput = { type: SocialType; url: string };

export type ProfileFormInput = {
  name: string;
  title: string;
  headline: string;
  intro: string;
  bio: string;
  email: string;
  avatarUrl: string;
  resumeUrl: string;
  socialLinks: SocialLinkInput[];
};

type TextFieldName = Exclude<keyof ProfileFormInput, 'socialLinks'>;
/** 필드 이름 → 오류 문구. 소셜 링크는 줄 번호(0부터) → 문구다. 틀린 필드만 담는다. */
export type ProfileFormErrors = Partial<Record<TextFieldName, string>> & {
  socialLinks?: Record<number, string>;
};

/** 저장 버튼을 눌렀을 때 화면이 할 일. */
export type ProfileSavePlan =
  | { type: 'invalid'; errors: ProfileFormErrors }
  | { type: 'unchanged' }
  | { type: 'save'; input: ProfileInput };

export const URL_MAX_LENGTH = 500;
export const EMAIL_MAX_LENGTH = 254;
export const SOCIAL_LINK_MAX_COUNT = 10;

const LENGTH_RULES = [
  { field: 'name', max: 50, error: '이름은 1~50자로 입력해 주세요.' },
  { field: 'title', max: 100, error: '직함은 1~100자로 입력해 주세요.' },
  { field: 'headline', max: 200, error: '헤드라인은 1~200자로 입력해 주세요.' },
  { field: 'intro', max: 1000, error: '소개문은 1~1000자로 입력해 주세요.' },
  { field: 'bio', max: 5000, error: 'Bio는 1~5000자로 입력해 주세요.' },
] as const satisfies ReadonlyArray<{ field: TextFieldName; max: number; error: string }>;

export const EMAIL_ERROR = '이메일 주소를 확인해 주세요.';
export const MEDIA_URL_ERROR = 'http(s) 주소나 업로드한 파일 주소를 입력해 주세요.';
export const LINK_URL_ERROR = 'http(s) 주소를 입력해 주세요.';

// 서버 portfolio-field-decorators.ts의 UPLOAD_PATH_PATTERN·ABSOLUTE_URL_SHAPE와 같다.
const UPLOAD_PATH_PATTERN = /^\/uploads\/\S+$/;
// 스킴 바로 뒤에 호스트 글자가 와야 한다. URL 파서는 `http:///x`를 `http://x/`로 고쳐 받아들이므로 미리 거른다.
const ABSOLUTE_URL_SHAPE = /^https?:\/\/[^\s/?#]\S*$/;
const ALLOWED_PROTOCOLS = new Set(['http:', 'https:']);
// 글자@도메인.최상위 모양만 본다(공백·@ 없음, 도메인에 점이 하나 이상).
const EMAIL_PATTERN = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;

/** 서로게이트 쌍(이모지)을 1자로 센다(서버 class-validator Length와 같다). */
const lengthOf = (value: string): number => [...value].length;

function isHttpUrl(value: string): boolean {
  if (!ABSOLUTE_URL_SHAPE.test(value)) return false;
  try {
    const url = new URL(value);
    return ALLOWED_PROTOCOLS.has(url.protocol) && url.hostname !== '';
  } catch {
    return false;
  }
}

/** 앞뒤 공백을 뺀 값이 http(s) 절대 주소이거나 /uploads/ 경로인지(모양만 본다. 500자 제한은 저장 검사가 본다). */
export function isMediaUrl(value: string): boolean {
  const trimmed = value.trim();
  return UPLOAD_PATH_PATTERN.test(trimmed) || isHttpUrl(trimmed);
}

const isLinkUrl = (value: string): boolean => isHttpUrl(value);

const withinUrlLimit = (value: string): boolean => lengthOf(value) <= URL_MAX_LENGTH;

/** 화면이 미리보기·열기 링크에 그려도 되는 아바타·이력서 주소(공백을 뺀 값). 아니면 null. */
export function displayableMediaUrl(value: string): string | null {
  const trimmed = value.trim();
  return isMediaUrl(trimmed) && withinUrlLimit(trimmed) ? trimmed : null;
}

const emptyForm = (): ProfileFormInput => ({
  name: '',
  title: '',
  headline: '',
  intro: '',
  bio: '',
  email: '',
  avatarUrl: '',
  resumeUrl: '',
  socialLinks: [],
});

export function toProfileForm(profile: AdminProfile | null): ProfileFormInput {
  if (!profile) return emptyForm();
  return {
    name: profile.name,
    title: profile.title,
    headline: profile.headline,
    intro: profile.intro,
    bio: profile.bio,
    email: profile.email,
    avatarUrl: profile.avatarUrl ?? '',
    resumeUrl: profile.resumeUrl ?? '',
    socialLinks: profile.socialLinks.map((link) => ({ ...link })),
  };
}

/** 앞뒤 공백을 뺀 전송 값. 비운 아바타·이력서는 null이다. */
function trimmedInput(input: ProfileFormInput): ProfileInput {
  return {
    name: input.name.trim(),
    title: input.title.trim(),
    headline: input.headline.trim(),
    intro: input.intro.trim(),
    bio: input.bio.trim(),
    email: input.email.trim(),
    avatarUrl: input.avatarUrl.trim() || null,
    resumeUrl: input.resumeUrl.trim() || null,
    socialLinks: input.socialLinks.map((link) => ({ type: link.type, url: link.url.trim() })),
  };
}

const isOutOfRange = (value: string, max: number): boolean =>
  lengthOf(value) < 1 || lengthOf(value) > max;

function mediaUrlError(value: string | null): boolean {
  return value !== null && !(isMediaUrl(value) && withinUrlLimit(value));
}

function textErrors(input: ProfileInput): ProfileFormErrors {
  const errors: ProfileFormErrors = {};
  for (const { field, max, error } of LENGTH_RULES) {
    if (isOutOfRange(input[field], max)) errors[field] = error;
  }
  const emailValid = EMAIL_PATTERN.test(input.email) && lengthOf(input.email) <= EMAIL_MAX_LENGTH;
  if (!emailValid) errors.email = EMAIL_ERROR;
  if (mediaUrlError(input.avatarUrl)) errors.avatarUrl = MEDIA_URL_ERROR;
  if (mediaUrlError(input.resumeUrl)) errors.resumeUrl = MEDIA_URL_ERROR;
  return errors;
}

function socialLinkErrors(links: ProfileInput['socialLinks']): Record<number, string> {
  const errors: Record<number, string> = {};
  links.forEach((link, index) => {
    if (!(isLinkUrl(link.url) && withinUrlLimit(link.url))) errors[index] = LINK_URL_ERROR;
  });
  return errors;
}

function validate(input: ProfileInput): ProfileFormErrors {
  const errors = textErrors(input);
  const links = socialLinkErrors(input.socialLinks);
  return Object.keys(links).length > 0 ? { ...errors, socialLinks: links } : errors;
}

/** 전송 값과 저장된 값이 같은지. 소셜 링크는 순서·종류·주소를 모두 비교한다. */
function isSameProfile(a: ProfileInput, b: ProfileInput): boolean {
  const scalarsSame = (Object.keys(a) as Array<keyof ProfileInput>)
    .filter((key) => key !== 'socialLinks')
    .every((key) => a[key] === b[key]);
  return scalarsSame && isSameLinks(a.socialLinks, b.socialLinks);
}

export function isSameLinks(a: SocialLinkInput[], b: SocialLinkInput[]): boolean {
  return (
    a.length === b.length &&
    a.every((link, i) => link.type === b[i]!.type && link.url === b[i]!.url)
  );
}

/** 저장된 프로필(없으면 빈 폼)을 전송 모양(updatedAt 없음)으로 바꾼다. */
function toProfileInput(profile: AdminProfile | null): ProfileInput {
  return trimmedInput(toProfileForm(profile));
}

/** 저장 기준(원본)과 달라졌는지. 앞뒤 공백만 다른 것은 바뀐 것이 아니다. 검사에 통과하지 못하는 입력도 본다. */
export function isFormDirty(original: AdminProfile | null, input: ProfileFormInput): boolean {
  return !isSameProfile(trimmedInput(input), toProfileInput(original));
}

export function planProfileSave(
  original: AdminProfile | null,
  input: ProfileFormInput,
): ProfileSavePlan {
  const next = trimmedInput(input);
  const errors = validate(next);
  if (Object.keys(errors).length > 0) return { type: 'invalid', errors };
  if (original && !isFormDirty(original, input)) return { type: 'unchanged' };
  return { type: 'save', input: next };
}
