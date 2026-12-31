'use client';

import { Ellipsis } from 'lucide-react';
import Link from 'next/link';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/cn';
import { AdminIconButton } from './AdminIconButton';

type ActionMenuItem = {
  label: string;
  tone?: 'default' | 'danger';
  /** aria-disabled로 표시한다. 포커스는 가지만 실행되지 않는다. */
  disabled?: boolean;
} & ({ onSelect: () => void } | { href: string; newTab?: boolean });

type ActionMenuProps = {
  /** ⋯ 버튼의 aria-label·title이자 메뉴의 aria-label. 예: "첫 글 작업 더 보기" */
  label: string;
  items: readonly ActionMenuItem[];
  /** 요청 중: 버튼은 aria-disabled이고 열리지 않는다(포커스는 유지). */
  busy?: boolean;
  /** ⋯ 버튼에 다는 `data-row-focus` 값. 줄이 사라진 뒤 같은 자리의 이 버튼으로 포커스를 잇는 데 쓴다. */
  rowFocus?: string;
};

type FocusTarget = 'first' | 'last';

const VIEWPORT_MARGIN = 8;
const TRIGGER_GAP = 4;

const ITEM_CLASSES =
  'text-b5 flex min-h-11 w-full items-center px-4 text-left hover:bg-admin-active focus:bg-admin-active focus-visible:-outline-offset-2! aria-disabled:cursor-not-allowed aria-disabled:opacity-50';

/**
 * 메뉴를 ⋯ 버튼 옆에 놓는다. 기본은 버튼 아래, 오른쪽 끝을 맞춘다.
 * 아래·오른쪽이 모자라면 위쪽·왼쪽으로 뒤집고, 그래도 넘치면 뷰포트 안으로 밀어 넣는다.
 */
function placeMenu(menu: HTMLElement, trigger: HTMLElement) {
  const anchor = trigger.getBoundingClientRect();
  const { width, height } = menu.getBoundingClientRect();
  const viewportWidth = document.documentElement.clientWidth;
  const viewportHeight = document.documentElement.clientHeight;

  const fitsBelow = anchor.bottom + TRIGGER_GAP + height <= viewportHeight - VIEWPORT_MARGIN;
  const rawTop = fitsBelow ? anchor.bottom + TRIGGER_GAP : anchor.top - TRIGGER_GAP - height;
  const rawLeft = anchor.right - width;

  const maxTop = Math.max(VIEWPORT_MARGIN, viewportHeight - height - VIEWPORT_MARGIN);
  const maxLeft = Math.max(VIEWPORT_MARGIN, viewportWidth - width - VIEWPORT_MARGIN);
  menu.style.top = `${Math.min(Math.max(rawTop, VIEWPORT_MARGIN), maxTop)}px`;
  menu.style.left = `${Math.min(Math.max(rawLeft, VIEWPORT_MARGIN), maxLeft)}px`;
  menu.style.visibility = 'visible';
}

export function ActionMenu({ label, items, busy = false, rowFocus }: ActionMenuProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const focusTarget = useRef<FocusTarget>('first');

  function openMenu(target: FocusTarget) {
    if (busy) return;
    focusTarget.current = target;
    setOpen(true);
  }

  function closeMenu({ returnFocus }: { returnFocus: boolean }) {
    setOpen(false);
    if (returnFocus) triggerRef.current?.focus({ preventScroll: true });
  }

  function menuItemElements(): HTMLElement[] {
    return Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
  }

  function focusItem(index: number) {
    const elements = menuItemElements();
    elements[(index + elements.length) % elements.length]?.focus();
  }

  // 위치가 정해지기 전에는 visibility:hidden이라 엉뚱한 곳에 깜빡이지 않는다. 포커스는 보이게 된 뒤에 옮긴다.
  // preventScroll: 포커스 이동이 스크롤을 일으키면 아래 스크롤 감시가 방금 연 메뉴를 닫아 버린다.
  useLayoutEffect(() => {
    const menu = menuRef.current;
    const trigger = triggerRef.current;
    if (!open || !menu || !trigger) return;
    placeMenu(menu, trigger);
    const elements = menuItemElements();
    const target = focusTarget.current === 'first' ? elements[0] : elements.at(-1);
    target?.focus({ preventScroll: true });
  }, [open]);

  // 바깥 누름은 포커스를 건드리지 않고 닫는다. 스크롤·리사이즈는 위치가 어긋나므로 닫고,
  // 포커스가 메뉴 안에 있었다면 사라질 요소에서 ⋯ 버튼으로 옮긴다.
  useEffect(() => {
    if (!open) return;

    const closeOnOutsidePress = (event: PointerEvent) => {
      const target = event.target as Node;
      if (menuRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      setOpen(false);
    };
    const closeOnViewportChange = (event: Event) => {
      if (event.target instanceof Node && menuRef.current?.contains(event.target)) return;
      const focusWasInMenu = menuRef.current?.contains(document.activeElement) ?? false;
      closeMenu({ returnFocus: focusWasInMenu });
    };

    document.addEventListener('pointerdown', closeOnOutsidePress);
    window.addEventListener('scroll', closeOnViewportChange, true);
    window.addEventListener('resize', closeOnViewportChange);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsidePress);
      window.removeEventListener('scroll', closeOnViewportChange, true);
      window.removeEventListener('resize', closeOnViewportChange);
    };
  }, [open]);

  function handleTriggerKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    openMenu(event.key === 'ArrowDown' ? 'first' : 'last');
  }

  function handleTriggerClick() {
    if (open) closeMenu({ returnFocus: false });
    else openMenu('first');
  }

  function handleMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const current = menuItemElements().indexOf(document.activeElement as HTMLElement);
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        focusItem(current + 1);
        break;
      case 'ArrowUp':
        event.preventDefault();
        focusItem(current - 1);
        break;
      case 'Home':
        event.preventDefault();
        focusItem(0);
        break;
      case 'End':
        event.preventDefault();
        focusItem(-1);
        break;
      case 'Escape':
        event.preventDefault();
        closeMenu({ returnFocus: true });
        break;
      case 'Tab':
        // 메뉴는 body로 portal되어 Tab 순서가 ⋯ 버튼과 떨어져 있다. 포커스를 버튼으로 옮긴 뒤
        // 기본 동작에 맡기면 버튼 기준 다음·이전 요소로 간다.
        triggerRef.current?.focus({ preventScroll: true });
        setOpen(false);
        break;
    }
  }

  // 링크는 Enter만 눌려 실행되므로 Enter·Space를 같은 경로(click)로 모은다.
  function handleItemKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    event.currentTarget.click();
  }

  function handleItemClick(event: MouseEvent<HTMLElement>, item: ActionMenuItem) {
    if (item.disabled) {
      event.preventDefault();
      return;
    }
    // 확인창이 연 곳의 포커스를 기억하므로 onSelect보다 먼저 닫고 버튼에 포커스를 둔다.
    closeMenu({ returnFocus: true });
    if ('onSelect' in item) item.onSelect();
  }

  function renderItem(item: ActionMenuItem) {
    const shared = {
      role: 'menuitem',
      tabIndex: -1,
      'aria-disabled': item.disabled ? true : undefined,
      className: cn(ITEM_CLASSES, item.tone === 'danger' && 'text-status-danger-text'),
      onKeyDown: handleItemKeyDown,
      onClick: (event: MouseEvent<HTMLElement>) => handleItemClick(event, item),
    };
    if ('href' in item && item.disabled) {
      // 주소를 남기면 가운데 버튼 클릭·새 탭 열기로 비활성 항목이 열린다. 역할·포커스·클릭 차단은 그대로다.
      return (
        <a key={item.label} {...shared}>
          {item.label}
        </a>
      );
    }
    if ('href' in item) {
      return (
        <Link
          key={item.label}
          href={item.href}
          {...(item.newTab ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
          {...shared}
        >
          {item.label}
        </Link>
      );
    }
    return (
      <button key={item.label} type="button" {...shared}>
        {item.label}
      </button>
    );
  }

  return (
    <>
      <AdminIconButton
        ref={triggerRef}
        label={label}
        icon={Ellipsis}
        aria-haspopup="menu"
        data-row-focus={rowFocus}
        aria-expanded={open}
        aria-disabled={busy ? true : undefined}
        onClick={handleTriggerClick}
        onKeyDown={handleTriggerKeyDown}
      />
      {open
        ? createPortal(
            <div
              ref={menuRef}
              role="menu"
              aria-label={label}
              onKeyDown={handleMenuKeyDown}
              style={{ visibility: 'hidden', top: 0, left: 0 }}
              className="bg-surface border-admin-line text-body rounded-admin-control fixed z-50 min-w-48 overflow-hidden border py-1 shadow-md"
            >
              {items.map(renderItem)}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
