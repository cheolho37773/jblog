'use client';

import type { ReactNode } from 'react';
import { RevalidateFailureBanner } from '@/components/admin/RevalidateFailureBanner';
import { cn } from '@/lib/cn';
import { AdminBrand } from './AdminBrand';
import { AdminHeader } from './AdminHeader';
import { AdminNav } from './AdminNav';
import { useIsWideScreen } from './use-is-wide-screen';
import { useSidebarCollapsed } from './use-sidebar-collapsed';

type AdminShellProps = { githubLogin: string; avatarUrl: string | null; children: ReactNode };

/**
 * 관리자 화면 틀 (UI §7.8): 바탕 admin-canvas 위에 왼쪽 사이드바(240, 닫으면 68)와 오른쪽 한 판.
 * 판을 감싸는 상자를 두지 않는다. DOM 순서(건너뛰기 → header → 사이드바 → main)를 지키려고,
 * 2열 격자에서 header(위 모서리·테두리)와 main(아래 모서리·테두리)이 같은 열의 위·아래 칸으로 이어져 한 판으로 보이게 한다.
 * 본문 열은 minmax(0,1fr)라 넓은 표가 열을 밀어내지 않고 자기 래퍼 안에서만 가로 스크롤한다.
 * 768 미만은 header → 가로 메뉴 → main을 판 없이 쌓는다.
 * 닫힘은 768 이상에서만 적용한다(가로 메뉴는 저장값과 상관없이 그대로).
 */
export function AdminShell({ githubLogin, avatarUrl, children }: AdminShellProps) {
  const isWide = useIsWideScreen();
  const { collapsed, toggle } = useSidebarCollapsed();
  const sidebarCollapsed = isWide && collapsed;

  return (
    <div
      className={cn(
        'bg-admin-canvas flex min-h-dvh flex-1 flex-col tablet:grid tablet:grid-rows-[auto_1fr]',
        // 폭이 바뀌는 애니메이션은 없다(transition을 두지 않는다).
        sidebarCollapsed
          ? 'tablet:grid-cols-[68px_minmax(0,1fr)]'
          : 'tablet:grid-cols-[240px_minmax(0,1fr)]',
      )}
    >
      <a
        href="#main"
        className="bg-surface text-strong border-border focus:fixed focus:top-2 focus:left-2 focus:z-50 not-focus:sr-only rounded-md border px-4 py-2"
      >
        본문으로 건너뛰기
      </a>
      <AdminHeader
        githubLogin={githubLogin}
        avatarUrl={avatarUrl}
        isWide={isWide}
        collapsed={sidebarCollapsed}
        onToggleSidebar={toggle}
        className="tablet:col-start-2 tablet:row-start-1 tablet:mt-2.5 tablet:mr-2.5 tablet:rounded-t-admin-panel"
      />
      <div
        data-testid="admin-sidebar"
        className="tablet:col-start-1 tablet:row-span-2 tablet:row-start-1"
      >
        {isWide && (
          <AdminBrand
            collapsed={sidebarCollapsed}
            // 본문 판의 위쪽 줄과 가운데 높이를 맞춘다(판 여백 10 + 테두리 1 + 안쪽 여백 8).
            className={cn('mt-4.75', sidebarCollapsed ? 'justify-center px-3' : 'px-6')}
          />
        )}
        <AdminNav collapsed={sidebarCollapsed} />
      </div>
      <main
        id="main"
        className="bg-surface border-admin-line flex-1 px-4 py-8 tablet:col-start-2 tablet:row-start-2 tablet:mr-2.5 tablet:mb-2.5 tablet:rounded-b-admin-panel tablet:border-x tablet:border-b tablet:px-8"
      >
        <RevalidateFailureBanner />
        {children}
      </main>
    </div>
  );
}
