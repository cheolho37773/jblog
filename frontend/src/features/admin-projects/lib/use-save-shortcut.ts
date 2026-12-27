'use client';

import { useEffect, useRef } from 'react';

const SAVE_KEY = 's';
const OPEN_DIALOG_SELECTOR = 'dialog[open]';

/**
 * 편집 화면 어디서나 쓰는 Cmd/Ctrl+S 저장 (지시서 M4-10b 규약 25). 확인창·이미지 선택 창이 열려 있으면 저장하지 않되
 * 브라우저 저장 창은 언제나 막는다.
 */
export function useSaveShortcut(onSave: () => void) {
  const latestSave = useRef(onSave);
  useEffect(() => {
    latestSave.current = onSave;
  });

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const withModifier = (event.ctrlKey || event.metaKey) && !event.altKey;
      if (!withModifier || event.key.toLowerCase() !== SAVE_KEY) return;
      // 본문 입력(CodeMirror)보다 먼저 받는다.
      event.preventDefault();
      event.stopPropagation();
      if (document.querySelector(OPEN_DIALOG_SELECTOR) === null) latestSave.current();
    }
    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true });
  }, []);
}
