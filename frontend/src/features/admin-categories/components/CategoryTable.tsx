import { OrderButtons, type OrderDirection } from '@/components/admin/OrderButtons';
import { Button } from '@/components/ui/Button';
import { Switch } from '@/components/ui/Switch';
import type { AdminCategory } from '../lib/category-api';

const COLUMN_TITLES = ['순서', '이름', 'slug', '글 수', '활성', '작업'];
const ACTION_BUTTON = 'px-3 py-1.5 text-b5-medium';
const HEAD_CELL = 'text-b5-medium text-muted px-3 py-2 text-left whitespace-nowrap';
const CELL = 'text-b5 text-body px-3 py-3 align-middle';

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
                  id={category.id}
                  name={category.name}
                  index={index}
                  lastIndex={categories.length - 1}
                  locked={handlers.orderLocked}
                  onMove={(direction) => handlers.onMove(category, direction)}
                />
              </td>
              <td className={`${CELL} text-b4-medium text-strong min-w-40 wrap-anywhere`}>
                {category.name}
              </td>
              <td className={`${CELL} wrap-anywhere`}>{category.slug}</td>
              <td className={`${CELL} whitespace-nowrap`}>{postCountText(category)}</td>
              <td className={CELL}>
                <Switch
                  label={`${category.name} 활성`}
                  checked={category.isActive}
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
