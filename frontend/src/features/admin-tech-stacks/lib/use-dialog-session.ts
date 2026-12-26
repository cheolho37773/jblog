'use client';

import { useCallback, useRef, useState } from 'react';

/**
 * 한 번에 하나만 여는 창의 상태. 창을 열 때마다 새 번호를 붙인다.
 * 요청은 시작한 창의 번호를 기억해 두고, 응답이 왔을 때 그 창이 아직 열려 있을 때만 창 상태를 바꾼다.
 * 요청 중에도 취소·Esc로 닫을 수 있어서, 앞 요청의 응답이 그 사이 연 다른 창을 닫거나 바꾸면 안 되기 때문이다.
 */
export function useDialogSession<Dialog>() {
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const openId = useRef<number | null>(null);
  const lastId = useRef(0);

  const show = useCallback((next: Dialog | null) => {
    openId.current = next ? ++lastId.current : null;
    setDialog(next);
  }, []);

  /** 지금 열린 창을 기억하고, 나중에 "그 창이 아직 열려 있는가"를 답하는 함수를 돌려준다. */
  const trackOpen = useCallback((): (() => boolean) => {
    const startedIn = openId.current;
    return () => startedIn !== null && openId.current === startedIn;
  }, []);

  return { dialog, show, trackOpen };
}
