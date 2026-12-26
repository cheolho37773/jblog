'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { ThemeToggle } from '@/components/ui/ThemeToggle';
import { logoutAndLeave } from '@/lib/auth/logout';
import { RevalidateFailureBanner } from '@/components/admin/RevalidateFailureBanner';
import { cn } from '@/lib/cn';

// 관리자 메뉴. 하위 경로(글 편집 등)에서도 현재 위치로 표시한다.
// /admin은 글 목록으로 리다이렉트하므로 따로 두지 않는다(지시서 M3-11 규약 1).
const ADMIN_MENUS = [
  { label: '글', href: '/admin/posts' },
  { label: '카테고리', href: '/admin/categories' },
  { label: '프로젝트', href: '/admin/projects' },
  { label: '경력', href: '/admin/experiences' },
  { label: '기술스택', href: '/admin/tech-stacks' },
  { label: '프로필', href: '/admin/profile' },
  { label: '미디어', href: '/admin/media' },
  { label: '메뉴 설정', href: '/admin/settings/menus' },
  { label: '보안 설정', href: '/admin/settings/security' },
] as const;

type AdminMenu = (typeof ADMIN_MENUS)[number];
const ADMIN_HOME_PATH = ADMIN_MENUS[0].href;

const AVATAR_SIZE = 32;
const LOGOUT_FAILED_MESSAGE = '로그아웃하지 못했습니다. 다시 시도해 주세요.';

function isCurrentMenu(pathname: string, menu: AdminMenu): boolean {
  // 경로 단위로 비교한다. 문자열 접두어로 비교하면 /admin/settings/securityx도 잡힌다.
  return pathname === menu.href || pathname.startsWith(`${menu.href}/`);
}

/**
 * 메뉴 줄 안에서 현재 메뉴가 가로로 완전히 보이도록 줄의 스크롤 위치만 바꾼다.
 * scrollIntoView는 페이지 세로 스크롤까지 움직이므로 쓰지 않는다(애니메이션도 없다).
 */
function revealCurrentMenu(row: HTMLElement) {
  const current = row.querySelector<HTMLElement>('[aria-current="page"]');
  if (!current) return;
  const rowBox = row.getBoundingClientRect();
  const linkBox = current.getBoundingClientRect();
  const hiddenLeft = rowBox.left - linkBox.left;
  const hiddenRight = linkBox.right - rowBox.right;
  if (hiddenLeft > 0) row.scrollLeft -= hiddenLeft;
  else if (hiddenRight > 0) row.scrollLeft += hiddenRight;
}

// 태블릿 폭 미만에서는 상단 가로 메뉴, 이상에서는 왼쪽 세로 사이드바다. 한 벌만 두고 배치만 바꾼다.
function AdminNav({ className }: { className?: string }) {
  const pathname = usePathname();
  const rowRef = useRef<HTMLUListElement>(null);

  // 화면을 열거나 메뉴를 옮길 때마다 현재 메뉴를 보이게 한다.
  useEffect(() => {
    if (rowRef.current) revealCurrentMenu(rowRef.current);
  }, [pathname]);

  return (
    <nav
      aria-label="관리자 메뉴"
      className={cn(
        'bg-bg-subtle border-border border-b tablet:border-r tablet:border-b-0',
        className,
      )}
    >
      <ul
        ref={rowRef}
        className="flex gap-1 overflow-x-auto px-4 py-2 tablet:w-56 tablet:flex-col tablet:px-3 tablet:py-6"
      >
        {ADMIN_MENUS.map((menu) => {
          const current = isCurrentMenu(pathname, menu);
          return (
            <li key={menu.href} className="shrink-0">
              <Link
                href={menu.href}
                aria-current={current ? 'page' : undefined}
                className={cn(
                  'text-b5 text-body hover:text-primary-text flex min-h-11 items-center rounded-md px-3',
                  current && 'bg-primary-soft text-strong font-medium',
                )}
              >
                {menu.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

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
