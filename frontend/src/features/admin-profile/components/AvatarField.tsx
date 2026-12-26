import { useState } from 'react';
import { ImagePickerDialog } from '@/components/admin/ImagePickerDialog';
import { Button } from '@/components/ui/Button';
import { displayableMediaUrl } from '../lib/profile-form';
import { MESSAGES } from '../lib/profile-messages';
import { ProfileField } from './ProfileField';

const PICKER_BUTTON_CLASS = 'text-b5-medium px-3 py-1.5';

type AvatarFieldProps = {
  id: string;
  value: string;
  error?: string;
  onChange: (value: string) => void;
};

/** 아바타 주소 입력과 미리보기 (지시서 M4-08b 규약 10). 규약 8을 통과한 값일 때만 이미지를 그린다. */
export function AvatarField({ id, value, error, onChange }: AvatarFieldProps) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const previewUrl = displayableMediaUrl(value);

  return (
    <fieldset className="flex min-w-0 flex-col gap-3">
      <legend className="text-b5-medium text-strong mb-3">아바타</legend>
      {previewUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- 직접 입력한 주소일 수 있어 최적화 대상이 아니다
        <img
          src={previewUrl}
          alt="아바타 미리보기"
          className="border-border size-20 shrink-0 rounded-full border object-cover"
        />
      ) : (
        <p className="text-b5 text-muted">{MESSAGES.avatarEmpty}</p>
      )}
      <ProfileField id={id} label="아바타 URL" value={value} error={error} onChange={onChange} />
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
          아바타 지우기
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
