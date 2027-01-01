'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useRef } from 'react';
import { cn } from '@/lib/cn';
import {
  ADMIN_DASHBOARD_MENU,
  ADMIN_MENU_GROUPS,
  isCurrentMenu,
  type AdminMenu,
} from './admin-menus';
import { useCurrentMenuInView } from './use-current-menu-in-view';
import { useIsWideScreen } from './use-is-wide-screen';

const ICON_SIZE = 17;
const COLLAPSED_ICON_SIZE = 19;

type MenuLinkProps = {
  /** 그룹에 속하지 않은 메뉴(대시보드)는 없다. */
  group?: string;
  menu: AdminMenu;
  current: boolean;
  collapsed: boolean;
  showIcon: boolean;
};

/** 메뉴 링크 하나. 닫힌 모양은 아이콘만 남기고 "그룹 메뉴" 이름을 aria-label·title로 준다. */
function MenuLink({ group, menu, current, collapsed, showIcon }: MenuLinkProps) {
  const Icon = menu.icon;
  const name = group ? `${group} ${menu.label}` : menu.label;
  return (
    <Link
      href={menu.href}
      aria-current={current ? 'page' : undefined}
      aria-label={collapsed ? name : undefined}
      title={collapsed ? name : undefined}
      className={cn(
        'rounded-admin-control flex min-h-11 items-center',
        collapsed ? 'size-11 justify-center' : 'text-b5 gap-3 px-3',
        current ? 'bg-admin-active text-strong font-medium' : 'text-muted hover:text-strong',
      )}
    >
      {showIcon && (
        <Icon
          size={collapsed ? COLLAPSED_ICON_SIZE : ICON_SIZE}
          aria-hidden="true"
          className="shrink-0"
        />
      )}
      {!collapsed && menu.label}
    </Link>
  );
}

/**
 * 768 미만은 상단 가로 메뉴(그룹 이름 글자 + 구분선, 아이콘 없음), 이상은 왼쪽 사이드바(그룹은 항상 펼침)다.
 * collapsed는 768 이상에서만 넘어온다(AdminShell). 닫힌 모양은 아이콘만 남기고 그룹마다 위에 구분선을 둔다(맨 위는 대시보드).
 * 링크 DOM은 한 벌만 두고, 가로 메뉴에서만 아이콘을 뺀다.
 */
export function AdminNav({
  collapsed = false,
  className,
}: {
  collapsed?: boolean;
  className?: string;
}) {
  const pathname = usePathname();
  const rowRef = useRef<HTMLUListElement>(null);
  const isWide = useIsWideScreen();

  useCurrentMenuInView(rowRef, pathname, isWide);

  return (
    <nav
      aria-label="관리자 메뉴"
      className={cn('border-admin-line max-tablet:border-b', className)}
    >
      <ul
        ref={rowRef}
        className={cn(
          'flex gap-1 overflow-x-auto px-4 py-2 tablet:flex-col tablet:overflow-visible tablet:px-3 tablet:py-4',
          collapsed ? 'tablet:gap-3' : 'tablet:gap-4.5',
        )}
      >
        <li className="shrink-0">
          <MenuLink
            menu={ADMIN_DASHBOARD_MENU}
            current={isCurrentMenu(pathname, ADMIN_DASHBOARD_MENU)}
            collapsed={collapsed}
            showIcon={isWide}
          />
        </li>
        {ADMIN_MENU_GROUPS.map((group) => (
          <li
            key={group.label}
            className={cn(
              // admin-line은 바탕(admin-canvas) 위에서 거의 보이지 않아 구분선에는 border를 쓴다.
              'border-border flex shrink-0 items-center gap-1 max-tablet:border-l max-tablet:pl-2 tablet:block',
              collapsed && 'border-t pt-3',
            )}
          >
            {!collapsed && (
              <span className="text-admin-group text-muted shrink-0 px-1 tablet:mb-1 tablet:block tablet:px-3">
                {group.label}
              </span>
            )}
            <ul aria-label={group.label} className="flex gap-1 tablet:flex-col">
              {group.items.map((menu) => (
                <li key={menu.href} className="shrink-0">
                  <MenuLink
                    group={group.label}
                    menu={menu}
                    current={isCurrentMenu(pathname, menu)}
                    collapsed={collapsed}
                    showIcon={isWide}
                  />
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </nav>
  );
}
