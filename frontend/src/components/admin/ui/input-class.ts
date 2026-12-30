// 관리자 입력칸의 공통 모양 (UI §5.10 입력칸). 글 편집 카드와 FormField가 함께 쓴다.
// :read-only는 select에도 맞는다(select는 편집 불가 요소). 그러면 카테고리 select의 글자가 흐려져 Light 대비가 4.5 밑이 되므로
// 읽기 전용 표시(opacity)는 input·textarea에만 건다.
export const ADMIN_INPUT_CLASS =
  'text-b4 bg-surface text-body placeholder:text-input-placeholder border-border-strong rounded-admin-control min-h-11.5 w-full border px-3.5 py-2 not-[select]:read-only:opacity-70';
