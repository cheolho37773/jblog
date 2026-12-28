import Link from 'next/link';
import { LogoMark } from '@/components/layout/LogoMark';
import { cn } from '@/lib/cn';
import { ADMIN_HOME_PATH } from './admin-menus';

const BRAND_NAME = 'jblog 관리자';
const MARK_SIZE = 32;

/** "jblog 관리자" 링크. 닫힌 사이드바에서는 로고 마크만 남기고 이름은 aria-label·title로 유지한다. */
export function AdminBrand({
  collapsed = false,
  className,
}: {
  collapsed?: boolean;
  className?: string;
}) {
  return (
    <Link
      href={ADMIN_HOME_PATH}
      aria-label={BRAND_NAME}
      title={collapsed ? BRAND_NAME : undefined}
      className={cn('text-b4-medium text-strong flex min-h-11 items-center gap-2', className)}
    >
      <LogoMark size={MARK_SIZE} />
      {!collapsed && BRAND_NAME}
    </Link>
  );
}
