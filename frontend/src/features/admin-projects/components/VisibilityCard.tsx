'use client';

import { useId } from 'react';
import { FormField } from '@/components/admin/FormField';
import { PanelCard } from '@/components/admin/ui/PanelCard';
import { Switch } from '@/components/ui/Switch';
import { FIELD_HELP } from '../lib/project-messages';
import type { ProjectForm } from '../lib/use-project-form';

type SwitchRowProps = {
  label: string;
  checked: boolean;
  help?: string;
  onToggle: () => void;
};

/** 이름과 스위치 한 줄. 안내는 aria-describedby로 스위치에 잇는다. 값은 폼에서만 바뀌고 요청은 "저장" 때 간다. */
function SwitchRow({ label, checked, help, onToggle }: SwitchRowProps) {
  const helpId = useId();
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-3">
        <span className="text-b5-medium text-strong">{label}</span>
        <Switch
          checked={checked}
          label={label}
          describedBy={help ? helpId : undefined}
          onToggle={onToggle}
        />
      </div>
      {help && (
        <p id={helpId} className="text-b5 text-muted">
          {help}
        </p>
      )}
    </div>
  );
}

/** 공개 설정 카드 (지시서 M4-U7 규약 8): 공개·Featured 스위치와 주소. */
export function VisibilityCard({ form }: { form: ProjectForm }) {
  const { saved, values, errors, idOf, change } = form;
  return (
    <PanelCard title="공개 설정">
      <SwitchRow
        label="공개"
        checked={values.isPublished}
        onToggle={() => change('isPublished', !values.isPublished)}
      />
      <SwitchRow
        label="Featured"
        checked={values.isFeatured}
        help={FIELD_HELP.featured}
        onToggle={() => change('isFeatured', !values.isFeatured)}
      />
      <FormField
        id={idOf('slug')}
        label="주소"
        value={values.slug}
        error={errors.slug}
        help={saved ? FIELD_HELP.slug : FIELD_HELP.slugNew}
        onChange={(value) => change('slug', value)}
      />
    </PanelCard>
  );
}
