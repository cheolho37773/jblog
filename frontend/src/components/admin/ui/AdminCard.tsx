import type { HTMLAttributes } from 'react';
import { cn } from '@/lib/cn';

type AdminCardProps = HTMLAttributes<HTMLElement> & { as?: 'section' | 'div' | 'li' };

/** 관리자 본문 안의 판. 그림자 없이 1px 선으로만 구분한다. */
export function AdminCard({ as: Tag = 'section', className, ...props }: AdminCardProps) {
  return (
    <Tag
      className={cn('border-admin-line bg-surface rounded-lg border p-5 tablet:p-6', className)}
      {...props}
    />
  );
}
