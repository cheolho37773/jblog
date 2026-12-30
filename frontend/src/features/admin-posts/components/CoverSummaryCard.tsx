'use client';

import { Image as ImageIcon, ImagePlus } from 'lucide-react';
import { useContext, useId } from 'react';
import { AdminButton } from '@/components/admin/ui/AdminButton';
import { PanelCard } from '@/components/admin/ui/PanelCard';
import { MAX_EXCERPT_LENGTH, type EditorFields } from '../lib/editor-fields';
import { HINT_CLASS, LockedContext, REFLECT_ON_PUBLISH, TextField } from './panel-fields';

// 커버와 요약 카드 (지시서 M4-U6 규약 13).

const PLACEHOLDER_ICON_SIZE = 24;
// 한 열(1024 미만)에서 커버가 화면을 가득 채우지 않게 폭을 묶는다. 있을 때와 없을 때의 크기는 같다.
const COVER_FRAME_CLASS = 'rounded-admin-control aspect-video w-full max-w-sm border';

function CoverPicker({
  url,
  onClear,
  onPick,
}: {
  url: string;
  onClear: () => void;
  onPick: () => void;
}) {
  const locked = useContext(LockedContext);
  const pickButtonId = useId();

  function clear() {
    onClear();
    // [지우기]는 커버와 함께 사라지므로 키보드 포커스를 옆 버튼으로 옮긴다.
    document.getElementById(pickButtonId)?.focus();
  }

  return (
    <div className="flex flex-col gap-3">
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element -- 직접 입력한 주소일 수 있어 최적화 대상이 아니다
        <img
          src={url}
          alt="커버 미리보기"
          className={`${COVER_FRAME_CLASS} border-admin-line object-cover`}
        />
      ) : (
        <div
          className={`${COVER_FRAME_CLASS} border-border-strong bg-bg-subtle text-muted flex items-center justify-center border-dashed`}
        >
          <ImagePlus aria-hidden="true" size={PLACEHOLDER_ICON_SIZE} />
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <AdminButton id={pickButtonId} icon={ImageIcon} disabled={locked} onClick={onPick}>
          이미지 선택
        </AdminButton>
        {url && (
          <AdminButton variant="text" aria-label="커버 지우기" disabled={locked} onClick={clear}>
            지우기
          </AdminButton>
        )}
      </div>
    </div>
  );
}

export function CoverSummaryCard({
  fields,
  onEdit,
  onPickCover,
  reflectsOnPublish,
}: {
  fields: EditorFields;
  onEdit: (patch: Partial<EditorFields>) => void;
  onPickCover: () => void;
  reflectsOnPublish: boolean;
}) {
  return (
    <PanelCard title="커버와 요약">
      <CoverPicker
        url={fields.coverImageUrl}
        onClear={() => onEdit({ coverImageUrl: '' })}
        onPick={onPickCover}
      />
      <TextField
        label="커버 이미지 URL"
        value={fields.coverImageUrl}
        onChange={(coverImageUrl) => onEdit({ coverImageUrl })}
      />
      <TextField
        label="요약"
        value={fields.excerpt}
        multiline
        maxLength={MAX_EXCERPT_LENGTH}
        onChange={(excerpt) => onEdit({ excerpt })}
        hint={
          <div className="flex flex-wrap justify-between gap-x-2">
            <p className={HINT_CLASS}>
              {fields.excerpt.length}/{MAX_EXCERPT_LENGTH}
            </p>
            {reflectsOnPublish && <p className={HINT_CLASS}>{REFLECT_ON_PUBLISH}</p>}
          </div>
        }
      />
    </PanelCard>
  );
}
