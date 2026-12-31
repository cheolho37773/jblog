import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

/**
 * 관리자 모달 창(<dialog>)의 상자 모양. 확인창·편집창·선택창이 같은 모양을 쓰므로 한 곳에 둔다.
 * 좁은 화면에서는 양옆에 16씩 여백을 남긴다.
 * 폭은 쓰는 창이 `max-w-*`로 바꾼다(cn이 뒤의 클래스를 이긴다).
 */
export const ADMIN_DIALOG_CLASS =
  'bg-surface text-body border-border shadow-md backdrop:bg-overlay m-auto w-[calc(100%-2rem)] max-w-md rounded-lg border p-6';

/** 폼이 길어도 화면 안에서 스크롤되어 저장 버튼까지 갈 수 있는 창(max-h·overflow-y). */
export const ADMIN_DIALOG_SCROLL_CLASS = 'max-h-[calc(100dvh-2rem)] max-w-lg overflow-y-auto';

export const adminDialogClass = (...extra: Array<string | undefined>): string =>
  cn(ADMIN_DIALOG_CLASS, ...extra);

/**
 * 창 맨 아래의 취소·확정 버튼 줄. 버튼 순서와 종류는 쓰는 창이 정한다
 * (확인창 규칙: 취소를 먼저 두어 Enter 실수로 확정하지 않게 한다).
 * 좁은 화면에서 버튼이 넘치지 않도록 줄바꿈을 허용한다.
 */
export function DialogActions({
  children,
  className = 'mt-6',
}: {
  children: ReactNode;
  /** 위 간격. 이미 간격(gap)이 있는 폼 안에서는 줄여 쓴다. */
  className?: string;
}) {
  return <div className={cn('flex flex-wrap justify-end gap-2', className)}>{children}</div>;
}
