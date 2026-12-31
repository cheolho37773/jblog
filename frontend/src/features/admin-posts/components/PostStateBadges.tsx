import { StatusTag } from '@/components/admin/ui/StatusTag';
import type { AdminPost } from '../lib/editor-fields';

export const STATE_LABELS: Record<AdminPost['state'], string> = {
  DRAFT: '초안',
  PUBLISHED: '발행',
  SCHEDULED: '예약',
};

const STATE_TONES = {
  DRAFT: 'neutral',
  PUBLISHED: 'success',
  SCHEDULED: 'warning',
} as const satisfies Record<AdminPost['state'], 'neutral' | 'success' | 'warning'>;

/**
 * 글 상태 표시. 발행·예약 글에 작업본이 있으면 "편집 중"을 더한다 (지시서 M3-11 규약 2, M4-U4 규약 5).
 * StatusTag가 글자를 한 줄로 두므로, 폭이 모자라면 flex-wrap이 표시 단위로만 줄을 바꾼다.
 */
export function PostStateBadges({
  state,
  hasDraft,
}: {
  state: AdminPost['state'];
  hasDraft: boolean;
}) {
  return (
    <span className="flex flex-wrap gap-1">
      <StatusTag tone={STATE_TONES[state]}>{STATE_LABELS[state]}</StatusTag>
      {hasDraft && <StatusTag tone="draft">편집 중</StatusTag>}
    </span>
  );
}
