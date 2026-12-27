'use client';

import { useRef, useState } from 'react';

/**
 * 진행 중인 id를 모은다. 하나의 mutation을 행들이 공유하면 다른 행을 누를 때 앞 행의 진행 상태가 사라진다.
 * ref는 같은 틱의 재클릭을 막고, state는 화면 잠금을 그린다.
 */
export function useBusyIds() {
  const busyRef = useRef(new Set<number>());
  const [busyIds, setBusyIds] = useState<ReadonlySet<number>>(new Set());

  function mark(id: number, busy: boolean) {
    if (busy) busyRef.current.add(id);
    else busyRef.current.delete(id);
    setBusyIds(new Set(busyRef.current));
  }

  return { isBusy: (id: number) => busyRef.current.has(id), busyIds, mark };
}
