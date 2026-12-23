import { useCallback, useEffect, useRef, useState } from 'react';

/** 토스트가 보이는 시간. 공개 사이트의 복사 제한 토스트(CopyGuard)와 같다. */
export const TOAST_VISIBLE_MS = 3000;

/**
 * 잠깐 보였다 사라지는 안내 글자. 다시 띄우면 글자를 바꾸고 시간을 처음부터 센다.
 * 화면을 떠나면(언마운트) 타이머를 정리한다.
 */
export function useTimedMessage(visibleMs: number = TOAST_VISIBLE_MS) {
  const [message, setMessage] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  const show = useCallback(
    (text: string) => {
      clearTimeout(timer.current);
      setMessage(text);
      timer.current = setTimeout(() => {
        timer.current = undefined;
        setMessage('');
      }, visibleMs);
    },
    [visibleMs],
  );

  return { message, show };
}
