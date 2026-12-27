'use client';

import type { RefObject } from 'react';
import { FormField } from '@/components/admin/FormField';
import { MarkdownBodyEditor } from '@/components/markdown-editor/MarkdownBodyEditor';
import type { MarkdownSourceHandle } from '@/components/markdown-editor/MarkdownSourceInput';
import type { ImageInsertion } from '@/components/markdown-editor/use-image-insertion';
import { lengthOf } from '@/lib/text-length';
import { SUMMARY_MAX_LENGTH } from '../lib/project-form';
import { summaryHelp } from '../lib/project-messages';
import type { ProjectForm } from '../lib/use-project-form';

type ProjectContentFieldsProps = {
  form: ProjectForm;
  sourceRef: RefObject<MarkdownSourceHandle | null>;
  images: ImageInsertion;
};

/** 편집 화면 왼쪽: 제목·한 줄 요약·본문 (지시서 M4-10b 규약 10). */
export function ProjectContentFields({ form, sourceRef, images }: ProjectContentFieldsProps) {
  const { values, errors, idOf, change } = form;
  return (
    <div className="flex min-w-0 flex-col gap-4">
      {/* 글자 수 제한(maxLength)은 걸지 않는다: 브라우저는 이모지를 2자로 세어 서버가 받는 길이를 못 넣는다. */}
      <FormField
        id={idOf('title')}
        label="제목"
        value={values.title}
        error={errors.title}
        onChange={(value) => change('title', value)}
      />
      <FormField
        id={idOf('summary')}
        label="한 줄 요약"
        value={values.summary}
        error={errors.summary}
        help={summaryHelp(lengthOf(values.summary.trim()), SUMMARY_MAX_LENGTH)}
        onChange={(value) => change('summary', value)}
      />
      <MarkdownBodyEditor
        label="본문"
        value={values.contentMd}
        onChange={(value) => change('contentMd', value)}
        locked={false}
        sourceRef={sourceRef}
        images={images}
      />
      {errors.contentMd && (
        <p role="alert" className="text-b5 text-danger">
          {errors.contentMd}
        </p>
      )}
    </div>
  );
}
