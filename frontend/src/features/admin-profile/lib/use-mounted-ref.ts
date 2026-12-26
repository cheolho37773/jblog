import { useEffect, useRef } from 'react';

/** 화면을 떠난 뒤 늦게 끝난 요청이 상태를 바꾸지 않게 한다. */
export function useMountedRef() {
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return mounted;
}
