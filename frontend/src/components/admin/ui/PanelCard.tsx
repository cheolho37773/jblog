import type { ReactNode } from 'react';
import { AdminCard } from '@/components/admin/ui/AdminCard';

type PanelCardProps = {
  title: string;
  /** 제목 줄 오른쪽에 두는 링크·버튼. */
  action?: ReactNode;
  children: ReactNode;
};

/** 제목(h2)과 내용이 있는 카드 한 장. 편집 화면 오른쪽 열과 대시보드가 쓴다. */
export function PanelCard({ title, action, children }: PanelCardProps) {
  const heading = <h2 className="text-b4-medium text-strong">{title}</h2>;
  return (
    // 오른쪽 열은 288까지 좁아지므로 안쪽 여백을 넓은 화면에서도 20으로 둔다.
    <AdminCard className="tablet:p-5 flex flex-col gap-4">
      {action ? (
        <div className="flex flex-wrap items-center justify-between gap-x-4">
          {heading}
          {action}
        </div>
      ) : (
        heading
      )}
      {children}
    </AdminCard>
  );
}
