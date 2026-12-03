import { Badge } from '@/components/ui/Badge';
import type { AdminPost } from '../lib/editor-fields';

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
      <Badge variant={state === 'DRAFT' ? 'soft' : 'solid'}>{STATE_LABELS[state]}</Badge>
      {hasDraft && (
        <Badge variant="soft" className="border-primary-text border">
          편집 중
        </Badge>
      )}
    </span>
  );
}
