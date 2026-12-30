'use client';

import { ChevronDown } from 'lucide-react';
import { useId, useState } from 'react';
import { AdminButton } from '@/components/admin/ui/AdminButton';
import { PanelCard } from '@/components/admin/ui/PanelCard';
import { cn } from '@/lib/cn';
import type { EditorFields } from '../lib/editor-fields';
import {
  HINT_CLASS,
  INLINE_ACTION_CLASS,
  InstantLabel,
  LABEL_CLASS,
  REFLECT_ON_PUBLISH,
  TextField,
  type InstantControls,
} from './panel-fields';

// 주소와 검색 노출 카드 (지시서 M4-U6 규약 14·15).

const CHEVRON_SIZE = 18;

function SlugField({
  slug,
  onChange,
  instant,
}: {
  slug: string;
  onChange: (slug: string) => void;
  instant?: InstantControls;
}) {
  if (!instant) {
    return (
      <TextField
        label="주소(slug)"
        value={slug}
        onChange={onChange}
        hint={<p className={HINT_CLASS}>비워 두면 제목으로 만듭니다.</p>}
      />
    );
  }
  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-2">
        <span className={LABEL_CLASS}>주소(slug)</span>
        <InstantLabel />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-6">
        <p className="text-b5 text-body min-w-0 font-mono wrap-anywhere">/blog/{slug}</p>
        <AdminButton
          variant="text"
          className={INLINE_ACTION_CLASS}
          disabled={instant.disabled}
          onClick={instant.onChangeSlug}
        >
          주소 변경
        </AdminButton>
      </div>
    </div>
  );
}

type SeoFieldsProps = {
  fields: EditorFields;
  onEdit: (patch: Partial<EditorFields>) => void;
  reflectsOnPublish: boolean;
};

/** 처음에는 닫혀 있다. 값은 에디터가 들고 있어 닫혀 있어도 저장 요청에 그대로 들어간다. */
function SeoFields({ fields, onEdit, reflectsOnPublish }: SeoFieldsProps) {
  const [open, setOpen] = useState(false);
  const regionId = useId();
  const reflectHint = reflectsOnPublish ? (
    <p className={HINT_CLASS}>{REFLECT_ON_PUBLISH}</p>
  ) : undefined;
  return (
    <div className="border-admin-line border-t pt-2">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={regionId}
        onClick={() => setOpen((current) => !current)}
        className="text-b5-medium text-strong hover:text-primary-text flex min-h-11 w-full items-center justify-between gap-2 text-left"
      >
        SEO 제목과 설명
        <ChevronDown
          aria-hidden="true"
          size={CHEVRON_SIZE}
          className={cn('shrink-0', open && 'rotate-180')}
        />
      </button>
      <div id={regionId} hidden={!open}>
        <div className="flex flex-col gap-4 pt-2">
          <TextField
            label="SEO 제목"
            value={fields.seoTitle}
            onChange={(seoTitle) => onEdit({ seoTitle })}
            hint={reflectHint}
          />
          <TextField
            label="SEO 설명"
            value={fields.seoDescription}
            multiline
            onChange={(seoDescription) => onEdit({ seoDescription })}
            hint={reflectHint}
          />
        </div>
      </div>
    </div>
  );
}

export function AddressSeoCard({
  instant,
  ...seoProps
}: SeoFieldsProps & { instant?: InstantControls }) {
  const { fields, onEdit } = seoProps;
  return (
    <PanelCard title="주소와 검색 노출">
      <SlugField slug={fields.slug} onChange={(slug) => onEdit({ slug })} instant={instant} />
      <SeoFields {...seoProps} />
    </PanelCard>
  );
}
