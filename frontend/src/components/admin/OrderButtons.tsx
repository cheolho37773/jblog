import { ChevronDown, ChevronUp } from 'lucide-react';
import { AdminIconButton } from '@/components/admin/ui/AdminIconButton';

export type OrderDirection = 'up' | 'down';

/** 순서 버튼을 화면 쪽에서 다시 찾을 때(포커스 복원) 쓰는 표시. */
export const orderButtonKey = (id: number, direction: OrderDirection) => `${id}-${direction}`;

type OrderButtonsProps = {
  id: number;
  /** 접근 가능한 이름에 쓴다("<이름> 위로 이동"). */
  name: string;
  index: number;
  lastIndex: number;
  /** 순서 변경 요청 중이면 모든 순서 버튼을 잠근다(중복 요청 방지). */
  locked: boolean;
  /** true면 버튼 앞에 순서 번호(index + 1)를 보인다. 표의 순서 칸이 쓴다. */
  showPosition?: boolean;
  onMove: (direction: OrderDirection) => void;
};

/** 표의 한 행을 위·아래로 옮기는 버튼 한 쌍. 맨 위의 위로·맨 아래의 아래로는 끈다. */
export function OrderButtons({
  id,
  name,
  index,
  lastIndex,
  locked,
  showPosition = false,
  onMove,
}: OrderButtonsProps) {
  const buttons = [
    { direction: 'up', label: '위로 이동', icon: ChevronUp, edge: index === 0 },
    { direction: 'down', label: '아래로 이동', icon: ChevronDown, edge: index === lastIndex },
  ] as const;
  return (
    <div className="flex items-center gap-1">
      {showPosition && <span className="text-b5 text-muted min-w-5">{index + 1}</span>}
      {buttons.map(({ direction, label, icon, edge }) => (
        <AdminIconButton
          key={direction}
          label={`${name} ${label}`}
          icon={icon}
          data-order-button={orderButtonKey(id, direction)}
          disabled={edge || locked}
          onClick={() => onMove(direction)}
        />
      ))}
    </div>
  );
}
