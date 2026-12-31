import { Pencil, Trash2 } from 'lucide-react';
import { rowFocusKey } from '@/components/admin/use-row-removed-focus';
import { OrderButtons, type OrderDirection } from '@/components/admin/OrderButtons';
import { AdminIconButton } from '@/components/admin/ui/AdminIconButton';
import {
  ADMIN_CELL,
  ADMIN_HEAD_CELL,
  ADMIN_PINNED_CELL,
  ADMIN_TABLE,
  ADMIN_TABLE_BODY,
  ADMIN_TABLE_WRAPPER,
} from '@/components/admin/ui/admin-table';
import { Switch } from '@/components/ui/Switch';
import type { AdminCategory } from '../lib/category-api';

/** 글 칸의 글자. 작업본에서만 이 카테고리를 고른 글이 있으면 같은 칸에 덧붙인다. */
function postCountText({ postCount, draftOnlyCount }: AdminCategory): string {
  const total = `${postCount}개`;
  return draftOnlyCount > 0 ? `${total} · 작업본만 ${draftOnlyCount}개` : total;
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

/** 카테고리 목록 표 (지시서 M4-U5 규약 2~4·7·9). 서버 순서 그대로 전체를 그린다. */
export function CategoryTable({
  categories,
  ...handlers
}: { categories: AdminCategory[] } & CategoryRowHandlers) {
  return (
    <div className={ADMIN_TABLE_WRAPPER}>
      <table className={ADMIN_TABLE}>
        <thead>
          <tr>
            <th scope="col" className={ADMIN_HEAD_CELL}>
              순서
            </th>
            <th scope="col" className={ADMIN_HEAD_CELL}>
              이름
            </th>
            <th scope="col" className={ADMIN_HEAD_CELL}>
              글
            </th>
            <th scope="col" className={ADMIN_HEAD_CELL}>
              활성
            </th>
            {/* 편집·삭제 버튼은 이름이 있어 머리글 글자는 스크린리더만 읽는다. */}
            <th scope="col" className={`${ADMIN_HEAD_CELL} ${ADMIN_PINNED_CELL}`}>
              <span className="sr-only">작업</span>
            </th>
          </tr>
        </thead>
        <tbody className={ADMIN_TABLE_BODY}>
          {categories.map((category, index) => (
            <tr key={category.id}>
              <td className={ADMIN_CELL}>
                <OrderButtons
                  id={category.id}
                  name={category.name}
                  index={index}
                  lastIndex={categories.length - 1}
                  locked={handlers.orderLocked}
                  showPosition
                  onMove={(direction) => handlers.onMove(category, direction)}
                />
              </td>
              <td className={`${ADMIN_CELL} min-w-48`}>
                <div className="flex flex-col">
                  <span className="text-b4-medium text-strong wrap-anywhere">{category.name}</span>
                  <span className="text-admin-group text-muted wrap-anywhere">{category.slug}</span>
                </div>
              </td>
              <td className={`${ADMIN_CELL} whitespace-nowrap`}>{postCountText(category)}</td>
              <td className={ADMIN_CELL}>
                <Switch
                  label={`${category.name} 활성`}
                  checked={category.isActive}
                  disabled={handlers.isToggling(category)}
                  onToggle={() => handlers.onToggleActive(category)}
                />
              </td>
              <td className={`${ADMIN_CELL} ${ADMIN_PINNED_CELL}`}>
                <div className="flex items-center justify-end">
                  <AdminIconButton
                    label={`${category.name} 편집`}
                    icon={Pencil}
                    onClick={() => handlers.onEdit(category)}
                  />
                  <AdminIconButton
                    label={`${category.name} 삭제`}
                    icon={Trash2}
                    data-row-focus={rowFocusKey('delete', category.id)}
                    onClick={() => handlers.onDelete(category)}
                  />
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
