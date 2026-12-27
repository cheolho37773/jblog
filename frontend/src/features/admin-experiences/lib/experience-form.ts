import { MEDIA_URL_ERROR, URL_MAX_LENGTH, isMediaUrl } from '@/lib/media/media-url';
import type { AdminExperience, ExperienceCreateInput, ExperiencePatch } from './experience-api';
import { FORM_ERRORS } from './experience-messages';

// 경력 입력 검사·저장 계획 (지시서 M4-09 규약 9~12). 서버 규칙(DTO 데코레이터)과 같은 값을 받고 거른다.
// 날짜는 "YYYY-MM-DD" 문자열로만 비교한다. Date로 바꿔 비교하면 시간대에 따라 하루가 밀릴 수 있다.

export type ExperienceFormInput = {
  company: string;
  role: string;
  logoUrl: string;
  startedOn: string;
  endedOn: string;
  isCurrent: boolean;
  description: string;
};

type FieldName = Exclude<keyof ExperienceFormInput, 'isCurrent'>;
/** 필드 이름 → 오류 문구. 틀린 필드만 담는다. */
export type ExperienceFormErrors = Partial<Record<FieldName, string>>;

/** 저장 버튼을 눌렀을 때 화면이 할 일. */
export type ExperienceSavePlan =
  | { type: 'invalid'; errors: ExperienceFormErrors }
  | { type: 'create'; input: ExperienceCreateInput }
  | { type: 'unchanged' }
  | { type: 'update'; change: ExperiencePatch };

const NAME_MAX_LENGTH = 100;
const DESCRIPTION_MAX_LENGTH = 5000;

// 서버 portfolio-field-decorators.ts의 isCalendarDate와 같다.
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_INDEX_OFFSET = 1;

/** 서로게이트 쌍(이모지)을 1자로 센다(서버 class-validator Length와 같다). */
const lengthOf = (value: string): number => [...value].length;

const isOutOfRange = (value: string, max: number): boolean =>
  lengthOf(value) < 1 || lengthOf(value) > max;

/** 달력에 있는 날짜인가. UTC로 만들었다가 되돌려 보아 2월 30일·100년 미만 연도 같은 값을 거른다. */
function isCalendarDate(value: string): boolean {
  const match = DATE_PATTERN.exec(value);
  if (!match) return false;
  const [year, month, day] = match.slice(1).map(Number) as [number, number, number];
  const date = new Date(Date.UTC(year, month - MONTH_INDEX_OFFSET, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - MONTH_INDEX_OFFSET &&
    date.getUTCDate() === day
  );
}

/** 앞뒤 공백을 뺀 값. 진행 중이면 종료일은 비운다. */
function trimmed(input: ExperienceFormInput): ExperienceFormInput {
  return {
    company: input.company.trim(),
    role: input.role.trim(),
    logoUrl: input.logoUrl.trim(),
    startedOn: input.startedOn.trim(),
    endedOn: input.isCurrent ? '' : input.endedOn.trim(),
    isCurrent: input.isCurrent,
    description: input.description.trim(),
  };
}

function periodErrors(input: ExperienceFormInput): ExperienceFormErrors {
  const startedValid = isCalendarDate(input.startedOn);
  const errors: ExperienceFormErrors = startedValid ? {} : { startedOn: FORM_ERRORS.startedOn };
  if (input.isCurrent) return errors;
  if (!isCalendarDate(input.endedOn)) return { ...errors, endedOn: FORM_ERRORS.endedOnRequired };
  // 시작일이 틀렸으면 앞뒤를 비교할 수 없다. 'YYYY-MM-DD'는 문자열 순서가 날짜 순서다.
  if (startedValid && input.endedOn < input.startedOn) {
    return { ...errors, endedOn: FORM_ERRORS.endedOnBeforeStart };
  }
  return errors;
}

function textErrors(input: ExperienceFormInput): ExperienceFormErrors {
  const errors: ExperienceFormErrors = {};
  if (isOutOfRange(input.company, NAME_MAX_LENGTH)) errors.company = FORM_ERRORS.company;
  if (isOutOfRange(input.role, NAME_MAX_LENGTH)) errors.role = FORM_ERRORS.role;
  if (isOutOfRange(input.description, DESCRIPTION_MAX_LENGTH)) {
    errors.description = FORM_ERRORS.description;
  }
  const logoValid =
    input.logoUrl === '' ||
    (isMediaUrl(input.logoUrl) && lengthOf(input.logoUrl) <= URL_MAX_LENGTH);
  if (!logoValid) errors.logoUrl = MEDIA_URL_ERROR;
  return errors;
}

/** 새 경력의 전송 값. 비운 종료일(진행 중)·로고는 싣지 않는다. */
function toCreateInput(input: ExperienceFormInput): ExperienceCreateInput {
  return {
    company: input.company,
    role: input.role,
    startedOn: input.startedOn,
    description: input.description,
    ...(input.isCurrent ? {} : { endedOn: input.endedOn }),
    ...(input.logoUrl === '' ? {} : { logoUrl: input.logoUrl }),
  };
}

/** 저장된 값과 다른 필드만 담는다. 비운 종료일·로고는 null이다. */
function changesFrom(original: AdminExperience, input: ExperienceFormInput): ExperiencePatch {
  const change: ExperiencePatch = {};
  if (input.company !== original.company) change.company = input.company;
  if (input.role !== original.role) change.role = input.role;
  if (input.startedOn !== original.startedOn) change.startedOn = input.startedOn;
  if (input.description !== original.description) change.description = input.description;
  const endedOn = input.isCurrent ? null : input.endedOn;
  if (endedOn !== original.endedOn) change.endedOn = endedOn;
  const logoUrl = input.logoUrl === '' ? null : input.logoUrl;
  if (logoUrl !== original.logoUrl) change.logoUrl = logoUrl;
  return change;
}

/** original이 없으면 새 경력, 있으면 편집이다(창을 연 때의 원본과 비교한다). */
export function planExperienceSave(
  original: AdminExperience | undefined,
  rawInput: ExperienceFormInput,
): ExperienceSavePlan {
  const input = trimmed(rawInput);
  const errors = { ...textErrors(input), ...periodErrors(input) };
  if (Object.keys(errors).length > 0) return { type: 'invalid', errors };
  if (!original) return { type: 'create', input: toCreateInput(input) };
  const change = changesFrom(original, input);
  return Object.keys(change).length === 0 ? { type: 'unchanged' } : { type: 'update', change };
}

const EMPTY_FORM: ExperienceFormInput = {
  company: '',
  role: '',
  logoUrl: '',
  startedOn: '',
  endedOn: '',
  isCurrent: false,
  description: '',
};

/** 폼에 채울 시작 값. 새 경력은 비어 있고 진행 중이 꺼져 있다. */
export function toFormInput(experience: AdminExperience | undefined): ExperienceFormInput {
  if (!experience) return EMPTY_FORM;
  return {
    company: experience.company,
    role: experience.role,
    logoUrl: experience.logoUrl ?? '',
    startedOn: experience.startedOn,
    endedOn: experience.endedOn ?? '',
    isCurrent: experience.endedOn === null,
    description: experience.description,
  };
}
