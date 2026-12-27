'use client';

import { useId, useRef, useState, type FormEvent } from 'react';
import { useFocusReturn } from '@/components/admin/useFocusReturn';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import {
  TechStackApiError,
  type AdminTechStack,
  type TechStackCreateInput,
  type TechStackPatch,
} from '../lib/tech-stack-api';
import {
  planTechStackSave,
  type TechStackFormErrors,
  type TechStackFormInput,
} from '../lib/tech-stack-form';
import { MESSAGES } from '../lib/tech-stack-messages';
import type { TechStackScopeView } from '../lib/tech-stack-scope-view';
import { useTechIconSearch } from '../lib/use-tech-icon-search';
import { LogoSearchField } from './LogoSearchField';

const HTTP_CONFLICT = 409;
const NAME_TAKEN_CODE = 'TECH_STACK_NAME_TAKEN';
const SLUG_TAKEN_CODE = 'TECH_STACK_SLUG_TAKEN';
const SLUG_HINT = '비우면 이름으로 만듭니다';

/** 화면이 보낼 일. create는 새 기술, update는 바뀐 필드만이다. */
export type TechStackSaveRequest =
  { type: 'create'; input: TechStackCreateInput } | { type: 'update'; change: TechStackPatch };

type TechStackFormDialogProps = {
  view: TechStackScopeView;
  /** 있으면 편집, 없으면 새 기술. */
  techStack?: AdminTechStack;
  /** 성공(또는 화면이 창을 닫기로 한 실패)이면 resolve, 그 밖의 실패는 throw해 이 창이 필드·창 안내로 보인다. */
  onSave: (request: TechStackSaveRequest) => Promise<void>;
  onClose: () => void;
};

/** 서버 거부를 필드 오류 또는 창 안내로 바꾼다. 401이면 로그인으로 가는 중이라 아무것도 보이지 않는다. */
function failureOf(error: unknown): { fields?: TechStackFormErrors; alert?: string } {
  if (!(error instanceof TechStackApiError)) return { alert: MESSAGES.saveFailed };
  if (error.isSignedOut) return {};
  if (error.status === HTTP_CONFLICT && error.code === NAME_TAKEN_CODE) {
    return { fields: { name: MESSAGES.nameTaken } };
  }
  if (error.status === HTTP_CONFLICT && error.code === SLUG_TAKEN_CODE) {
    return { fields: { slug: MESSAGES.slugTaken } };
  }
  return { alert: MESSAGES.saveFailed };
}

const NEW_TECH_STACK_VALUES: TechStackFormInput = {
  name: '',
  slug: '',
  iconKey: '',
  showOnHome: true,
};

const initialValues = (techStack: AdminTechStack | undefined): TechStackFormInput =>
  techStack
    ? {
        name: techStack.name,
        slug: techStack.slug,
        iconKey: techStack.iconKey,
        showOnHome: techStack.showOnHome,
      }
    : NEW_TECH_STACK_VALUES;

function TextFields({
  values,
  errors,
  showSlugHint,
  onChange,
}: {
  values: TechStackFormInput;
  errors: TechStackFormErrors;
  /** 새 기술에서만 "비우면 이름으로 만듭니다"를 보인다(편집은 slug를 비울 수 없다). */
  showSlugHint: boolean;
  onChange: (patch: Partial<TechStackFormInput>) => void;
}) {
  const slugHintId = useId();
  return (
    <>
      <Input
        label="이름"
        value={values.name}
        error={errors.name}
        onChange={(event) => onChange({ name: event.target.value })}
      />
      <div className="flex flex-col gap-2">
        <Input
          label="slug"
          value={values.slug}
          error={errors.slug}
          aria-describedby={showSlugHint ? slugHintId : undefined}
          onChange={(event) => onChange({ slug: event.target.value })}
        />
        {showSlugHint && (
          <p id={slugHintId} className="text-b5 text-muted">
            {SLUG_HINT}
          </p>
        )}
      </div>
    </>
  );
}

/**
 * 새 기술·기술 편집 모달 (지시서 M4-08a 규약 9~12·15). 편집은 바뀐 필드만 보내고, 바뀐 것이 없으면 요청 없이 닫는다.
 * 창이 길어져도 화면 안에서 스크롤되어 저장 버튼까지 갈 수 있다(max-h·overflow-y).
 */
export function TechStackFormDialog({
  view,
  techStack,
  onSave,
  onClose,
}: TechStackFormDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [values, setValues] = useState(() => initialValues(techStack));
  const [errors, setErrors] = useState<TechStackFormErrors>({});
  const [alert, setAlert] = useState('');
  const [saving, setSaving] = useState(false);
  const logoSearch = useTechIconSearch(values.iconKey);

  useFocusReturn(dialogRef, true);

  const change = (patch: Partial<TechStackFormInput>) =>
    setValues((current) => ({ ...current, ...patch }));

  async function send(request: TechStackSaveRequest) {
    setSaving(true);
    setAlert('');
    try {
      await onSave(request);
    } catch (error) {
      const failure = failureOf(error);
      setErrors(failure.fields ?? {});
      setAlert(failure.alert ?? '');
    } finally {
      setSaving(false);
    }
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    const plan = planTechStackSave(techStack, values, view.showsHome);
    setErrors(plan.type === 'invalid' ? plan.errors : {});
    if (plan.type === 'create') void send({ type: 'create', input: plan.input });
    else if (plan.type === 'update') void send({ type: 'update', change: plan.change });
    else if (plan.type === 'unchanged') onClose();
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={onClose}
      className="bg-surface text-body border-border shadow-md backdrop:bg-overlay m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-lg border p-6"
    >
      <form noValidate onSubmit={handleSubmit} className="flex flex-col gap-4">
        <h2 id={titleId} className="text-h4 text-strong">
          {techStack ? '기술 편집' : '새 기술'}
        </h2>
        <TextFields values={values} errors={errors} showSlugHint={!techStack} onChange={change} />
        <LogoSearchField
          value={values.iconKey}
          error={errors.iconKey}
          search={logoSearch.state}
          onType={(iconKey) => {
            change({ iconKey });
            logoSearch.search(iconKey);
          }}
          onPick={(iconKey) => {
            logoSearch.settle();
            change({ iconKey });
          }}
        />
        {view.showsHome && (
          <label className="text-b5 text-body flex min-h-11 items-center gap-2">
            <input
              type="checkbox"
              checked={values.showOnHome}
              onChange={(event) => change({ showOnHome: event.target.checked })}
            />
            Home 노출
          </label>
        )}
        {alert && (
          <p role="alert" className="text-b5 text-danger">
            {alert}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="outline" className="px-4 py-2" onClick={onClose}>
            취소
          </Button>
          <Button type="submit" variant="primary" className="px-4 py-2" disabled={saving}>
            저장
          </Button>
        </div>
      </form>
    </dialog>
  );
}
