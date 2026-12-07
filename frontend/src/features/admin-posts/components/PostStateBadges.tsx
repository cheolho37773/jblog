import { Badge } from '@/components/ui/Badge';
import type { AdminPost } from '../lib/editor-fields';

// 공용 Badge의 wrap-anywhere는 좁은 열에서 배지를 글자 단위로 끊는다(최소 폭 계산에도 반영). 상태 배지는 짧은 고정 문구라
// 글자 단위로 끊기지 않게 한다(배지 단위 줄바꿈은 아래 flex-wrap이 맡는다). 공용 Badge는 공개 화면에 영향이 있어 여기서만 덮는다.
const NO_BREAK = 'wrap-normal whitespace-nowrap';

export const STATE_LABELS: Record<AdminPost['state'], string> = {
  DRAFT: '초안',
  PUBLISHED: '발행',
  SCHEDULED: '예약',
};

/** 글 상태 배지. 발행·예약 글에 작업본이 있으면 "편집 중"을 더한다 (지시서 M3-11 규약 2). */
export function PostStateBadges({
  state,
  hasDraft,
}: {
  state: AdminPost['state'];
  hasDraft: boolean;
}) {
  return (
    <span className="flex flex-wrap gap-1">
      <Badge variant={state === 'DRAFT' ? 'soft' : 'solid'} className={NO_BREAK}>
        {STATE_LABELS[state]}
      </Badge>
      {hasDraft && (
        <Badge variant="soft" className={`border-primary-text border ${NO_BREAK}`}>
          편집 중
        </Badge>
      )}
    </span>
  );
}
