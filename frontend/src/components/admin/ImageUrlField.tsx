'use client';

import { Image as ImageIcon, ImagePlus } from 'lucide-react';
import { useId, useState } from 'react';
import { FormField } from '@/components/admin/FormField';
import { ImagePickerDialog } from '@/components/admin/ImagePickerDialog';
import { AdminButton } from '@/components/admin/ui/AdminButton';
import { cn } from '@/lib/cn';
import { displayableMediaUrl } from '@/lib/media/media-url';

const PLACEHOLDER_ICON_SIZE = 24;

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
  /** 범례를 화면에서 숨기고 스크린리더만 읽게 한다(카드 제목이 이미 같은 이름일 때). */
  hideLegend?: boolean;
  /** 주면 값이 없을 때 이 크기의 점선 상자를 안내 글자 위에 그린다. */
  placeholderClassName?: string;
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
  hideLegend,
  placeholderClassName,
}: ImageUrlFieldProps) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const pickButtonId = useId();
  const previewUrl = displayableMediaUrl(value);

  function clear() {
    onChange('');
    // 지우기는 값이 비면 꺼지므로 키보드 포커스를 옆 버튼으로 옮긴다.
    document.getElementById(pickButtonId)?.focus();
  }

  return (
    <fieldset className="flex min-w-0 flex-col gap-3">
      <legend className={cn('text-b5-medium text-strong mb-3', hideLegend && 'sr-only')}>
        {legend}
      </legend>
      {previewUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- 직접 입력한 주소일 수 있어 최적화 대상이 아니다
        <img src={previewUrl} alt={previewAlt} className={previewClassName} />
      ) : (
        <>
          {placeholderClassName && (
            <div
              aria-hidden="true"
              className={cn(
                'rounded-admin-control border-border-strong bg-bg-subtle text-muted flex items-center justify-center border border-dashed',
                placeholderClassName,
              )}
            >
              <ImagePlus aria-hidden="true" size={PLACEHOLDER_ICON_SIZE} />
            </div>
          )}
          <p className="text-b5 text-muted">{emptyText}</p>
        </>
      )}
      <div className="flex flex-wrap gap-2">
        <AdminButton id={pickButtonId} icon={ImageIcon} onClick={() => setPickerOpen(true)}>
          이미지 선택
        </AdminButton>
        <AdminButton variant="text" aria-label={clearLabel} disabled={value === ''} onClick={clear}>
          지우기
        </AdminButton>
      </div>
      <FormField id={id} label={label} value={value} error={error} onChange={onChange} />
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
