import { useState } from 'react';

const STORAGE_KEY = 'jblog-admin-sidebar';
const COLLAPSED = 'collapsed';
const EXPANDED = 'expanded';

/**
 * 저장된 닫힘 여부. 저장값이 없거나 모르는 값이면 열림이다.
 * 저장소 접근은 브라우저 설정(쿠키·저장소 차단)이나 서버 실행에서 예외가 날 수 있는데,
 * 사이드바 모양 때문에 화면 전체가 깨지면 안 되므로 예외를 삼키고 열림으로 둔다.
 */
function readCollapsed(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === COLLAPSED;
  } catch {
    return false;
  }
}

function writeCollapsed(collapsed: boolean) {
  try {
    window.localStorage.setItem(STORAGE_KEY, collapsed ? COLLAPSED : EXPANDED);
  } catch {
    // 저장하지 못해도 그 화면에서는 여닫을 수 있어야 하므로 상태만 바꾸고 넘어간다.
  }
}

/**
 * 관리자 사이드바의 닫힘 여부와 여닫기.
 * 틀은 me 조회가 끝난 뒤 브라우저에서만 처음 그려지므로 useState 초기값에서 한 번 읽는다.
 * effect로 나중에 바꾸면 열렸다 닫히는 깜빡임이 생긴다. 서버에서 불리면 window가 없어 예외로 빠져 열림이 된다.
 */
export function useSidebarCollapsed() {
  const [collapsed, setCollapsed] = useState(readCollapsed);

  function toggle() {
    const next = !collapsed;
    setCollapsed(next);
    writeCollapsed(next);
  }

  return { collapsed, toggle };
}
