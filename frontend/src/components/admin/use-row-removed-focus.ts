import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useFocusMemory } from './use-focus-memory';
import { isFocusLost } from './use-refocus-after-pending';

type RowId = string | number;
type Pending = { action: string; id: RowId; index: number };

/** 줄의 버튼에 다는 표시. `rowFocusKey('delete', 3)`을 버튼의 `data-row-focus`에 준다. */
export const rowFocusKey = (action: string, id: RowId): string => `${action}:${id}`;

/**
 * 목록에서 줄이 사라진 뒤 포커스를 이어 준다. 포커스가 있던 버튼이 줄과 함께 사라져 Tab을 처음부터 눌러야 하기 때문이다.
 * 사라진 줄과 같은 자리의 줄에서 같은 버튼으로 가고, 마지막 줄이었으면 그 앞 줄, 목록이 비면 화면의 h1로 간다.
 *
 * - 줄을 지우려는 버튼에 포커스가 있을 때만 기억한다(`remember`). 포커스가 원래 없었으면 아무것도 하지 않는다.
 * - 줄이 남아 있으면(요청 실패·응답 전) 그대로 둔다. 확인창이 연 버튼으로 이미 돌려주기 때문이다.
 * - 줄이 사라진 뒤 포커스가 body일 때만 옮긴다. 사용자가 다른 곳으로 옮겼으면 빼앗지 않는다.
 * - 순서 버튼(`use-order-focus`)은 줄이 남는 이동을 다루고, 이 훅은 줄이 사라지는 경우만 다룬다.
 */
export function useRowRemovedFocus(rows: ReadonlyArray<{ id: RowId }> | undefined): {
  remember(action: string, id: RowId): void;
} {
  const memory = useFocusMemory<Pending>();
  const ids = useMemo(() => rows?.map((row) => row.id), [rows]);
  // remember가 렌더마다 바뀌지 않게 하되 최신 목록을 읽는다.
  const idsRef = useRef(ids);
  useEffect(() => {
    idsRef.current = ids;
  });

  const remember = useCallback(
    (action: string, id: RowId) => {
      const opener = document.activeElement;
      const index = idsRef.current?.indexOf(id) ?? -1;
      const pressedHere =
        opener instanceof HTMLElement && opener.dataset.rowFocus === rowFocusKey(action, id);
      if (pressedHere && index >= 0) memory.remember(opener, { action, id, index });
      else memory.forget();
    },
    [memory],
  );

  useEffect(() => {
    const target = memory.recall();
    if (!target || !ids || ids.includes(target.id)) return;
    memory.forget();
    if (!isFocusLost()) return;
    const neighbor = ids[Math.min(target.index, ids.length - 1)];
    const next =
      neighbor === undefined
        ? document.querySelector<HTMLElement>('main h1')
        : document.querySelector<HTMLElement>(
            `[data-row-focus="${rowFocusKey(target.action, neighbor)}"]`,
          );
    next?.focus();
  }, [ids, memory]);

  return { remember };
}
