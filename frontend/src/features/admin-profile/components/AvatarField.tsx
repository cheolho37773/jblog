import { ImageUrlField } from '@/components/admin/ImageUrlField';
import { MESSAGES } from '../lib/profile-messages';

const AVATAR_PREVIEW_CLASS = 'border-border size-20 shrink-0 rounded-full border object-cover';

type AvatarFieldProps = {
  id: string;
  value: string;
  error?: string;
  onChange: (value: string) => void;
};

/** 아바타 주소 입력과 미리보기 (지시서 M4-08b 규약 10). 공용 이미지 주소 칸에 아바타 문구·모양을 준다. */
export function AvatarField({ id, value, error, onChange }: AvatarFieldProps) {
  return (
    <ImageUrlField
      id={id}
      legend="아바타"
      label="아바타 URL"
      value={value}
      error={error}
      onChange={onChange}
      previewAlt="아바타 미리보기"
      previewClassName={AVATAR_PREVIEW_CLASS}
      emptyText={MESSAGES.avatarEmpty}
      clearLabel="아바타 지우기"
    />
  );
}
