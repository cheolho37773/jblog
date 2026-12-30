'use client';

import type { ProjectForm } from '../lib/use-project-form';
import { PeriodLinksCard } from './PeriodLinksCard';
import { ThumbnailCard } from './ThumbnailCard';
import { TechStackField } from './TechStackField';
import { VisibilityCard } from './VisibilityCard';

/** 편집 화면 오른쪽 열: 카드 4장 (지시서 M4-U7 규약 6·8~11). */
export function ProjectSettingsFields({ form }: { form: ProjectForm }) {
  const { saved, values, change } = form;
  return (
    <aside aria-label="프로젝트 설정" className="flex min-w-0 flex-col gap-4">
      <VisibilityCard form={form} />
      <ThumbnailCard form={form} />
      <PeriodLinksCard form={form} />
      <TechStackField
        chosenIds={values.techStackIds}
        onChange={(ids) => change('techStackIds', ids)}
        initialTechs={saved?.techStacks ?? []}
      />
    </aside>
  );
}
