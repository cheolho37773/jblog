import { useCallback, useEffect, useRef } from 'react';
import { useFocusMemory } from './use-focus-memory';

/**
 * 포커스가 어디에도 없는가. 브라우저는 요소가 잠긴 뒤 다음 그리기 때 포커스를 문서 맨 위(body)로 보낸다.
 * 그 전에 도는 효과에서는 잠긴 요소가 아직 activeElement이므로, 잠긴 요소도 "없음"으로 본다.
 */
export function isFocusLost(): boolean {
  const active = document.activeElement;
  if (active === null || active === document.body) return true;
  return active instanceof HTMLButtonElement && active.disabled;
}

/**
 * 누른 버튼이 요청 중에 잠겼다 풀리면 포커스를 되돌린다. 브라우저는 잠긴 요소의 포커스를 body로 보내므로
 * 키보드 사용자가 Tab을 처음부터 눌러야 하기 때문이다.
 *
 * - 누를 때(`remember`) 그 버튼에 포커스가 있었던 경우만 기억한다. 포커스가 원래 없었으면 아무것도 하지 않는다.
 * - 풀린 때 포커스가 body이면 돌려준다. 사용자가 그사이 다른 곳으로 옮겼으면 빼앗지 않는다(useFocusMemory가 잊는다).
 * - 잠기는 시점이 아니라 누른 시점에 기억하는 이유: 확인창을 거치면 잠길 때는 포커스가 이미 확인창에 가 있다.
 * - `retarget`: 돌아갈 요소가 누른 요소가 아닐 때(라디오는 요청이 끝난 뒤 선택된 쪽) 고른다.
 */
export function useRefocusAfterPending(
  disabled: boolean,
  retarget: (pressed: HTMLElement) => HTMLElement | null = (pressed) => pressed,
): {
  remember(event: { currentTarget: HTMLElement }): void;
} {
  const memory = useFocusMemory<HTMLElement>();
  const wasDisabled = useRef(disabled);

  const remember = useCallback(
    (event: { currentTarget: HTMLElement }) => {
      const pressed = event.currentTarget;
      // 버튼은 자기 자신에, 라디오 묶음은 안의 어느 라디오에든 포커스가 있었으면 기억한다.
      if (pressed.contains(document.activeElement)) memory.remember(pressed, pressed);
      else memory.forget();
    },
    [memory],
  );

  useEffect(() => {
    const justEnabled = wasDisabled.current && !disabled;
    wasDisabled.current = disabled;
    if (!justEnabled) return;
    const pressed = memory.recall();
    memory.forget();
    if (!pressed?.isConnected || !isFocusLost()) return;
    retarget(pressed)?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- retarget은 호출마다 새 함수라도 풀린 때의 것만 쓰면 된다
  }, [disabled]);

  return { remember };
}
