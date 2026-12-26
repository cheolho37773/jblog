'use client';

import { useState } from 'react';
import { FormField } from '@/components/admin/FormField';
import { ImagePickerDialog } from '@/components/admin/ImagePickerDialog';
import { Button } from '@/components/ui/Button';
import { displayableMediaUrl } from '@/lib/media/media-url';

const PICKER_BUTTON_CLASS = 'text-b5-medium px-3 py-1.5';

type ImageUrlFieldProps = {
  /** 주소 입력의 id. 첫 오류 필드로 포커스를 옮길 때 이 id로 찾는다. */
  id: string;
  legend: string;
  /** 주소 입력의 라벨. */
  label: string;
  value: string;
  error?: string;
  onChange: (value: string) => void;
  previewAlt: string;
  previewClassName: string;
  /** 값이 비어 미리보기가 없을 때 보이는 안내. */
  emptyText: string;
  clearLabel: string;
};

/**
 * 이미지 주소 입력·이미지 선택 창·지우기·미리보기를 한 묶음으로 그린다(아바타·경력 로고가 함께 쓴다).
 * 미리보기는 미디어 주소 규칙을 통과한 값일 때만 그린다.
 */
export function ImageUrlField({
  id,
  legend,
  label,
  value,
  error,
  onChange,
  previewAlt,
  previewClassName,
  emptyText,
  clearLabel,
}: ImageUrlFieldProps) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const previewUrl = displayableMediaUrl(value);

  return (
    <fieldset className="flex min-w-0 flex-col gap-3">
      <legend className="text-b5-medium text-strong mb-3">{legend}</legend>
      {previewUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- 직접 입력한 주소일 수 있어 최적화 대상이 아니다
        <img src={previewUrl} alt={previewAlt} className={previewClassName} />
      ) : (
        <p className="text-b5 text-muted">{emptyText}</p>
      )}
      <FormField id={id} label={label} value={value} error={error} onChange={onChange} />
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          className={PICKER_BUTTON_CLASS}
          onClick={() => setPickerOpen(true)}
        >
          이미지 선택
        </Button>
        <Button
          variant="outline"
          className={PICKER_BUTTON_CLASS}
          disabled={value === ''}
          onClick={() => onChange('')}
        >
          {clearLabel}
        </Button>
      </div>
      {pickerOpen && (
        <ImagePickerDialog
          onSelect={(media) => {
            onChange(media.url);
            setPickerOpen(false);
          }}
          onClose={() => setPickerOpen(false)}
        />
      )}
    </fieldset>
  );
}
