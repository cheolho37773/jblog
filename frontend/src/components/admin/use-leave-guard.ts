'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

const PRIMARY_BUTTON = 0;

/** 새 탭·새 창으로 열거나 내려받는 클릭. 지금 화면은 그대로 남는다. */
const keepsCurrentTab = (event: MouseEvent, link: HTMLAnchorElement): boolean =>
  event.button !== PRIMARY_BUTTON ||
  event.metaKey ||
  event.ctrlKey ||
  event.shiftKey ||
  event.altKey ||
  link.hasAttribute('download') ||
  (link.target !== '' && link.target !== '_self');

/** 같은 화면의 앵커(#…)인가. 화면은 그대로이고 스크롤만 옮긴다. */
const isSamePageAnchor = (url: URL): boolean =>
  url.href.includes('#') &&
  url.pathname === window.location.pathname &&
  url.search === window.location.search;

/** 이 클릭이 지금 화면을 떠나 갈 앱 안 주소(경로). 떠나지 않으면 null이다. 외부 주소는 브라우저 이탈 경고가 맡는다. */
function leavingHrefOf(event: MouseEvent): string | null {
  if (event.defaultPrevented || !(event.target instanceof Element)) return null;
  const link = event.target.closest('a[href]');
  if (!(link instanceof HTMLAnchorElement) || keepsCurrentTab(event, link)) return null;
  const url = new URL(link.href, window.location.href);
  if (url.origin !== window.location.origin || isSamePageAnchor(url)) return null;
  return `${url.pathname}${url.search}${url.hash}`;
}

/**
 * active인 동안 앱 안 링크를 누르면 이동을 멈추고 갈 주소를 pendingHref에 담는다 (지시서 M4-10b 규약 26).
 * 화면은 pendingHref가 있으면 확인창을 띄우고, confirm()이면 그 주소로 옮기고 cancel()이면 남는다.
 * 브라우저 뒤로가기는 막지 않는다(앱 라우터에 막을 방법이 없다). 새로고침·탭 닫기는 useUnloadWarning이 맡는다.
 */
export function useLeaveGuard(active: boolean): {
  pendingHref: string | null;
  confirm(): void;
  cancel(): void;
} {
  const router = useRouter();
  const [pendingHref, setPendingHref] = useState<string | null>(null);

  useEffect(() => {
    if (!active) return;
    function holdLeavingClick(event: MouseEvent) {
      const href = leavingHrefOf(event);
      if (href === null) return;
      event.preventDefault();
      event.stopPropagation();
      setPendingHref(href);
    }
    // next/link는 React 루트에서 클릭을 처리해 바로 이동한다. 그보다 먼저 받으려고 document의 capture 단계에서 듣는다.
    document.addEventListener('click', holdLeavingClick, { capture: true });
    return () => document.removeEventListener('click', holdLeavingClick, { capture: true });
  }, [active]);

  function confirm() {
    if (pendingHref === null) return;
    setPendingHref(null);
    // window.location으로 옮기면 브라우저 이탈 경고(beforeunload)가 한 번 더 뜬다.
    router.push(pendingHref);
  }

  return { pendingHref, confirm, cancel: () => setPendingHref(null) };
}
