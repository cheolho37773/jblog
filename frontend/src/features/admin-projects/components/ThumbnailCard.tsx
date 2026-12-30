'use client';

import { ImageUrlField } from '@/components/admin/ImageUrlField';
import { PanelCard } from '@/components/admin/ui/PanelCard';
import { FIELD_HELP } from '../lib/project-messages';
import type { ProjectForm } from '../lib/use-project-form';

const THUMBNAIL_FRAME_CLASS = 'aspect-video w-full';
const THUMBNAIL_PREVIEW_CLASS = `${THUMBNAIL_FRAME_CLASS} rounded-admin-control border-admin-line border object-cover`;

/** 썸네일 카드 (지시서 M4-U7 규약 9): 16:9 미리보기 → 버튼 → 주소 입력. */
export function ThumbnailCard({ form }: { form: ProjectForm }) {
  const { values, errors, idOf, change } = form;
  return (
    <PanelCard title="썸네일">
      <ImageUrlField
        id={idOf('thumbnailUrl')}
        legend="썸네일"
        hideLegend
        label="썸네일 URL"
        value={values.thumbnailUrl}
        error={errors.thumbnailUrl}
        onChange={(value) => change('thumbnailUrl', value)}
        previewAlt="썸네일 미리보기"
        previewClassName={THUMBNAIL_PREVIEW_CLASS}
        placeholderClassName={THUMBNAIL_FRAME_CLASS}
        emptyText={FIELD_HELP.thumbnailEmpty}
        clearLabel="썸네일 지우기"
      />
    </PanelCard>
  );
}
