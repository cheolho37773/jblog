import type { ReactNode } from 'react';
import { AdminCard } from '@/components/admin/ui/AdminCard';

/** 편집 화면 오른쪽 열의 카드 한 장: 제목(h2)과 내용. */
export function PanelCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    // 오른쪽 열은 288까지 좁아지므로 안쪽 여백을 넓은 화면에서도 20으로 둔다.
    <AdminCard className="tablet:p-5 flex flex-col gap-4">
      <h2 className="text-b4-medium text-strong">{title}</h2>
      {children}
    </AdminCard>
  );
}
