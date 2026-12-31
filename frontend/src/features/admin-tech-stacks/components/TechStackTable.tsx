import { Box, Pencil, Trash2 } from 'lucide-react';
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
import type { AdminTechStack } from '../lib/tech-stack-api';
import { slugWithoutLogo } from '../lib/tech-stack-messages';
import type { TechStackScopeView } from '../lib/tech-stack-scope-view';
import type { TechLogoLookup } from '@/lib/tech-icons/use-tech-icon-lookup';
import { TechLogo } from '@/components/admin/TechLogo';

const PLACEHOLDER_ICON_SIZE = 24;

export type TechStackRowHandlers = {
  /** 순서 변경 요청 중이면 모든 순서 버튼을 잠근다(중복 요청 방지). */
  orderLocked: boolean;
  isToggling: (techStack: AdminTechStack) => boolean;
  onMove: (techStack: AdminTechStack, direction: OrderDirection) => void;
  onToggleHome: (techStack: AdminTechStack) => void;
  onEdit: (techStack: AdminTechStack) => void;
  onDelete: (techStack: AdminTechStack) => void;
};

type TechStackTableProps = TechStackRowHandlers & {
  view: TechStackScopeView;
  techStacks: AdminTechStack[];
  /** 키로 찾은 로고. 아직 조회 중이거나 조회에 실패한 키는 undefined이고 그 로고 상자를 비운다. */
  logos: TechLogoLookup;
};

/** 로고 상자. 조회 중·실패(undefined)는 비워 두고, 맞는 로고가 없으면(null) Box 아이콘을 둔다. */
function LogoBox({ iconKey, logos }: { iconKey: string; logos: TechLogoLookup }) {
  const logo = logos(iconKey);
  return (
    <span className="border-admin-line bg-bg-subtle rounded-admin-control text-strong flex size-11 shrink-0 items-center justify-center border">
      {logo === null && (
        <Box size={PLACEHOLDER_ICON_SIZE} aria-hidden="true" className="text-muted" />
      )}
      {logo && <TechLogo path={logo.path} />}
    </span>
  );
}

/** 보조 글자: slug. 맞는 로고가 없다고 확인된 경우에만 그 사실을 덧붙인다(조회 중·실패에는 붙이지 않는다). */
function subText(techStack: AdminTechStack, logos: TechLogoLookup): string {
  return logos(techStack.iconKey) === null ? slugWithoutLogo(techStack.slug) : techStack.slug;
}

/** 기술스택 목록 표 (지시서 M4-U5 규약 2~5·7·9). 서버 순서 그대로 전체를 그리고, 좁은 폭에서는 표 안에서만 가로로 스크롤한다. */
export function TechStackTable({ view, techStacks, logos, ...handlers }: TechStackTableProps) {
  return (
    <div className={ADMIN_TABLE_WRAPPER}>
      <table className={ADMIN_TABLE}>
        <thead>
          <tr>
            <th scope="col" className={ADMIN_HEAD_CELL}>
              순서
            </th>
            <th scope="col" className={ADMIN_HEAD_CELL}>
              기술
            </th>
            {view.showsProjectCount && (
              <th scope="col" className={ADMIN_HEAD_CELL}>
                프로젝트
              </th>
            )}
            {view.showsHome && (
              <th scope="col" className={ADMIN_HEAD_CELL}>
                Home 노출
              </th>
            )}
            {/* 편집·삭제 버튼은 이름이 있어 머리글 글자는 스크린리더만 읽는다. */}
            <th scope="col" className={`${ADMIN_HEAD_CELL} ${ADMIN_PINNED_CELL}`}>
              <span className="sr-only">작업</span>
            </th>
          </tr>
        </thead>
        <tbody className={ADMIN_TABLE_BODY}>
          {techStacks.map((techStack, index) => (
            <tr key={techStack.id}>
              <td className={ADMIN_CELL}>
                <OrderButtons
                  id={techStack.id}
                  name={techStack.name}
                  index={index}
                  lastIndex={techStacks.length - 1}
                  locked={handlers.orderLocked}
                  showPosition
                  onMove={(direction) => handlers.onMove(techStack, direction)}
                />
              </td>
              <td className={`${ADMIN_CELL} min-w-48`}>
                <div className="flex items-center gap-3">
                  <LogoBox iconKey={techStack.iconKey} logos={logos} />
                  <div className="flex flex-col">
                    <span className="text-b4-medium text-strong wrap-anywhere">
                      {techStack.name}
                    </span>
                    <span className="text-admin-group text-muted wrap-anywhere">
                      {subText(techStack, logos)}
                    </span>
                  </div>
                </div>
              </td>
              {view.showsProjectCount && (
                <td className={`${ADMIN_CELL} whitespace-nowrap`}>{techStack.projectCount}개</td>
              )}
              {view.showsHome && (
                <td className={ADMIN_CELL}>
                  <Switch
                    label={`${techStack.name} Home 노출`}
                    checked={techStack.showOnHome}
                    disabled={handlers.isToggling(techStack)}
                    onToggle={() => handlers.onToggleHome(techStack)}
                  />
                </td>
              )}
              <td className={`${ADMIN_CELL} ${ADMIN_PINNED_CELL}`}>
                <div className="flex items-center justify-end">
                  <AdminIconButton
                    label={`${techStack.name} 편집`}
                    icon={Pencil}
                    onClick={() => handlers.onEdit(techStack)}
                  />
                  <AdminIconButton
                    label={`${techStack.name} 삭제`}
                    icon={Trash2}
                    data-row-focus={rowFocusKey('delete', techStack.id)}
                    onClick={() => handlers.onDelete(techStack)}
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
