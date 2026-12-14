'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/cn';
import { MENUS, type Menu } from './menus';

function isActive(pathname: string, menu: Menu): boolean {
  if (menu.match === 'exact') return pathname === menu.href;
  if (menu.match === 'prefix') {
    // 경로 단위로 비교한다. 문자열 접두어로 비교하면 /blogger가 Blog로 잡힌다.
    return pathname === menu.href || pathname.startsWith(`${menu.href}/`);
  }
  return false;
}

type NavLinksProps = {
  'aria-label'?: string;
  className?: string;
  listClassName?: string;
  linkClassName?: string;
  /** 보일 메뉴(기본 전체). 관리자가 끈 메뉴는 호출 쪽이 뺀다. */
  menus?: readonly Menu[];
  /** 링크를 눌렀을 때 (모바일 메뉴를 닫는 데 쓴다) */
  onNavigate?: () => void;
};

export function NavLinks({
  'aria-label': ariaLabel = '주요 메뉴',
  className,
  listClassName,
  linkClassName,
  menus = MENUS,
  onNavigate,
}: NavLinksProps) {
  const pathname = usePathname();
  // 메뉴를 모두 끄면 빈 nav·ul(이름만 있는 landmark, 빈 목록)이 생기므로 아예 그리지 않는다.
  if (menus.length === 0) return null;

  return (
    <nav aria-label={ariaLabel} className={className}>
      <ul className={cn('flex', listClassName)}>
        {menus.map((menu) => {
          const active = isActive(pathname, menu);
          return (
            <li key={menu.href}>
              <Link
                href={menu.href}
                prefetch={menu.prefetch}
                aria-current={active ? 'page' : undefined}
                onClick={onNavigate}
                className={cn(
                  // hover 전환은 150ms(UI §5.1). 전역 색 전환(200ms, 레이어 밖 규칙)보다 이기도록 important(!)를 쓴다.
                  'text-b4 text-nav-text hover:text-primary-text inline-flex min-h-11 items-center duration-150!',
                  active && 'text-primary-text font-medium',
                  linkClassName,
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
