import { Building2, Pencil, Trash2 } from 'lucide-react';
import { rowFocusKey } from '@/components/admin/use-row-removed-focus';
import { OrderButtons, type OrderDirection } from '@/components/admin/OrderButtons';
import { AdminIconButton } from '@/components/admin/ui/AdminIconButton';
import { StatusTag } from '@/components/admin/ui/StatusTag';
import {
  ADMIN_CELL,
  ADMIN_HEAD_CELL,
  ADMIN_PINNED_CELL,
  ADMIN_TABLE,
  ADMIN_TABLE_BODY,
  ADMIN_TABLE_WRAPPER,
} from '@/components/admin/ui/admin-table';
import { formatOngoingStart, formatPeriod, ONGOING_LABEL } from '@/lib/format-period';
import type { AdminExperience } from '../lib/experience-api';
import { MESSAGES, rowName } from '../lib/experience-messages';

const PLACEHOLDER_ICON_SIZE = 24;

export type ExperienceRowHandlers = {
  /** 순서 변경 요청 중이면 모든 순서 버튼을 잠근다(중복 요청 방지). */
  orderLocked: boolean;
  onMove: (experience: AdminExperience, direction: OrderDirection) => void;
  onEdit: (experience: AdminExperience) => void;
  onDelete: (experience: AdminExperience) => void;
};

type ExperienceTableProps = ExperienceRowHandlers & { experiences: AdminExperience[] };

const LOGO_BOX = 'size-12 shrink-0 rounded-lg';

/** 로고가 없으면 같은 크기의 아이콘 상자를 둔다. 장식 아이콘이라 스크린리더에는 글자로 알린다. */
function LogoMark({ logoUrl }: { logoUrl: string | null }) {
  if (logoUrl === null) {
    return (
      <span
        className={`${LOGO_BOX} bg-status-neutral-bg text-status-neutral-text flex items-center justify-center`}
      >
        <Building2 size={PLACEHOLDER_ICON_SIZE} aria-hidden="true" />
        <span className="sr-only">{MESSAGES.noLogo}</span>
      </span>
    );
  }
  // eslint-disable-next-line @next/next/no-img-element -- 직접 입력한 주소일 수 있어 최적화 대상이 아니다
  return <img src={logoUrl} alt="" className={`${LOGO_BOX} object-contain`} />;
}

/** 기간 칸. 진행 중이면 시작 연.월 뒤에 "진행 중" 표시를 붙인다. */
function PeriodText({ experience }: { experience: AdminExperience }) {
  const { startedOn, endedOn } = experience;
  if (startedOn && !endedOn) {
    return (
      <span className="inline-flex items-center gap-2 whitespace-nowrap">
        {formatOngoingStart(startedOn)} <StatusTag tone="success">{ONGOING_LABEL}</StatusTag>
      </span>
    );
  }
  return <span className="whitespace-nowrap">{formatPeriod(startedOn, endedOn)}</span>;
}

/** 경력 목록 표 (지시서 M4-U5 규약 2~4·6·8·9). 서버 순서 그대로 전체를 그리고, 좁은 폭에서는 표 안에서만 가로로 스크롤한다. */
export function ExperienceTable({ experiences, ...handlers }: ExperienceTableProps) {
  return (
    <div className={ADMIN_TABLE_WRAPPER}>
      <table className={ADMIN_TABLE}>
        <thead>
          <tr>
            <th scope="col" className={ADMIN_HEAD_CELL}>
              순서
            </th>
            <th scope="col" className={ADMIN_HEAD_CELL}>
              회사와 직함
            </th>
            <th scope="col" className={ADMIN_HEAD_CELL}>
              기간
            </th>
            {/* 편집·삭제 버튼은 이름이 있어 머리글 글자는 스크린리더만 읽는다. */}
            <th scope="col" className={`${ADMIN_HEAD_CELL} ${ADMIN_PINNED_CELL}`}>
              <span className="sr-only">작업</span>
            </th>
          </tr>
        </thead>
        <tbody className={ADMIN_TABLE_BODY}>
          {experiences.map((experience, index) => {
            const name = rowName(experience);
            return (
              <tr key={experience.id}>
                <td className={ADMIN_CELL}>
                  <OrderButtons
                    id={experience.id}
                    name={name}
                    index={index}
                    lastIndex={experiences.length - 1}
                    locked={handlers.orderLocked}
                    showPosition
                    onMove={(direction) => handlers.onMove(experience, direction)}
                  />
                </td>
                <td className={`${ADMIN_CELL} min-w-48`}>
                  <div className="flex items-center gap-3">
                    <LogoMark logoUrl={experience.logoUrl} />
                    <div className="flex flex-col">
                      <span className="text-b4-medium text-strong wrap-anywhere">
                        {experience.company}
                      </span>
                      <span className="text-admin-group text-muted wrap-anywhere">
                        {experience.role}
                      </span>
                    </div>
                  </div>
                </td>
                <td className={ADMIN_CELL}>
                  <PeriodText experience={experience} />
                </td>
                <td className={`${ADMIN_CELL} ${ADMIN_PINNED_CELL}`}>
                  <div className="flex items-center justify-end">
                    <AdminIconButton
                      label={`${name} 편집`}
                      icon={Pencil}
                      onClick={() => handlers.onEdit(experience)}
                    />
                    <AdminIconButton
                      label={`${name} 삭제`}
                      icon={Trash2}
                      data-row-focus={rowFocusKey('delete', experience.id)}
                      onClick={() => handlers.onDelete(experience)}
                    />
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
