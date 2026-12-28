'use client';

import { FormField } from '@/components/admin/FormField';
import { ImageUrlField } from '@/components/admin/ImageUrlField';
import { FIELD_HELP } from '../lib/project-messages';
import type { ProjectForm } from '../lib/use-project-form';
import { CheckboxField } from './CheckboxField';
import { TechStackField } from './TechStackField';

const SLUG_PREFIX = '/projects/';
const THUMBNAIL_PREVIEW_CLASS =
  'border-border aspect-video w-full max-w-sm rounded-md border object-cover';

/** 편집 화면 오른쪽: 공개·주소·썸네일·기간·역할·링크·기술스택 (지시서 M4-10b 규약 10·12~15). */
export function ProjectSettingsFields({ form }: { form: ProjectForm }) {
  const { saved, values, errors, idOf, change } = form;
  return (
    <aside aria-label="프로젝트 설정" className="flex min-w-0 flex-col gap-5">
      <div>
        <CheckboxField
          label="공개"
          checked={values.isPublished}
          onChange={(checked) => change('isPublished', checked)}
        />
        <CheckboxField
          label="Featured"
          checked={values.isFeatured}
          help={FIELD_HELP.featured}
          onChange={(checked) => change('isFeatured', checked)}
        />
      </div>
      <FormField
        id={idOf('slug')}
        label="주소"
        prefix={SLUG_PREFIX}
        value={values.slug}
        error={errors.slug}
        help={saved ? undefined : FIELD_HELP.slug}
        onChange={(value) => change('slug', value)}
      />
      <ImageUrlField
        id={idOf('thumbnailUrl')}
        legend="썸네일"
        label="썸네일 URL"
        value={values.thumbnailUrl}
        error={errors.thumbnailUrl}
        onChange={(value) => change('thumbnailUrl', value)}
        previewAlt="썸네일 미리보기"
        previewClassName={THUMBNAIL_PREVIEW_CLASS}
        emptyText={FIELD_HELP.thumbnailEmpty}
        clearLabel="썸네일 지우기"
      />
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
      <TechStackField
        chosenIds={values.techStackIds}
        onChange={(ids) => change('techStackIds', ids)}
        initialTechs={saved?.techStacks ?? []}
      />
    </aside>
  );
}
