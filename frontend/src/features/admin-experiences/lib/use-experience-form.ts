'use client';

import { useId, useState } from 'react';
import {
  planExperienceSave,
  toFormInput,
  type ExperienceFormErrors,
  type ExperienceFormInput,
  type ExperienceSavePlan,
} from './experience-form';
import type { AdminExperience } from './experience-api';

type FieldName = keyof ExperienceFormInput;

/** 화면 위에서부터의 순서. 첫 오류 필드로 포커스를 옮길 때 이 순서로 찾는다. */
const FOCUS_ORDER = [
  'company',
  'role',
  'logoUrl',
  'startedOn',
  'endedOn',
  'description',
] as const satisfies readonly FieldName[];

/** 이 필드를 고치면 종료일 오류도 함께 지운다(시작일·종료일·진행 중은 서로 얽혀 있다). */
const PERIOD_FIELDS: readonly FieldName[] = ['startedOn', 'endedOn', 'isCurrent'];

/** field를 고쳤을 때 더 이상 맞지 않는 오류를 뺀다: 그 필드 자신의 것, 기간 필드면 종료일의 것도. */
function withoutErrorsFixedBy(
  errors: ExperienceFormErrors,
  field: FieldName,
): ExperienceFormErrors {
  const next = { ...errors };
  delete next[field as keyof ExperienceFormErrors];
  if (PERIOD_FIELDS.includes(field)) delete next.endedOn;
  return next;
}

/**
 * 경력 폼의 입력값·필드 오류. original은 창을 연 때의 값이라 저장하는 동안 목록이 바뀌어도 이 창의 기준은 그대로다.
 * submit은 검사해서 계획을 돌려주고, 틀렸으면 오류를 보이고 첫 오류 필드로 포커스를 옮긴다.
 */
export function useExperienceForm(original: AdminExperience | undefined) {
  const base = useId();
  const [values, setValues] = useState(() => toFormInput(original));
  const [errors, setErrors] = useState<ExperienceFormErrors>({});

  /** 입력 요소의 id. 첫 오류 필드로 포커스를 옮길 때 이 id로 찾는다. */
  const idOf = (field: FieldName) => `${base}-${field}`;

  function change<Field extends FieldName>(field: Field, value: ExperienceFormInput[Field]) {
    setValues((current) => ({ ...current, [field]: value }));
    setErrors((current) => withoutErrorsFixedBy(current, field));
  }

  function submit(): ExperienceSavePlan {
    const plan = planExperienceSave(original, values);
    setErrors(plan.type === 'invalid' ? plan.errors : {});
    if (plan.type === 'invalid') {
      const first = FOCUS_ORDER.find((field) => plan.errors[field] !== undefined);
      if (first) document.getElementById(idOf(first))?.focus();
    }
    return plan;
  }

  return { values, errors, idOf, change, submit };
}
