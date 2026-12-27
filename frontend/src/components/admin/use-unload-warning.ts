import { useEffect } from 'react';

/** active인 동안 창을 닫거나 새로고침할 때 브라우저의 이탈 경고를 띄운다(에디터와 같은 방식). 앱 안 이동은 막지 않는다. */
export function useUnloadWarning(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [active]);
}
