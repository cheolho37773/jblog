import { OrderButtons, type OrderDirection } from '@/components/admin/OrderButtons';
import { Button } from '@/components/ui/Button';
import { Switch } from '@/components/ui/Switch';
import type { AdminTechStack } from '../lib/tech-stack-api';
import { MESSAGES } from '../lib/tech-stack-messages';
import type { TechStackScopeView } from '../lib/tech-stack-scope-view';
import type { TechLogoLookup } from '../lib/use-tech-icon-lookup';
import { TechLogo } from './TechLogo';

const columnTitles = (view: TechStackScopeView) => [
  '순서',
  '로고',
  '이름',
  'slug',
  ...(view.showsProjectCount ? ['프로젝트 수'] : []),
  ...(view.showsHome ? ['Home 노출'] : []),
  '작업',
];
const ACTION_BUTTON = 'px-3 py-1.5 text-b5-medium';
const HEAD_CELL = 'text-b5-medium text-muted px-3 py-2 text-left whitespace-nowrap';
const CELL = 'text-b5 text-body px-3 py-3 align-middle';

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
  /** 키로 찾은 로고. 아직 조회 중이거나 조회에 실패한 키는 undefined이고 그 로고 칸을 비운다. */
  logos: TechLogoLookup;
};

function LogoCell({ iconKey, logos }: { iconKey: string; logos: TechLogoLookup }) {
  const logo = logos(iconKey);
  if (logo === undefined) return null;
  if (logo === null) return <span className="text-muted whitespace-nowrap">{MESSAGES.noLogo}</span>;
  return <TechLogo path={logo.path} />;
}

/** 기술스택 목록 표 (지시서 M4-08a 규약 4·5). 서버 순서 그대로 전체를 그리고, 좁은 폭에서는 표 안에서만 가로로 스크롤한다. */
export function TechStackTable({ view, techStacks, logos, ...handlers }: TechStackTableProps) {
  return (
    <div className="border-border overflow-x-auto rounded-lg border">
      <table className="w-full min-w-200 border-collapse">
        <thead className="bg-bg-subtle">
          <tr>
            {columnTitles(view).map((title) => (
              <th key={title} scope="col" className={HEAD_CELL}>
                {title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-border divide-y">
          {techStacks.map((techStack, index) => (
            <tr key={techStack.id}>
              <td className={CELL}>
                <OrderButtons
                  id={techStack.id}
                  name={techStack.name}
                  index={index}
                  lastIndex={techStacks.length - 1}
                  locked={handlers.orderLocked}
                  onMove={(direction) => handlers.onMove(techStack, direction)}
                />
              </td>
              <td className={`${CELL} text-strong`}>
                <LogoCell iconKey={techStack.iconKey} logos={logos} />
              </td>
              <td className={`${CELL} text-b4-medium text-strong min-w-40 wrap-anywhere`}>
                {techStack.name}
              </td>
              <td className={`${CELL} wrap-anywhere`}>{techStack.slug}</td>
              {view.showsProjectCount && (
                <td className={`${CELL} whitespace-nowrap`}>{techStack.projectCount}</td>
              )}
              {view.showsHome && (
                <td className={CELL}>
                  <Switch
                    label={`${techStack.name} Home 노출`}
                    checked={techStack.showOnHome}
                    disabled={handlers.isToggling(techStack)}
                    onToggle={() => handlers.onToggleHome(techStack)}
                  />
                </td>
              )}
              <td className={CELL}>
                <div className="flex gap-2 whitespace-nowrap">
                  <Button
                    variant="outline"
                    className={ACTION_BUTTON}
                    aria-label={`${techStack.name} 편집`}
                    onClick={() => handlers.onEdit(techStack)}
                  >
                    편집
                  </Button>
                  <Button
                    variant="outline"
                    className={`${ACTION_BUTTON} text-danger`}
                    aria-label={`${techStack.name} 삭제`}
                    onClick={() => handlers.onDelete(techStack)}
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
