import { useEffect, useRef, type RefObject } from 'react';

/**
 * 관리자 모달 창(<dialog>)을 마운트할 때 모달로 열고, 연 때 포커스가 있던 곳을 기억했다가 창이 사라진 뒤 돌려 준다
 * (Esc·닫기 버튼·선택 모두). 닫는 동안은 바깥이 inert라 포커스를 옮길 수 없으므로 창이 DOM에서 빠진 뒤에 한다.
 * 호출한 쪽이 다른 곳(예: 본문 입력)에 포커스를 두려면 창이 닫힌 뒤의 효과에서 하면 이 복귀를 덮어쓴다.
 * 이미지 선택 창(M3-12a)과 에디터 충돌 확인창(M3-12b1)이 함께 쓴다.
 */
export function useFocusReturn(dialogRef: RefObject<HTMLDialogElement | null>, enabled: boolean) {
  const enabledRef = useRef(enabled);
  useEffect(() => {
    enabledRef.current = enabled;
  });
  const opener = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    // 개발 모드의 효과 재실행에서는 showModal이 옮긴 포커스를 다시 기억하지 않는다.
    if (opener.current === null && document.activeElement instanceof HTMLElement) {
      opener.current = document.activeElement;
    }
    if (!dialog.open) dialog.showModal();
    return () => {
      if (enabledRef.current && !dialog.isConnected) opener.current?.focus();
    };
  }, [dialogRef]);
}
