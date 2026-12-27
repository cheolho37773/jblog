'use client';

import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { ThemeToggle } from '@/components/ui/ThemeToggle';
import { logoutAndLeave } from '@/lib/auth/logout';
import { RevalidateFailureBanner } from '@/components/admin/RevalidateFailureBanner';
import { cn } from '@/lib/cn';
import { AdminNav } from './AdminNav';
import { ADMIN_HOME_PATH } from './admin-menus';

const AVATAR_SIZE = 32;
const LOGOUT_FAILED_MESSAGE = '로그아웃하지 못했습니다. 다시 시도해 주세요.';

type AdminUser = { githubLogin: string; avatarUrl: string | null };

function AdminHeader({ githubLogin, avatarUrl, className }: AdminUser & { className?: string }) {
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
        'bg-surface border-border flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-4 py-3 tablet:px-8',
        className,
      )}
    >
      <Link href={ADMIN_HOME_PATH} className="text-h4 text-strong mr-auto">
        jblog 관리자
      </Link>
      <div className="flex items-center gap-2">
        <Avatar src={avatarUrl ?? undefined} alt={`${githubLogin} 아바타`} size={AVATAR_SIZE} />
        <span className="text-b5-medium text-strong max-tablet:sr-only">{githubLogin}</span>
      </div>
      <ThemeToggle />
      <Button variant="outline" className="px-3 py-2" onClick={handleLogout} disabled={loggingOut}>
        로그아웃
      </Button>
      {logoutFailed && (
        <p role="alert" className="text-b5 text-danger w-full">
          {LOGOUT_FAILED_MESSAGE}
        </p>
      )}
    </header>
  );
}

type AdminShellProps = AdminUser & { children: ReactNode };

/**
 * 관리자 화면 틀 (지시서 M3-10 규약 9): 상단 header(로그인 이름·아바타·테마·로그아웃), 메뉴, main.
 * 공개 사이트의 Navbar·Footer·복사 방지(ProtectedShell)는 쓰지 않는다.
 * 태블릿 이상은 2열 격자(왼쪽 메뉴가 두 줄을 차지). 본문 열은 minmax(0,1fr)라 넓은 표가 열을 밀어내지 않고 자기 래퍼 안에서만 가로 스크롤한다, 그 미만은 header → 가로 메뉴 → main 순서로 쌓는다.
 */
export function AdminShell({ githubLogin, avatarUrl, children }: AdminShellProps) {
  return (
    <div className="bg-bg flex min-h-dvh flex-1 flex-col tablet:grid tablet:grid-cols-[auto_minmax(0,1fr)] tablet:grid-rows-[auto_1fr]">
      <a
        href="#main"
        className="bg-surface text-strong border-border focus:fixed focus:top-2 focus:left-2 focus:z-50 not-focus:sr-only rounded-md border px-4 py-2"
      >
        본문으로 건너뛰기
      </a>
      <AdminHeader
        githubLogin={githubLogin}
        avatarUrl={avatarUrl}
        className="tablet:col-start-2 tablet:row-start-1"
      />
      <AdminNav className="tablet:col-start-1 tablet:row-span-2 tablet:row-start-1" />
      <main
        id="main"
        className="flex-1 px-4 py-8 tablet:col-start-2 tablet:row-start-2 tablet:px-8"
      >
        <RevalidateFailureBanner />
        {children}
      </main>
    </div>
  );
}
