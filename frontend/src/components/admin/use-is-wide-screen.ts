import { useSyncExternalStore } from 'react';

// Tailwind의 tablet 브레이크포인트(768)와 같은 값. CSS 배치와 이 판정이 어긋나지 않게 한 곳에서 맞춘다.
const WIDE_QUERY = '(min-width: 768px)';

function subscribe(onChange: () => void) {
  if (typeof window.matchMedia !== 'function') return () => {};
  const query = window.matchMedia(WIDE_QUERY);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

// matchMedia가 없는 환경(jsdom)은 넓은 화면으로 본다.
const getSnapshot = () =>
  typeof window.matchMedia === 'function' ? window.matchMedia(WIDE_QUERY).matches : true;

// 관리자 틀은 브라우저에서만 처음 그려지므로 서버 값은 쓰이지 않는다. 서버에서 불려도 예외 없이 넓은 화면으로 답한다.
const getServerSnapshot = () => true;

/** 768 이상이면 true. 폭이 바뀌면 따라 바뀐다. 첫 렌더부터 맞는 값이라 모양이 바뀌는 깜빡임이 없다. */
export function useIsWideScreen(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
