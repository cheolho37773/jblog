'use client';

import { useId, useRef, useState, type FormEvent } from 'react';
import { FormField } from '@/components/admin/FormField';
import { ImageUrlField } from '@/components/admin/ImageUrlField';
import { useFocusReturn } from '@/components/admin/useFocusReturn';
import { Button } from '@/components/ui/Button';
import {
  ExperienceApiError,
  type AdminExperience,
  type ExperienceCreateInput,
  type ExperiencePatch,
} from '../lib/experience-api';
import { MESSAGES } from '../lib/experience-messages';
import { useExperienceForm } from '../lib/use-experience-form';

const HTTP_BAD_REQUEST = 400;
const DESCRIPTION_ROWS = 6;
const LOGO_PREVIEW_CLASS = 'border-border size-12 shrink-0 rounded-md border object-contain';

/** 화면이 보낼 일. create는 새 경력, update는 바뀐 필드만이다. */
export type ExperienceSaveRequest =
  { type: 'create'; input: ExperienceCreateInput } | { type: 'update'; change: ExperiencePatch };

type ExperienceFormDialogProps = {
  /** 있으면 편집, 없으면 새 경력. 창을 연 때의 값이며 바뀐 필드를 가리는 기준이다. */
  experience?: AdminExperience;
  /** 성공(또는 화면이 창을 닫기로 한 실패)이면 resolve, 그 밖의 실패는 throw해 이 창이 창 안내로 보인다. */
  onSave: (request: ExperienceSaveRequest) => Promise<void>;
  onClose: () => void;
};

/** 서버 거부를 창 안내 문구로 바꾼다. 401이면 로그인으로 가는 중이라 아무것도 보이지 않는다. */
function failureAlert(error: unknown): string {
  if (!(error instanceof ExperienceApiError)) return MESSAGES.saveFailed;
  if (error.isSignedOut) return '';
  return error.status === HTTP_BAD_REQUEST ? MESSAGES.badRequest : MESSAGES.saveFailed;
}

/**
 * 새 경력·경력 편집 모달 (지시서 M4-09 규약 7~13). 편집은 바뀐 필드만 보내고, 바뀐 것이 없으면 요청 없이 닫는다.
 * 창이 길어져도 화면 안에서 스크롤되어 저장 버튼까지 갈 수 있다(max-h·overflow-y).
 */
export function ExperienceFormDialog({ experience, onSave, onClose }: ExperienceFormDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const periodHelpId = useId();
  const form = useExperienceForm(experience);
  const [alert, setAlert] = useState('');
  const [saving, setSaving] = useState(false);
  const { values, errors, idOf, change } = form;

  useFocusReturn(dialogRef, true);

  async function send(request: ExperienceSaveRequest) {
    setSaving(true);
    setAlert('');
    try {
      await onSave(request);
    } catch (error) {
      setAlert(failureAlert(error));
    } finally {
      setSaving(false);
    }
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    const plan = form.submit();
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
          {experience ? '경력 편집' : '새 경력'}
        </h2>
        <FormField
          id={idOf('company')}
          label="회사"
          value={values.company}
          error={errors.company}
          onChange={(value) => change('company', value)}
        />
        <FormField
          id={idOf('role')}
          label="직함"
          value={values.role}
          error={errors.role}
          onChange={(value) => change('role', value)}
        />
        <ImageUrlField
          id={idOf('logoUrl')}
          legend="로고"
          label="로고 URL"
          value={values.logoUrl}
          error={errors.logoUrl}
          onChange={(value) => change('logoUrl', value)}
          previewAlt="로고 미리보기"
          previewClassName={LOGO_PREVIEW_CLASS}
          emptyText={MESSAGES.logoEmpty}
          clearLabel="로고 지우기"
        />
        <div className="grid gap-4 tablet:grid-cols-2">
          <FormField
            id={idOf('startedOn')}
            type="date"
            label="시작일"
            value={values.startedOn}
            error={errors.startedOn}
            describedBy={periodHelpId}
            onChange={(value) => change('startedOn', value)}
          />
          <FormField
            id={idOf('endedOn')}
            type="date"
            label="종료일"
            // 진행 중이면 입력해 둔 값은 상태에 남기고 화면만 비운다(껐을 때 돌아오게).
            value={values.isCurrent ? '' : values.endedOn}
            disabled={values.isCurrent}
            error={errors.endedOn}
            onChange={(value) => change('endedOn', value)}
          />
        </div>
        <p id={periodHelpId} className="text-b5 text-muted">
          {MESSAGES.periodHelp}
        </p>
        <label className="text-b5 text-body flex min-h-11 items-center gap-2">
          <input
            type="checkbox"
            checked={values.isCurrent}
            onChange={(event) => change('isCurrent', event.target.checked)}
          />
          현재 진행 중
        </label>
        <FormField
          id={idOf('description')}
          label="설명"
          rows={DESCRIPTION_ROWS}
          value={values.description}
          error={errors.description}
          onChange={(value) => change('description', value)}
        />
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
