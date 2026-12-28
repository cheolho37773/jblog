'use client';

import { useCallback, useId, useState, type FormEvent } from 'react';
import { Notices } from '@/components/admin/Notices';
import { Button } from '@/components/ui/Button';
import { fieldId, firstErrorId } from '../lib/profile-field-order';
import type { AdminProfile } from '../lib/profile-api';
import { isFormDirty, planProfileSave } from '../lib/profile-form';
import { MESSAGES } from '../lib/profile-messages';
import { useMountedRef } from '../lib/use-mounted-ref';
import { useNotice } from '@/components/admin/use-notice';
import { useUnloadWarning } from '@/components/admin/use-unload-warning';
import { useProfileForm } from '../lib/use-profile-form';
import { useProfileSave } from '../lib/use-profile-save';
import { useResumeUpload } from '../lib/use-resume-upload';
import { AvatarField } from './AvatarField';
import { FormField } from '@/components/admin/FormField';
import { ResumeField } from './ResumeField';
import { SocialLinksField } from './SocialLinksField';

const SHORT_TEXTAREA_ROWS = 3;
const BIO_TEXTAREA_ROWS = 8;

type ProfileEditorProps = {
  /** 처음 불러온 프로필(아직 없으면 null). 폼은 이 값으로 한 번만 채운다. */
  initial: AdminProfile | null;
};

/** 프로필 입력 폼 (지시서 M4-08b). 값·저장·PDF 올리기는 훅이 맡고 이 컴포넌트는 조립만 한다. */
export function ProfileEditor({ initial }: ProfileEditorProps) {
  const idBase = useId();
  const mounted = useMountedRef();
  const { notice, notify } = useNotice();
  // 저장 기준: 처음 불러온 값, 저장에 성공한 뒤에는 그 응답. 다시 불러온 값으로는 바뀌지 않는다.
  const [saved, setSaved] = useState(initial);
  const {
    form,
    rows,
    errors,
    rowErrors,
    setField,
    applySaved,
    showErrors,
    addRow,
    removeRow,
    changeRow,
  } = useProfileForm(initial);

  const handleSaved = useCallback(
    (response: AdminProfile, submitted: typeof form) => {
      setSaved(response);
      applySaved(response, submitted);
    },
    [applySaved],
  );
  const { saving, save } = useProfileSave({ notify, mounted, onSaved: handleSaved });
  const handleUploaded = useCallback((url: string) => setField('resumeUrl', url), [setField]);
  const { uploading, upload } = useResumeUpload({ notify, mounted, onUploaded: handleUploaded });

  useUnloadWarning(saving || uploading || isFormDirty(saved, form));

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (saving || uploading) return;
    notify.clear();
    const plan = planProfileSave(saved, form);
    if (plan.type === 'invalid') {
      showErrors(plan.errors);
      const rowKeys = rows.map((row) => row.key);
      document.getElementById(firstErrorId(idBase, plan.errors, rowKeys) ?? '')?.focus();
    } else if (plan.type === 'unchanged') {
      notify.status(MESSAGES.unchanged);
    } else {
      void save(plan.input, form);
    }
  }

  const id = (field: Parameters<typeof fieldId>[1]) => fieldId(idBase, field);

  return (
    <form noValidate onSubmit={handleSubmit} className="flex flex-col gap-6">
      {saved === null && <p className="text-b4 text-muted">{MESSAGES.notEntered}</p>}
      <div className="tablet:grid-cols-2 grid gap-4">
        <FormField
          id={id('name')}
          label="이름"
          value={form.name}
          error={errors.name}
          onChange={(value) => setField('name', value)}
        />
        <FormField
          id={id('title')}
          label="직함"
          value={form.title}
          error={errors.title}
          onChange={(value) => setField('title', value)}
        />
      </div>
      <FormField
        id={id('headline')}
        label="Hero 헤드라인"
        rows={SHORT_TEXTAREA_ROWS}
        value={form.headline}
        error={errors.headline}
        help={MESSAGES.headlineHelp}
        onChange={(value) => setField('headline', value)}
      />
      <FormField
        id={id('intro')}
        label="소개문"
        rows={SHORT_TEXTAREA_ROWS}
        value={form.intro}
        error={errors.intro}
        help={MESSAGES.introHelp}
        onChange={(value) => setField('intro', value)}
      />
      <FormField
        id={id('bio')}
        label="Bio"
        rows={BIO_TEXTAREA_ROWS}
        value={form.bio}
        error={errors.bio}
        help={MESSAGES.bioHelp}
        onChange={(value) => setField('bio', value)}
      />
      <FormField
        id={id('email')}
        label="이메일"
        inputMode="email"
        value={form.email}
        error={errors.email}
        onChange={(value) => setField('email', value)}
      />
      <AvatarField
        id={id('avatarUrl')}
        value={form.avatarUrl}
        error={errors.avatarUrl}
        onChange={(value) => setField('avatarUrl', value)}
      />
      <ResumeField
        id={id('resumeUrl')}
        value={form.resumeUrl}
        error={errors.resumeUrl}
        uploading={uploading}
        saving={saving}
        onChange={(value) => setField('resumeUrl', value)}
        onFile={(file) => void upload(file)}
      />
      <SocialLinksField
        idBase={idBase}
        rows={rows}
        errors={rowErrors}
        onAdd={addRow}
        onRemove={removeRow}
        onChange={changeRow}
      />
      <div className="flex flex-col gap-3">
        <Notices notice={notice} />
        <div>
          <Button
            type="submit"
            variant="primary"
            className="px-6 py-3"
            disabled={saving || uploading}
          >
            {saving ? '저장 중…' : '저장'}
          </Button>
        </div>
      </div>
    </form>
  );
}
