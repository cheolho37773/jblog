'use client';

import { FormField } from '@/components/admin/FormField';
import { PanelCard } from '@/components/admin/ui/PanelCard';
import { FIELD_HELP } from '../lib/project-messages';
import type { ProjectForm } from '../lib/use-project-form';

/** 기간과 링크 카드 (지시서 M4-U7 규약 10). 날짜 두 칸은 768~1023에서만 나란히 둔다(오른쪽 열이 넓어지면 다시 위아래). */
export function PeriodLinksCard({ form }: { form: ProjectForm }) {
  const { values, errors, idOf, change } = form;
  return (
    <PanelCard title="기간과 링크">
      <div className="tablet:grid-cols-2 laptop:grid-cols-1 grid gap-4">
        <FormField
          id={idOf('startedOn')}
          type="date"
          label="시작일"
          value={values.startedOn}
          error={errors.startedOn}
          onChange={(value) => change('startedOn', value)}
        />
        <FormField
          id={idOf('endedOn')}
          type="date"
          label="종료일"
          value={values.endedOn}
          error={errors.endedOn}
          help={FIELD_HELP.endedOn}
          onChange={(value) => change('endedOn', value)}
        />
      </div>
      <FormField
        id={idOf('role')}
        label="역할"
        value={values.role}
        error={errors.role}
        onChange={(value) => change('role', value)}
      />
      <FormField
        id={idOf('githubUrl')}
        label="GitHub 주소"
        value={values.githubUrl}
        error={errors.githubUrl}
        onChange={(value) => change('githubUrl', value)}
      />
      <FormField
        id={idOf('demoUrl')}
        label="데모 주소"
        value={values.demoUrl}
        error={errors.demoUrl}
        onChange={(value) => change('demoUrl', value)}
      />
    </PanelCard>
  );
}
