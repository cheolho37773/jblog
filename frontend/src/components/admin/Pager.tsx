import { AdminButton } from '@/components/admin/ui/AdminButton';

/** 관리자 목록의 쪽 이동(이전·현재/전체·다음). 한 쪽뿐이면 그리지 않는다. */
export function Pager({
  page,
  totalPages,
  onMove,
}: {
  page: number;
  totalPages: number;
  onMove: (page: number) => void;
}) {
  if (totalPages <= 1) return null;
  return (
    <nav aria-label="페이지" className="flex items-center justify-center gap-3">
      <AdminButton variant="secondary" disabled={page <= 1} onClick={() => onMove(page - 1)}>
        이전
      </AdminButton>
      <span className="text-b5 text-muted">
        {page} / {totalPages}
      </span>
      <AdminButton
        variant="secondary"
        disabled={page >= totalPages}
        onClick={() => onMove(page + 1)}
      >
        다음
      </AdminButton>
    </nav>
  );
}
