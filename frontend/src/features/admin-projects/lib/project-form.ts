import { isCalendarDate } from '@/lib/calendar-date';
import { MEDIA_URL_ERROR, URL_MAX_LENGTH, isHttpUrl, isMediaUrl } from '@/lib/media/media-url';
import { isValidSlug } from '@/lib/slug-rules';
import { lengthOf } from '@/lib/text-length';
import type { AdminProject, ProjectCreateInput, ProjectPatch } from './project-api';
import { FORM_ERRORS } from './project-messages';
import { PROJECT_CONTENT_TEMPLATE } from './project-template';

// 프로젝트 입력 검사·저장 계획 (지시서 M4-10b 규약 11·16·18·19·23). 서버 규칙(DTO 데코레이터)과 같은 값을 받고 거른다.
// 날짜는 "YYYY-MM-DD" 문자열로만 비교한다. Date로 바꿔 비교하면 시간대에 따라 하루가 밀릴 수 있다.

export type ProjectFormInput = {
  title: string;
  summary: string;
  contentMd: string;
  isPublished: boolean;
  isFeatured: boolean;
  slug: string;
  thumbnailUrl: string;
  startedOn: string;
  endedOn: string;
  role: string;
  githubUrl: string;
  demoUrl: string;
  /** 고른 순서. 카드에는 앞 3개만 보인다. */
  techStackIds: number[];
};

export type ProjectFieldName = keyof ProjectFormInput;
/** 글자를 입력하는 필드. 오류는 이 필드에만 붙는다. */
export type ProjectTextField = Exclude<
  ProjectFieldName,
  'isPublished' | 'isFeatured' | 'techStackIds'
>;
/** 필드 이름 → 오류 문구. 틀린 필드만 담는다. */
export type ProjectFormErrors = Partial<Record<ProjectTextField, string>>;

/** 저장 버튼을 눌렀을 때 화면이 할 일. */
export type ProjectSavePlan =
  | { type: 'invalid'; errors: ProjectFormErrors }
  | { type: 'create'; input: ProjectCreateInput }
  | { type: 'unchanged' }
  | { type: 'update'; change: ProjectPatch; slugChanged: boolean };

export const SUMMARY_MAX_LENGTH = 60;
export const TECH_STACK_MAX_COUNT = 20;
const TITLE_MAX_LENGTH = 200;
const CONTENT_MAX_LENGTH = 200_000;
const SLUG_MAX_LENGTH = 100;
const ROLE_MAX_LENGTH = 100;

/** 비울 수 있는 필드. 비우면 새 프로젝트는 보내지 않고 편집은 null을 보낸다. */
const NULLABLE_FIELDS = [
  'contentMd',
  'thumbnailUrl',
  'startedOn',
  'endedOn',
  'role',
  'githubUrl',
  'demoUrl',
] as const satisfies readonly ProjectTextField[];

const EMPTY_FORM: ProjectFormInput = {
  title: '',
  summary: '',
  contentMd: PROJECT_CONTENT_TEMPLATE,
  isPublished: false,
  isFeatured: false,
  slug: '',
  thumbnailUrl: '',
  startedOn: '',
  endedOn: '',
  role: '',
  githubUrl: '',
  demoUrl: '',
  techStackIds: [],
};

/** 폼에 채울 시작 값. 새 프로젝트만 본문에 권장 구조 템플릿을 넣는다. */
export function toFormInput(project?: AdminProject): ProjectFormInput {
  if (!project) return EMPTY_FORM;
  return {
    title: project.title,
    summary: project.summary,
    contentMd: project.contentMd ?? '',
    isPublished: project.isPublished,
    isFeatured: project.isFeatured,
    slug: project.slug,
    thumbnailUrl: project.thumbnailUrl ?? '',
    startedOn: project.startedOn ?? '',
    endedOn: project.endedOn ?? '',
    role: project.role ?? '',
    githubUrl: project.githubUrl ?? '',
    demoUrl: project.demoUrl ?? '',
    techStackIds: project.techStacks.map((tech) => tech.id),
  };
}

/** 앞뒤 공백을 뺀 값. 검사·비교·전송은 모두 이 값으로 한다. */
function trimmed(input: ProjectFormInput): ProjectFormInput {
  return {
    title: input.title.trim(),
    summary: input.summary.trim(),
    contentMd: input.contentMd.trim(),
    isPublished: input.isPublished,
    isFeatured: input.isFeatured,
    slug: input.slug.trim(),
    thumbnailUrl: input.thumbnailUrl.trim(),
    startedOn: input.startedOn.trim(),
    endedOn: input.endedOn.trim(),
    role: input.role.trim(),
    githubUrl: input.githubUrl.trim(),
    demoUrl: input.demoUrl.trim(),
    techStackIds: input.techStackIds,
  };
}

const isTooLong = (value: string, max: number): boolean => lengthOf(value) > max;
const isMissingOrTooLong = (value: string, max: number): boolean =>
  value === '' || isTooLong(value, max);

function contentErrors(input: ProjectFormInput): ProjectFormErrors {
  const errors: ProjectFormErrors = {};
  if (isMissingOrTooLong(input.title, TITLE_MAX_LENGTH)) errors.title = FORM_ERRORS.title;
  if (isMissingOrTooLong(input.summary, SUMMARY_MAX_LENGTH)) errors.summary = FORM_ERRORS.summary;
  if (isTooLong(input.contentMd, CONTENT_MAX_LENGTH)) errors.contentMd = FORM_ERRORS.contentMd;
  if (isTooLong(input.role, ROLE_MAX_LENGTH)) errors.role = FORM_ERRORS.role;
  return errors;
}

function slugErrors(slug: string, required: boolean): ProjectFormErrors {
  if (slug === '' && !required) return {};
  const valid = isValidSlug(slug) && !isTooLong(slug, SLUG_MAX_LENGTH);
  return valid ? {} : { slug: FORM_ERRORS.slug };
}

function thumbnailErrors({ thumbnailUrl, isPublished }: ProjectFormInput): ProjectFormErrors {
  if (thumbnailUrl === '') {
    return isPublished ? { thumbnailUrl: FORM_ERRORS.thumbnailRequired } : {};
  }
  const valid = isMediaUrl(thumbnailUrl) && !isTooLong(thumbnailUrl, URL_MAX_LENGTH);
  return valid ? {} : { thumbnailUrl: MEDIA_URL_ERROR };
}

function periodErrors({ startedOn, endedOn }: ProjectFormInput): ProjectFormErrors {
  const errors: ProjectFormErrors = {};
  if (startedOn !== '' && !isCalendarDate(startedOn)) errors.startedOn = FORM_ERRORS.date;
  if (endedOn !== '' && !isCalendarDate(endedOn)) errors.endedOn = FORM_ERRORS.date;
  // 하나라도 비었거나 틀렸으면 앞뒤를 비교할 수 없다. 'YYYY-MM-DD'는 문자열 순서가 날짜 순서다.
  const comparable = startedOn !== '' && endedOn !== '' && Object.keys(errors).length === 0;
  if (comparable && endedOn < startedOn) errors.endedOn = FORM_ERRORS.endedOnBeforeStart;
  return errors;
}

function linkErrors(input: ProjectFormInput): ProjectFormErrors {
  const errors: ProjectFormErrors = {};
  for (const field of ['githubUrl', 'demoUrl'] as const) {
    const url = input[field];
    const valid = url === '' || (isHttpUrl(url) && !isTooLong(url, URL_MAX_LENGTH));
    if (!valid) errors[field] = FORM_ERRORS.link;
  }
  return errors;
}

function errorsOf(input: ProjectFormInput, slugRequired: boolean): ProjectFormErrors {
  return {
    ...contentErrors(input),
    ...slugErrors(input.slug, slugRequired),
    ...thumbnailErrors(input),
    ...periodErrors(input),
    ...linkErrors(input),
  };
}

/** 새 프로젝트의 전송 값. 비운 선택 필드는 싣지 않는다. */
function toCreateInput(input: ProjectFormInput): ProjectCreateInput {
  const { title, summary, isPublished, isFeatured, slug, techStackIds } = input;
  const filled = NULLABLE_FIELDS.filter((field) => input[field] !== '');
  return {
    title,
    summary,
    isPublished,
    isFeatured,
    ...(slug === '' ? {} : { slug }),
    ...Object.fromEntries(filled.map((field) => [field, input[field]])),
    ...(techStackIds.length === 0 ? {} : { techStackIds }),
  };
}

const isSameOrder = (a: readonly number[], b: readonly number[]): boolean =>
  a.length === b.length && a.every((id, index) => id === b[index]);

/** 값이 다른 필드 이름. 기술스택은 고른 순서만 달라도 다른 것이다. */
function changedFields(before: ProjectFormInput, after: ProjectFormInput): ProjectFieldName[] {
  return (Object.keys(after) as ProjectFieldName[]).filter((field) =>
    field === 'techStackIds'
      ? !isSameOrder(before.techStackIds, after.techStackIds)
      : before[field] !== after[field],
  );
}

const isNullable = (field: ProjectFieldName): boolean =>
  (NULLABLE_FIELDS as readonly ProjectFieldName[]).includes(field);

/** 저장된 값과 다른 필드만 담는다. 비운 선택 필드는 null이다. */
function changesFrom(original: AdminProject, input: ProjectFormInput): ProjectPatch {
  const fields = changedFields(trimmed(toFormInput(original)), input);
  return Object.fromEntries(
    fields.map((field) => [field, isNullable(field) && input[field] === '' ? null : input[field]]),
  );
}

/** 저장 기준(원본, 없으면 새 프로젝트의 시작 값)과 달라졌는지. 검사에 걸리는 값도 본다. */
export function isProjectDirty(
  original: AdminProject | undefined,
  input: ProjectFormInput,
): boolean {
  return changedFields(trimmed(toFormInput(original)), trimmed(input)).length > 0;
}

/** original이 없으면 새 프로젝트, 있으면 편집이다. */
export function planProjectSave(
  original: AdminProject | undefined,
  rawInput: ProjectFormInput,
): ProjectSavePlan {
  const input = trimmed(rawInput);
  const errors = errorsOf(input, original !== undefined);
  if (Object.keys(errors).length > 0) return { type: 'invalid', errors };
  if (!original) return { type: 'create', input: toCreateInput(input) };
  const change = changesFrom(original, input);
  if (Object.keys(change).length === 0) return { type: 'unchanged' };
  return { type: 'update', change, slugChanged: change.slug !== undefined };
}
