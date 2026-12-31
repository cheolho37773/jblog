'use client';

import { useEffect, useRef } from 'react';
import { AdminButton } from '@/components/admin/ui/AdminButton';
import { isFocusLost } from './use-refocus-after-pending';

export type PagerDirection = 'previous' | 'next';

const DIRECTION_ATTRIBUTE = 'data-pager-direction';

/**
 * 쪽 이동 뒤 포커스를 이어 준다. 누른 버튼이 끝 쪽이라 잠기면 브라우저가 포커스를 버리므로 반대 방향 버튼으로 간다.
 * 누른 때 그 버튼에 포커스가 있었고, 이동한 뒤 포커스가 없을 때만 옮긴다(사용자가 옮긴 포커스는 빼앗지 않는다).
 */
export function usePagerFocus<Container extends HTMLElement = HTMLElement>(
  page: number,
  totalPages: number,
) {
  const navRef = useRef<Container>(null);
  const pressed = useRef<PagerDirection | null>(null);

  useEffect(() => {
    const direction = pressed.current;
    pressed.current = null;
    if (!direction || !isFocusLost()) return;
    const buttonOf = (target: PagerDirection) =>
      navRef.current?.querySelector<HTMLButtonElement>(`[${DIRECTION_ATTRIBUTE}="${target}"]`);
    const same = buttonOf(direction);
    const opposite = buttonOf(direction === 'next' ? 'previous' : 'next');
    const target = same && !same.disabled ? same : opposite;
    if (target && !target.disabled) target.focus();
  }, [page, totalPages]);

  function remember(direction: PagerDirection, button: HTMLElement) {
    pressed.current = document.activeElement === button ? direction : null;
  }

  return { navRef, remember };
}

/** 관리자 목록의 쪽 이동(이전·현재/전체·다음). 한 쪽뿐이면 그리지 않는다. */
export function Pager({
  page,
  totalPages,
  onMove,
}: {
  page: number;
  totalPages: number;
  onMove: (page: number) => void;
}) {
  const { navRef, remember } = usePagerFocus(page, totalPages);
  if (totalPages <= 1) return null;
  return (
    <nav ref={navRef} aria-label="페이지" className="flex items-center justify-center gap-3">
      <AdminButton
        variant="secondary"
        data-pager-direction="previous"
        disabled={page <= 1}
        onClick={(event) => {
          remember('previous', event.currentTarget);
          onMove(page - 1);
        }}
      >
        이전
      </AdminButton>
      <span className="text-b5 text-muted">
        {page} / {totalPages}
      </span>
      <AdminButton
        variant="secondary"
        data-pager-direction="next"
        disabled={page >= totalPages}
        onClick={(event) => {
          remember('next', event.currentTarget);
          onMove(page + 1);
        }}
      >
        다음
      </AdminButton>
    </nav>
  );
}
