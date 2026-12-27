'use client';

import { useId, useRef, useState, type RefObject } from 'react';
import type { MarkdownSourceHandle } from '@/components/markdown-editor/MarkdownSourceInput';
import type { AdminProject } from './project-api';
import {
  planProjectSave,
  toFormInput,
  type ProjectFieldName,
  type ProjectFormErrors,
  type ProjectFormInput,
  type ProjectTextField,
} from './project-form';
import { FORM_ERRORS } from './project-messages';

/** 화면 위에서부터의 순서. 첫 오류 필드로 포커스를 옮길 때 이 순서로 찾는다. */
const FOCUS_ORDER = [
  'title',
  'summary',
  'contentMd',
  'slug',
  'thumbnailUrl',
  'startedOn',
  'endedOn',
  'role',
  'githubUrl',
  'demoUrl',
] as const satisfies readonly ProjectTextField[];

/** values로 고쳤을 때 더 이상 맞지 않는 오류를 뺀다: 고친 필드 자신, 시작일·종료일은 서로, 공개를 끄면 썸네일 필수 오류. */
function withoutErrorsFixedBy(
  errors: ProjectFormErrors,
  field: ProjectFieldName,
  values: ProjectFormInput,
): ProjectFormErrors {
  const next = { ...errors };
  delete next[field as ProjectTextField];
  if (field === 'startedOn') delete next.endedOn;
  if (field === 'endedOn') delete next.startedOn;
  if (!values.isPublished && next.thumbnailUrl === FORM_ERRORS.thumbnailRequired) {
    delete next.thumbnailUrl;
  }
  return next;
}

/**
 * 프로젝트 폼의 입력값·필드 오류·저장 기준 (지시서 M4-10b 규약 16·17·20·27).
 * initial은 화면을 열 때의 값이고, 다시 불러온 값은 입력을 바꾸지 않는다. 저장 기준(saved)은 저장에 성공한 응답으로만 바뀐다.
 */
export function useProjectForm(
  initial: AdminProject | undefined,
  sourceRef: RefObject<MarkdownSourceHandle | null>,
) {
  const base = useId();
  const [saved, setSaved] = useState(initial);
  const [values, setValues] = useState(() => toFormInput(initial));
  const [errors, setErrors] = useState<ProjectFormErrors>({});
  // 늦게 온 응답·단축키가 렌더 때의 낡은 값으로 판단하지 않게, 지금 값을 state와 함께 갱신해 둔다.
  const latest = useRef({ saved, values });
  /** 주소 입력을 고친 횟수. 값만 비교하면 입력했다가 지운 것을 손대지 않은 것과 구분할 수 없다. */
  const slugEditCount = useRef(0);

  /** 입력 요소의 id. 첫 오류 필드로 포커스를 옮길 때 이 id로 찾는다(본문은 CodeMirror라 핸들로 옮긴다). */
  const idOf = (field: ProjectTextField) => `${base}-${field}`;

  function change<Field extends ProjectFieldName>(field: Field, value: ProjectFormInput[Field]) {
    const next = { ...latest.current.values, [field]: value };
    latest.current.values = next;
    if (field === 'slug') slugEditCount.current += 1;
    setValues(next);
    setErrors((current) => withoutErrorsFixedBy(current, field, next));
  }

  function showErrors(nextErrors: ProjectFormErrors) {
    setErrors(nextErrors);
    const first = FOCUS_ORDER.find((field) => nextErrors[field] !== undefined);
    if (first === 'contentMd') sourceRef.current?.focus();
    else if (first) document.getElementById(idOf(first))?.focus();
  }

  /** 지금 입력을 검사해 저장 계획을 돌려준다. 틀렸으면 오류를 보이고 첫 오류 필드로 포커스를 옮긴다. */
  function submit() {
    const plan = planProjectSave(latest.current.saved, latest.current.values);
    showErrors(plan.type === 'invalid' ? plan.errors : {});
    return plan;
  }

  /** 저장 응답을 새 비교 기준으로 삼는다. 입력은 건드리지 않아 요청 중 고친 것이 "저장되지 않은 변경"으로 남는다. */
  function acceptSaved(project: AdminProject) {
    latest.current.saved = project;
    setSaved(project);
  }

  /** 주소를 비운 채 저장을 보낼 때 부른다. 돌려주는 함수는 그 뒤 주소를 고치지 않았을 때만 서버가 만든 주소로 채운다. */
  function trackBlankSlug() {
    const countWhenSent = slugEditCount.current;
    return (serverSlug: string) => {
      if (slugEditCount.current === countWhenSent) change('slug', serverSlug);
    };
  }

  return {
    saved,
    /** 렌더를 기다리지 않은 지금의 저장 기준. */
    currentSaved: () => latest.current.saved,
    values,
    errors,
    idOf,
    change,
    showErrors,
    submit,
    acceptSaved,
    trackBlankSlug,
  };
}

export type ProjectForm = ReturnType<typeof useProjectForm>;
