'use client';

import { LogOut, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { Avatar } from '@/components/ui/Avatar';
import { ThemeToggle } from '@/components/ui/ThemeToggle';
import { logoutAndLeave } from '@/lib/auth/logout';
import { cn } from '@/lib/cn';
import { AdminBrand } from './AdminBrand';
import { findCurrentMenu } from './admin-menus';
import { AdminIconButton } from './ui/AdminIconButton';

const AVATAR_SIZE = 32;
const LOGOUT_FAILED_MESSAGE = '로그아웃하지 못했습니다. 다시 시도해 주세요.';

type AdminHeaderProps = {
  githubLogin: string;
  avatarUrl: string | null;
  /** 768 이상이면 여닫기 버튼·현재 위치를, 미만이면 "jblog 관리자" 링크를 그린다. */
  isWide: boolean;
  collapsed: boolean;
  onToggleSidebar: () => void;
  className?: string;
};

function CurrentLocation() {
  const current = findCurrentMenu(usePathname());
  // 메뉴에 없는 경로는 위치를 만들어 내지 않는다.
  if (!current) return null;
  return (
    <span data-testid="admin-location" className="text-b5 text-muted mr-auto">
      {current.group ? `${current.group} / ${current.menu}` : current.menu}
    </span>
  );
}

/** 위쪽 줄: 768 이상은 본문 판의 윗부분(여닫기 버튼 · 현재 위치), 미만은 "jblog 관리자" 링크. */
export function AdminHeader({
  githubLogin,
  avatarUrl,
  isWide,
  collapsed,
  onToggleSidebar,
  className,
}: AdminHeaderProps) {
  const [logoutFailed, setLogoutFailed] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  async function handleLogout() {
    setLoggingOut(true);
    setLogoutFailed(false);
    const left = await logoutAndLeave();
    if (left) return;
    setLoggingOut(false);
    setLogoutFailed(true);
  }

  return (
    <header
      className={cn(
        'bg-surface border-admin-line flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2 max-tablet:border-b tablet:border-x tablet:border-t tablet:px-3',
        className,
      )}
    >
      {isWide ? (
        <>
          <AdminIconButton
            label={collapsed ? '관리자 메뉴 펼치기' : '관리자 메뉴 접기'}
            icon={collapsed ? PanelLeftOpen : PanelLeftClose}
            onClick={onToggleSidebar}
          />
          <CurrentLocation />
        </>
      ) : (
        <AdminBrand className="mr-auto" />
      )}
      <ThemeToggle />
      <div className="flex items-center gap-2">
        <Avatar src={avatarUrl ?? undefined} alt={`${githubLogin} 아바타`} size={AVATAR_SIZE} />
        <span className="text-b5-medium text-strong max-tablet:sr-only">{githubLogin}</span>
      </div>
      <AdminIconButton
        label="로그아웃"
        icon={LogOut}
        onClick={handleLogout}
        disabled={loggingOut}
      />
      {logoutFailed && (
        <p role="alert" className="text-b5 text-danger w-full">
          {LOGOUT_FAILED_MESSAGE}
        </p>
      )}
    </header>
  );
}
