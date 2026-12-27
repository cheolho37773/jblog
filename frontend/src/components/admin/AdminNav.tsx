'use client';

import { ChevronDown } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useId, useRef, useState } from 'react';
import { cn } from '@/lib/cn';
import { ADMIN_MENU_GROUPS, findCurrentGroup, isCurrentMenu } from './admin-menus';
import { useCurrentMenuInView } from './use-current-menu-in-view';

const ARROW_SIZE = 16;

/** 지금 화면의 그룹만 펼친 처음 상태. */
const openOnly = (group: string | undefined): ReadonlySet<string> => new Set(group ? [group] : []);

/**
 * 펼친 그룹 이름들. 처음에는 지금 화면의 그룹만 펼치고, 경로가 바뀌면 그 그룹을 (이미 펼친 그룹은 그대로 두고) 펼친다.
 * 경로 변화는 effect가 아니라 렌더 중에 감지해, 첫 HTML과 화면 전환 직후부터 맞는 상태로 그린다(깜빡임 없음).
 */
function useExpandedGroups(pathname: string) {
  const [expanded, setExpanded] = useState(() => openOnly(findCurrentGroup(pathname)));
  const [seenPathname, setSeenPathname] = useState(pathname);

  if (seenPathname !== pathname) {
    setSeenPathname(pathname);
    const group = findCurrentGroup(pathname);
    if (group) setExpanded(new Set(expanded).add(group));
  }

  function toggle(group: string) {
    const next = new Set(expanded);
    if (!next.delete(group)) next.add(group);
    setExpanded(next);
  }

  return { expanded, toggle };
}

/**
 * 768 미만은 상단 가로 메뉴(그룹 이름 글자 + 구분선, 접지 않음), 이상은 왼쪽 사이드바(그룹 버튼으로 접고 펼침)다.
 * 링크 DOM은 한 벌만 두고 보이는 모양만 CSS로 바꾼다. 접힌 목록은 768 이상에서만 display:none이다.
 */
export function AdminNav({ className }: { className?: string }) {
  const pathname = usePathname();
  const rowRef = useRef<HTMLUListElement>(null);
  const idPrefix = useId();
  const { expanded, toggle } = useExpandedGroups(pathname);
  const currentGroup = findCurrentGroup(pathname);

  useCurrentMenuInView(rowRef, pathname);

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
        className="flex gap-1 overflow-x-auto px-4 py-2 tablet:w-56 tablet:flex-col tablet:gap-2 tablet:px-3 tablet:py-6"
      >
        {ADMIN_MENU_GROUPS.map((group) => {
          const isOpen = expanded.has(group.label);
          const listId = `${idPrefix}-${group.label}`;
          return (
            <li
              key={group.label}
              className="border-border flex shrink-0 items-center gap-1 max-tablet:border-l max-tablet:pl-2 max-tablet:first:border-l-0 max-tablet:first:pl-0 tablet:block"
            >
              <span className="text-b5-medium text-muted shrink-0 px-1 tablet:hidden">
                {group.label}
              </span>
              <button
                type="button"
                aria-expanded={isOpen}
                aria-controls={listId}
                onClick={() => toggle(group.label)}
                className={cn(
                  'text-b5-medium text-strong hidden min-h-11 w-full items-center justify-between rounded-md px-3 tablet:flex',
                  // 현재 위치 배경 위에서는 hover 글자색(primary-text)의 대비가 4.5에 못 미쳐 색을 바꾸지 않는다.
                  !isOpen && group.label === currentGroup
                    ? 'bg-primary-soft'
                    : 'hover:text-primary-text',
                )}
              >
                {group.label}
                <ChevronDown
                  size={ARROW_SIZE}
                  aria-hidden="true"
                  className={cn(
                    'transition-transform motion-reduce:transition-none',
                    !isOpen && '[transform:rotate(-90deg)]',
                  )}
                />
              </button>
              <ul
                id={listId}
                aria-label={group.label}
                className={cn(
                  'flex gap-1 tablet:border-border tablet:ml-3 tablet:flex-col tablet:border-l tablet:pl-2',
                  !isOpen && 'tablet:hidden',
                )}
              >
                {group.items.map((menu) => {
                  const current = isCurrentMenu(pathname, menu);
                  return (
                    <li key={menu.href} className="shrink-0">
                      <Link
                        href={menu.href}
                        aria-current={current ? 'page' : undefined}
                        className={cn(
                          'text-b5 text-body flex min-h-11 items-center rounded-md px-3',
                          current
                            ? 'bg-primary-soft text-strong font-medium'
                            : 'hover:text-primary-text',
                        )}
                      >
                        {menu.label}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
