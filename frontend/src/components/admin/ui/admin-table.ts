// 관리자 표(글·카테고리·기술스택·경력)가 함께 쓰는 클래스 (UI 기획서 §5.10).
// 표마다 따로 적으면 줄·간격·고정 방식이 어긋나서 한곳에 모았다.

// relative: sr-only 머리글(absolute)이 스크롤 상자 밖에 자리 잡아 페이지를 가로로 넓히지 않게 한다.
export const ADMIN_TABLE_WRAPPER = 'relative overflow-x-auto';

// 줄을 칸마다 아래 선으로 그리려고 border-separate를 쓴다. 작업 칸을 고정(sticky)하면 border-collapse의 선이 따라 움직이지 못해서다.
export const ADMIN_TABLE_BASE = 'w-full border-separate border-spacing-0';

/** 최소 폭 640. 글 목록처럼 칸이 더 많은 표는 ADMIN_TABLE_BASE에 자기 최소 폭을 더한다. */
export const ADMIN_TABLE = `${ADMIN_TABLE_BASE} min-w-160`;

/** 마지막 줄 아래에는 선을 그리지 않는다. */
export const ADMIN_TABLE_BODY = '[&>tr:last-child>td]:border-b-0';

export const ADMIN_HEAD_CELL = 'text-admin-group text-muted px-4 py-3 text-left whitespace-nowrap';

export const ADMIN_CELL = 'text-b5 text-body border-admin-line border-b px-4 py-3 align-middle';

// 표가 가로로 넘쳐도 편집·⋯ 버튼은 오른쪽에 고정되어 늘 보인다. 뒤 칸이 비치지 않게 배경을 준다.
// 768 미만은 고정한 칸이 다른 칸을 가려서 고정하지 않는다.
export const ADMIN_PINNED_CELL = 'bg-surface tablet:sticky tablet:right-0';
