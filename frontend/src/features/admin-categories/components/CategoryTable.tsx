import { Button } from '@/components/ui/Button';
import { cn } from '@/lib/cn';
import type { AdminCategory } from '../lib/category-api';

const COLUMN_TITLES = ['순서', '이름', 'slug', '글 수', '활성', '작업'];
const ACTION_BUTTON = 'px-3 py-1.5 text-b5-medium';
const HEAD_CELL = 'text-b5-medium text-muted px-3 py-2 text-left whitespace-nowrap';
const CELL = 'text-b5 text-body px-3 py-3 align-middle';

export type OrderDirection = 'up' | 'down';

/** 순서 버튼을 화면 쪽에서 다시 찾을 때(포커스 복원) 쓰는 표시. */
export const orderButtonKey = (id: number, direction: OrderDirection) => `${id}-${direction}`;

/** 글 수 칸의 글자. 작업본에서만 이 카테고리를 고른 글이 있으면 같은 칸에 덧붙인다. */
function postCountText({ postCount, draftOnlyCount }: AdminCategory): string {
  return draftOnlyCount > 0 ? `${postCount} · 작업본만 ${draftOnlyCount}` : String(postCount);
}

export type CategoryRowHandlers = {
  /** 순서 변경 요청 중이면 모든 순서 버튼을 잠근다(중복 요청 방지). */
  orderLocked: boolean;
  isToggling: (category: AdminCategory) => boolean;
  onMove: (category: AdminCategory, direction: OrderDirection) => void;
  onToggleActive: (category: AdminCategory) => void;
  onEdit: (category: AdminCategory) => void;
  onDelete: (category: AdminCategory) => void;
};

function OrderButtons({
  category,
  index,
  lastIndex,
  handlers,
}: {
  category: AdminCategory;
  index: number;
  lastIndex: number;
  handlers: CategoryRowHandlers;
}) {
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
          aria-label={`${category.name} ${label}`}
          data-order-button={orderButtonKey(category.id, direction)}
          disabled={edge || handlers.orderLocked}
          onClick={() => handlers.onMove(category, direction)}
        >
          <span aria-hidden="true">{glyph}</span>
        </Button>
      ))}
    </div>
  );
}

/** 활성 스위치. 모양은 ThemeToggle(UI §5.1)과 같고, 켜짐은 채운 주색으로 구분한다. */
function ActiveSwitch({
  category,
  disabled,
  onToggle,
}: {
  category: AdminCategory;
  disabled: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={category.isActive}
      aria-label={`${category.name} 활성`}
      disabled={disabled}
      onClick={onToggle}
      className={cn(
        'relative h-7 w-12 shrink-0 rounded-full after:absolute after:-inset-2 after:content-[""] disabled:cursor-not-allowed disabled:opacity-50',
        category.isActive ? 'bg-primary-strong' : 'bg-toggle-track',
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'bg-toggle-knob shadow-toggle absolute top-0.5 left-0.5 size-6 rounded-full transition-transform duration-200 ease-in-out',
          category.isActive && 'translate-x-5',
        )}
      />
    </button>
  );
}

/** 카테고리 목록 표 (지시서 M3-18 규약 3). 서버 순서 그대로 전체를 그린다. */
export function CategoryTable({
  categories,
  ...handlers
}: { categories: AdminCategory[] } & CategoryRowHandlers) {
  return (
    <div className="border-border overflow-x-auto rounded-lg border">
      <table className="w-full min-w-200 border-collapse">
        <thead className="bg-bg-subtle">
          <tr>
            {COLUMN_TITLES.map((title) => (
              <th key={title} scope="col" className={HEAD_CELL}>
                {title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-border divide-y">
          {categories.map((category, index) => (
            <tr key={category.id}>
              <td className={CELL}>
                <OrderButtons
                  category={category}
                  index={index}
                  lastIndex={categories.length - 1}
                  handlers={handlers}
                />
              </td>
              <td className={`${CELL} text-b4-medium text-strong min-w-40 wrap-anywhere`}>
                {category.name}
              </td>
              <td className={`${CELL} wrap-anywhere`}>{category.slug}</td>
              <td className={`${CELL} whitespace-nowrap`}>{postCountText(category)}</td>
              <td className={CELL}>
                <ActiveSwitch
                  category={category}
                  disabled={handlers.isToggling(category)}
                  onToggle={() => handlers.onToggleActive(category)}
                />
              </td>
              <td className={CELL}>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    className={ACTION_BUTTON}
                    aria-label={`${category.name} 편집`}
                    onClick={() => handlers.onEdit(category)}
                  >
                    편집
                  </Button>
                  <Button
                    variant="outline"
                    className={`${ACTION_BUTTON} text-danger`}
                    aria-label={`${category.name} 삭제`}
                    onClick={() => handlers.onDelete(category)}
                  >
                    삭제
                  </Button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
