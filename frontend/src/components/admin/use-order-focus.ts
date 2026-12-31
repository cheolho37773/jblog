import { useCallback, useEffect, useRef, type RefObject } from 'react';
import { orderButtonKey, type OrderDirection } from './OrderButtons';

type Moved = { id: number; direction: OrderDirection };

/** 순서를 옮긴 뒤 포커스를 둘 버튼. 옮긴 방향 버튼이 끝에 닿아 비활성이면 반대 방향이다. */
function focusTargetAfterMove(ids: number[], moved: Moved): string | null {
  const index = ids.indexOf(moved.id);
  if (index < 0) return null;
  const atEdge = moved.direction === 'up' ? index === 0 : index === ids.length - 1;
  const oppositeOf = (direction: OrderDirection): OrderDirection =>
    direction === 'up' ? 'down' : 'up';
  return orderButtonKey(moved.id, atEdge ? oppositeOf(moved.direction) : moved.direction);
}

type Options = {
  /** 화면에 있는 행의 id를 서버 순서대로. 목록이 아직 없으면 undefined. */
  ids: number[] | undefined;
  /** 순서 요청이 진행 중인가. */
  pending: boolean;
};

/**
 * 순서 버튼을 누른 뒤 같은 행의 버튼에 포커스를 되돌린다. 행이 움직이면 포커스가 사라지기 때문이다.
 * 요청 중에는 버튼이 꺼져 있어 포커스를 받지 못하므로, 요청이 끝나 다시 켜진 뒤에 옮긴다.
 * `containerRef`를 표를 감싼 요소에 달아야 한다.
 */
export function useOrderFocus({ ids, pending }: Options): {
  containerRef: RefObject<HTMLDivElement | null>;
  remember(moved: Moved): void;
  forget(): void;
} {
  const containerRef = useRef<HTMLDivElement>(null);
  const movedRef = useRef<Moved | null>(null);

  const remember = useCallback((moved: Moved) => {
    movedRef.current = moved;
  }, []);
  const forget = useCallback(() => {
    movedRef.current = null;
  }, []);

  useEffect(() => {
    const moved = movedRef.current;
    if (!moved || pending || !ids) return;
    movedRef.current = null;
    const key = focusTargetAfterMove(ids, moved);
    containerRef.current?.querySelector<HTMLElement>(`[data-order-button="${key}"]`)?.focus();
  }, [ids, pending]);

  return { containerRef, remember, forget };
}
