import { ImageUrlField } from '@/components/admin/ImageUrlField';
import { PanelCard } from '@/components/admin/ui/PanelCard';
import { MESSAGES } from '../lib/profile-messages';

// 88 원형. 값이 없으면 같은 크기의 점선 원이 자리를 잡는다 (지시서 M4-U8b 규약 4).
const AVATAR_SIZE_CLASS = 'size-22 rounded-full';
const AVATAR_PREVIEW_CLASS = `border-admin-line ${AVATAR_SIZE_CLASS} shrink-0 border object-cover`;

type AvatarFieldProps = {
  id: string;
  value: string;
  error?: string;
  onChange: (value: string) => void;
};

/** 아바타 카드: 왼쪽에 원형 미리보기, 오른쪽에 버튼과 주소 입력. 공용 이미지 주소 칸에 아바타 문구·모양을 준다. */
export function AvatarField({ id, value, error, onChange }: AvatarFieldProps) {
  return (
    <PanelCard title="아바타">
      <ImageUrlField
        id={id}
        legend="아바타"
        hideLegend
        previewBeside
        label="아바타 URL"
        value={value}
        error={error}
        onChange={onChange}
        previewAlt="아바타 미리보기"
        previewClassName={AVATAR_PREVIEW_CLASS}
        placeholderClassName={AVATAR_SIZE_CLASS}
        emptyText={MESSAGES.avatarEmpty}
        clearLabel="아바타 지우기"
      />
    </PanelCard>
  );
}
