import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

type StatusTone = 'success' | 'warning' | 'neutral' | 'draft' | 'info' | 'danger';

type StatusTagProps = {
  tone: StatusTone;
  /** 글자색과 같은 점. 색만으로 뜻을 전하지 않도록 글자가 항상 함께 있다. */
  dot?: boolean;
  children: ReactNode;
};

// Tailwind가 클래스 이름을 찾을 수 있도록 조각을 이어 붙이지 않고 전부 적는다.
const TONE_CLASSES: Record<StatusTone, string> = {
  success: 'bg-status-success-bg text-status-success-text',
  warning: 'bg-status-warning-bg text-status-warning-text',
  neutral: 'bg-status-neutral-bg text-status-neutral-text',
  draft: 'bg-status-draft-bg text-status-draft-text',
  info: 'bg-status-info-bg text-status-info-text',
  danger: 'bg-status-danger-bg text-status-danger-text',
};

export function StatusTag({ tone, dot = true, children }: StatusTagProps) {
  return (
    <span
      className={cn(
        'text-admin-group inline-flex h-[26px] items-center gap-1.5 rounded-md px-2 whitespace-nowrap',
        TONE_CLASSES[tone],
      )}
    >
      {dot ? (
        <span aria-hidden="true" className="size-[7px] shrink-0 rounded-full bg-current" />
      ) : null}
      {children}
    </span>
  );
}
