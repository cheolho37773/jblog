import { OrderButtons, type OrderDirection } from '@/components/admin/OrderButtons';
import { Button } from '@/components/ui/Button';
import { formatPeriod } from '@/lib/format-period';
import type { AdminExperience } from '../lib/experience-api';
import { MESSAGES, rowName } from '../lib/experience-messages';

const COLUMN_TITLES = ['순서', '로고', '회사', '직함', '기간', '작업'];
const ACTION_BUTTON = 'px-3 py-1.5 text-b5-medium';
const HEAD_CELL = 'text-b5-medium text-muted px-3 py-2 text-left whitespace-nowrap';
const CELL = 'text-b5 text-body px-3 py-3 align-middle';

export type ExperienceRowHandlers = {
  /** 순서 변경 요청 중이면 모든 순서 버튼을 잠근다(중복 요청 방지). */
  orderLocked: boolean;
  onMove: (experience: AdminExperience, direction: OrderDirection) => void;
  onEdit: (experience: AdminExperience) => void;
  onDelete: (experience: AdminExperience) => void;
};

type ExperienceTableProps = ExperienceRowHandlers & { experiences: AdminExperience[] };

function LogoCell({ logoUrl }: { logoUrl: string | null }) {
  if (logoUrl === null) {
    return <span className="text-muted whitespace-nowrap">{MESSAGES.noLogo}</span>;
  }
  // eslint-disable-next-line @next/next/no-img-element -- 직접 입력한 주소일 수 있어 최적화 대상이 아니다
  return <img src={logoUrl} alt="" className="size-6 object-contain" />;
}

/** 경력 목록 표 (지시서 M4-09 규약 2~4). 서버 순서 그대로 전체를 그리고, 좁은 폭에서는 표 안에서만 가로로 스크롤한다. */
export function ExperienceTable({ experiences, ...handlers }: ExperienceTableProps) {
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
          {experiences.map((experience, index) => {
            const name = rowName(experience);
            return (
              <tr key={experience.id}>
                <td className={CELL}>
                  <OrderButtons
                    id={experience.id}
                    name={name}
                    index={index}
                    lastIndex={experiences.length - 1}
                    locked={handlers.orderLocked}
                    onMove={(direction) => handlers.onMove(experience, direction)}
                  />
                </td>
                <td className={CELL}>
                  <LogoCell logoUrl={experience.logoUrl} />
                </td>
                <td className={`${CELL} text-b4-medium text-strong min-w-40 wrap-anywhere`}>
                  {experience.company}
                </td>
                <td className={`${CELL} min-w-40 wrap-anywhere`}>{experience.role}</td>
                <td className={`${CELL} whitespace-nowrap`}>
                  {formatPeriod(experience.startedOn, experience.endedOn)}
                </td>
                <td className={CELL}>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="outline"
                      className={ACTION_BUTTON}
                      aria-label={`${name} 편집`}
                      onClick={() => handlers.onEdit(experience)}
                    >
                      편집
                    </Button>
                    <Button
                      variant="outline"
                      className={`${ACTION_BUTTON} text-danger`}
                      aria-label={`${name} 삭제`}
                      onClick={() => handlers.onDelete(experience)}
                    >
                      삭제
                    </Button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
