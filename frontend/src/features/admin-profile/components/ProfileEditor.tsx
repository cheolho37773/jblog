'use client';

import { useCallback, useId, useState, type FormEvent } from 'react';
import { Notices } from '@/components/admin/Notices';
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
import { ProfileHeader } from './ProfileHeader';
import { ProfilePreview } from './ProfilePreview';
import { ResumeField } from './ResumeField';
import { BasicInfoCard, IntroCard } from './ProfileTextCards';
import { SocialLinksField } from './SocialLinksField';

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

  const textCard = { idOf: id, form, errors, onChange: setField };

  return (
    <form noValidate onSubmit={handleSubmit} className="flex flex-col gap-6">
      <ProfileHeader busy={saving || uploading} saving={saving} />
      <Notices notice={notice} />
      {saved === null && <p className="text-b4 text-muted">{MESSAGES.notEntered}</p>}
      {/* 1024 이상: 오른쪽 34%(최소 288). 미만은 한 열이고 DOM 순서대로 왼쪽 열이 먼저다. */}
      <div className="laptop:grid-cols-[minmax(0,1fr)_max(288px,34%)] grid gap-6">
        <div className="flex min-w-0 flex-col gap-6">
          <AvatarField
            id={id('avatarUrl')}
            value={form.avatarUrl}
            error={errors.avatarUrl}
            onChange={(value) => setField('avatarUrl', value)}
          />
          <BasicInfoCard {...textCard} />
          <IntroCard {...textCard} />
          <SocialLinksField
            idBase={idBase}
            rows={rows}
            errors={rowErrors}
            onAdd={addRow}
            onRemove={removeRow}
            onChange={changeRow}
          />
        </div>
        <aside aria-label="미리보기와 이력서" className="flex min-w-0 flex-col gap-6">
          <ProfilePreview
            name={form.name}
            headline={form.headline}
            intro={form.intro}
            avatarUrl={form.avatarUrl}
            resumeUrl={form.resumeUrl}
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
        </aside>
      </div>
    </form>
  );
}
