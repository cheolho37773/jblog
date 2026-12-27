import type { ComponentProps } from 'react';

/**
 * 표를 가로 스크롤 상자로 감싼다. 열의 최소 폭 합이 본문보다 크면 표가 페이지를 밀어내기 때문에,
 * 코드 블록(`pre`)처럼 넘침을 상자 안에서만 스크롤로 받는다.
 * 키보드 사용자도 스크롤할 수 있도록 상자에 `tabindex`를 둔다. 스타일은 prose-jblog.css의 `.table-scroll`이 맡는다.
 * 서버(RSC)와 관리자 프리뷰가 함께 쓰므로 서버 전용 API를 쓰지 않는다.
 */
// hast-util-to-jsx-runtime은 passNode를 켜지 않으면 `node`를 넘기지 않아 DOM 속성으로 새지 않는다
export function TableScroll(props: ComponentProps<'table'>) {
  return (
    <div className="table-scroll" role="group" aria-label="표" tabIndex={0}>
      <table {...props} />
    </div>
  );
}
