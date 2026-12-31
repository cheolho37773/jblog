import { useCallback, useEffect, useMemo, useRef } from 'react';

/** 화면 위에 잠깐 뜨는 것. 여기로 옮겨 간 포커스는 닫힐 때 연 곳으로 돌아오므로 "떠났다"고 보지 않는다. */
const OVERLAY_SELECTOR = 'dialog, [role="menu"]';

function hasMovedAway(origin: HTMLElement, target: EventTarget | null): boolean {
  if (!(target instanceof Element) || origin.contains(target)) return false;
  const overlay = target.closest(OVERLAY_SELECTOR);
  return overlay === null || overlay.contains(origin);
}

/**
 * 누른 버튼(origin)에 포커스가 있던 사실을 요청이 끝날 때까지 기억한다.
 * 사용자가 화면의 다른 곳에 포커스를 두면 잊는다. 잊지 않으면 한참 전에 누른 버튼이
 * 나중에 누른 버튼의 포커스를 가져가거나, 취소한 작업이 엉뚱한 때에 포커스를 옮긴다.
 */
export function useFocusMemory<Value>() {
  const remembered = useRef<Value | null>(null);
  const stopWatching = useRef<(() => void) | null>(null);

  const forget = useCallback(() => {
    remembered.current = null;
    stopWatching.current?.();
    stopWatching.current = null;
  }, []);

  const remember = useCallback(
    (origin: HTMLElement, value: Value) => {
      forget();
      remembered.current = value;
      const forgetWhenMoved = (event: FocusEvent) => {
        if (hasMovedAway(origin, event.target)) forget();
      };
      document.addEventListener('focusin', forgetWhenMoved);
      stopWatching.current = () => document.removeEventListener('focusin', forgetWhenMoved);
    },
    [forget],
  );

  const recall = useCallback(() => remembered.current, []);

  useEffect(() => forget, [forget]);

  return useMemo(() => ({ remember, recall, forget }), [remember, recall, forget]);
}
