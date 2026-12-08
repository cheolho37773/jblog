'use client';

import { useId, useRef, useState, type FormEvent } from 'react';
import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { useFocusReturn } from '@/components/admin/useFocusReturn';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { CategoryApiError, type AdminCategory } from '../lib/category-api';
import { planSave, type CategoryFormErrors, type CategoryFormInput } from '../lib/category-form';
import { DEACTIVATE_TITLE, deactivateDescription, MESSAGES } from '../lib/category-messages';

const HTTP_CONFLICT = 409;
const NAME_TAKEN_CODE = 'CATEGORY_NAME_TAKEN';
const SLUG_TAKEN_CODE = 'CATEGORY_SLUG_TAKEN';
const SLUG_HINT = '비우면 이름으로 만듭니다';

type Change = { name?: string; slug?: string; isActive?: boolean };

/** 화면이 보낼 일. create는 새 카테고리, update는 바뀐 필드만이다. */
export type CategorySaveRequest =
  | { type: 'create'; input: { name: string; slug?: string; isActive: boolean } }
  | { type: 'update'; change: Change };

type CategoryFormDialogProps = {
  /** 있으면 편집, 없으면 새 카테고리. */
  category?: AdminCategory;
  /** 성공(또는 화면이 창을 닫기로 한 실패)이면 resolve, 그 밖의 실패는 throw해 이 창이 필드·창 안내로 보인다. */
  onSave: (request: CategorySaveRequest) => Promise<void>;
  onClose: () => void;
};

/** 서버 거부를 필드 오류 또는 창 안내로 바꾼다. 401이면 로그인으로 가는 중이라 아무것도 보이지 않는다. */
function failureOf(error: unknown): { fields?: CategoryFormErrors; alert?: string } {
  if (!(error instanceof CategoryApiError)) return { alert: MESSAGES.saveFailed };
  if (error.isSignedOut) return {};
  if (error.status === HTTP_CONFLICT && error.code === NAME_TAKEN_CODE) {
    return { fields: { name: MESSAGES.nameTaken } };
  }
  if (error.status === HTTP_CONFLICT && error.code === SLUG_TAKEN_CODE) {
    return { fields: { slug: MESSAGES.slugTaken } };
  }
  return { alert: MESSAGES.saveFailed };
}

const NEW_CATEGORY_VALUES: CategoryFormInput = { name: '', slug: '', isActive: true };

const initialValues = (category: AdminCategory | undefined): CategoryFormInput =>
  category
    ? { name: category.name, slug: category.slug, isActive: category.isActive }
    : NEW_CATEGORY_VALUES;

function FormFields({
  values,
  errors,
  showSlugHint,
  onChange,
}: {
  values: CategoryFormInput;
  errors: CategoryFormErrors;
  /** 새 카테고리에서만 "비우면 이름으로 만듭니다"를 보인다(편집은 slug를 비울 수 없다). */
  showSlugHint: boolean;
  onChange: (patch: Partial<CategoryFormInput>) => void;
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
      <label className="text-b5 text-body flex min-h-11 items-center gap-2">
        <input
          type="checkbox"
          checked={values.isActive}
          onChange={(event) => onChange({ isActive: event.target.checked })}
        />
        활성
      </label>
    </>
  );
}

/**
 * 새 카테고리·카테고리 편집 모달 (지시서 M3-18 규약 7~9). 편집은 바뀐 필드만 보내고, 바뀐 것이 없으면 요청 없이 닫는다.
 * 활성을 끄고 저장할 때 글이 있으면 같은 확인창을 거친다. 확인창을 취소하면 이 창으로 돌아와 입력한 값을 그대로 둔다.
 */
export function CategoryFormDialog({ category, onSave, onClose }: CategoryFormDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [values, setValues] = useState(() => initialValues(category));
  const [errors, setErrors] = useState<CategoryFormErrors>({});
  const [alert, setAlert] = useState('');
  const [saving, setSaving] = useState(false);
  const [pendingChange, setPendingChange] = useState<Change | null>(null);

  useFocusReturn(dialogRef, true);

  async function send(request: CategorySaveRequest) {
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
    const plan = planSave(category, values);
    setErrors(plan.type === 'invalid' ? plan.errors : {});
    if (plan.type === 'create') void send({ type: 'create', input: plan.input });
    else if (plan.type === 'unchanged') onClose();
    else if (plan.type === 'update' && plan.hidesPosts) setPendingChange(plan.change);
    else if (plan.type === 'update') void send({ type: 'update', change: plan.change });
  }

  function confirmDeactivate() {
    if (!pendingChange) return;
    const change = pendingChange;
    setPendingChange(null);
    void send({ type: 'update', change });
  }

  return (
    <>
      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        onClose={onClose}
        className="bg-surface text-body border-border shadow-md backdrop:bg-overlay m-auto w-full max-w-md rounded-lg border p-6"
      >
        <form noValidate onSubmit={handleSubmit} className="flex flex-col gap-4">
          <h2 id={titleId} className="text-h4 text-strong">
            {category ? '카테고리 편집' : '새 카테고리'}
          </h2>
          <FormFields
            values={values}
            errors={errors}
            showSlugHint={!category}
            onChange={(patch) => setValues((current) => ({ ...current, ...patch }))}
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
      {pendingChange && category && (
        <ConfirmDialog
          title={DEACTIVATE_TITLE}
          description={deactivateDescription(category.postCount)}
          onConfirm={confirmDeactivate}
          onCancel={() => setPendingChange(null)}
        />
      )}
    </>
  );
}
