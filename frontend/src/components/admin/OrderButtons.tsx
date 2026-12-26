import { Button } from '@/components/ui/Button';

export type OrderDirection = 'up' | 'down';

const ACTION_BUTTON = 'px-3 py-1.5 text-b5-medium';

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
  onMove: (direction: OrderDirection) => void;
};

/** 표의 한 행을 위·아래로 옮기는 버튼 한 쌍. 맨 위의 위로·맨 아래의 아래로는 끈다. */
export function OrderButtons({ id, name, index, lastIndex, locked, onMove }: OrderButtonsProps) {
  const buttons: Array<{ direction: OrderDirection; label: string; glyph: string; edge: boolean }> =
    [
      { direction: 'up', label: '위로 이동', glyph: '↑', edge: index === 0 },
      { direction: 'down', label: '아래로 이동', glyph: '↓', edge: index === lastIndex },
    ];
  return (
    <div className="flex gap-1">
      {buttons.map(({ direction, label, glyph, edge }) => (
        <Button
          key={direction}
          variant="outline"
          className={ACTION_BUTTON}
          aria-label={`${name} ${label}`}
          data-order-button={orderButtonKey(id, direction)}
          disabled={edge || locked}
          onClick={() => onMove(direction)}
        >
          <span aria-hidden="true">{glyph}</span>
        </Button>
      ))}
    </div>
  );
}
