import { useEffect, useRef, type RefObject } from 'react';

const currentMenuLink = (row: HTMLElement) =>
  row.querySelector<HTMLElement>('[aria-current="page"]');

/**
 * 메뉴를 옮길 때: 현재 메뉴가 줄 안에서 잘려 있을 때만 필요한 만큼 밀어 보이게 한다.
 * scrollIntoView는 페이지 세로 스크롤까지 움직이므로 쓰지 않는다(애니메이션도 없다).
 */
function revealCurrentMenu(row: HTMLElement) {
  const current = currentMenuLink(row);
  if (!current) return;
  const rowBox = row.getBoundingClientRect();
  const linkBox = current.getBoundingClientRect();
  const hiddenLeft = rowBox.left - linkBox.left;
  const hiddenRight = linkBox.right - rowBox.right;
  if (hiddenLeft > 0) row.scrollLeft -= hiddenLeft;
  else if (hiddenRight > 0) row.scrollLeft += hiddenRight;
}

/** 처음 열 때: 처음 위치(0)에서 현재 메뉴가 다 보일 만큼만 민다. 지금 위치와 상관없이 같은 값이 나온다. */
function placeCurrentMenuFromStart(row: HTMLElement) {
  const current = currentMenuLink(row);
  if (!current) return;
  const linkRightFromStart =
    current.getBoundingClientRect().right - row.getBoundingClientRect().left + row.scrollLeft;
  row.scrollLeft = Math.max(0, linkRightFromStart - row.clientWidth);
}

// 글꼴이 새로 요청되는 경우(unicode-range로 나뉜 글꼴)를 놓치지 않도록, ready 뒤에도 다시 "불러오는 중"이면 한 번 더 기다린다.
const MAX_FONT_WAITS = 3;

/** 웹 글꼴 적용을 기다린다. 글꼴 API가 없는 환경(jsdom)에서는 기다릴 것이 없으므로 false. */
async function waitForWebFonts(): Promise<boolean> {
  const fonts = typeof document === 'undefined' ? undefined : document.fonts;
  if (!fonts) return false;
  for (let waits = 0; waits < MAX_FONT_WAITS; waits += 1) {
    await fonts.ready;
    if (fonts.status !== 'loading') break;
  }
  return true;
}

// 글꼴을 기다리는 동안 사용자가 메뉴 줄을 직접 조작했는지 알아내는 이벤트. 값 비교는 쓰지 않는다:
// 글꼴이 적용되어 줄이 좁아지면 브라우저가 scrollLeft를 새 최대값으로 잘라 내는데, 그것은 사용자의 조작이 아니다.
const USER_INPUT_EVENTS = ['wheel', 'touchmove', 'pointerdown', 'focusin'] as const;

/**
 * 메뉴 줄 안에서 현재 메뉴가 보이도록 줄의 가로 스크롤 위치를 맞춘다(규약 2).
 * - 처음 열 때: 바로 한 번 놓고, 웹 글꼴이 적용된 뒤 같은 규칙으로 다시 놓는다(대체 글꼴 폭으로 정한 위치는 글꼴이 늦으면 어긋난다).
 *   그사이 사용자가 메뉴 줄을 조작했으면 다시 놓지 않는다.
 * - 메뉴를 옮기거나 창을 좁혀 사이드바가 가로 메뉴로 바뀔 때(isWide): 안 보일 때만 최소한으로 민다.
 */
export function useCurrentMenuInView(
  rowRef: RefObject<HTMLElement | null>,
  pathname: string,
  isWide: boolean,
) {
  const fontsSettled = useRef(false);
  const placedOnce = useRef(false);

  useEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    if (fontsSettled.current) {
      revealCurrentMenu(row);
      return;
    }
    if (placedOnce.current) revealCurrentMenu(row);
    else placeCurrentMenuFromStart(row);
    placedOnce.current = true;

    let cancelled = false;
    let userMoved = false;
    const markUserMoved = () => {
      userMoved = true;
    };
    for (const type of USER_INPUT_EVENTS)
      row.addEventListener(type, markUserMoved, { passive: true });
    const stopListening = () => {
      for (const type of USER_INPUT_EVENTS) row.removeEventListener(type, markUserMoved);
    };

    void waitForWebFonts().then((waited) => {
      // 경로가 바뀌었거나 사라졌으면(cleanup) 이 예약은 버린다.
      if (cancelled) return;
      stopListening();
      fontsSettled.current = true;
      if (waited && !userMoved) placeCurrentMenuFromStart(row);
    });
    return () => {
      cancelled = true;
      stopListening();
    };
  }, [rowRef, pathname, isWide]);
}
