'use client';

import { Box, X } from 'lucide-react';
import { OrderButtons, type OrderDirection } from '@/components/admin/OrderButtons';
import { TechLogo } from '@/components/admin/TechLogo';
import { AdminIconButton } from '@/components/admin/ui/AdminIconButton';
import type { TechLogoLookup } from '@/lib/tech-icons/use-tech-icon-lookup';
import { TECH_MESSAGES } from '../lib/project-messages';

/** 뺀 뒤 포커스를 옮길 "빼기" 버튼을 찾는 표시. */
export const REMOVE_BUTTON_ATTRIBUTE = 'data-remove-tech';

const LOGO_SIZE = 20;

export type ChosenTech = {
  id: number;
  name: string;
  iconKey: string;
  /** 불러온 목록에 없다(그사이 삭제됨). 빼야 저장된다. */
  deleted: boolean;
};

type ChosenTechListProps = {
  techs: ChosenTech[];
  lookupLogo: TechLogoLookup;
  onMove: (id: number, direction: OrderDirection) => void;
  onRemove: (id: number) => void;
};

/** 조회 중이거나 실패하면 빈 자리, 맞는 로고가 없으면 Box. 로고 없이도 줄은 쓸 수 있다. */
function Logo({ logo }: { logo: ReturnType<TechLogoLookup> }) {
  if (logo === undefined) return <span aria-hidden="true" className="size-5 shrink-0" />;
  if (logo === null) {
    return <Box aria-hidden="true" size={LOGO_SIZE} className="text-muted shrink-0" />;
  }
  // 공용 TechLogo는 24px이라 이 줄에서만 20으로 줄인다.
  return (
    <span className="text-body flex shrink-0 [&>svg]:size-5">
      <TechLogo path={logo.path} />
    </span>
  );
}

/** 고른 순서대로 보이는 기술 목록. 줄마다 로고·이름·순서 버튼·빼기 버튼이 있다 (지시서 M4-U7 규약 11). */
export function ChosenTechList({ techs, lookupLogo, onMove, onRemove }: ChosenTechListProps) {
  return (
    <ol aria-label="고른 기술" className="flex flex-col gap-2">
      {techs.map(({ id, name, iconKey, deleted }, index) => (
        // 이름이 들어갈 때는 한 줄이고, 이름이 길어 안 들어갈 때만 버튼 묶음이 아래 줄로 내려간다.
        <li
          key={id}
          className="border-admin-line rounded-admin-control flex flex-wrap items-center gap-x-1 gap-y-0 border py-1 pl-3"
        >
          <div className="flex min-h-11 min-w-0 flex-auto items-center gap-2">
            <Logo logo={lookupLogo(iconKey)} />
            <div className="min-w-0">
              <p className="text-b5-medium text-strong wrap-anywhere">{name}</p>
              {deleted && <p className="text-b5 text-danger">{TECH_MESSAGES.deleted}</p>}
            </div>
          </div>
          <div className="ml-auto flex items-center gap-1">
            <OrderButtons
              id={id}
              name={name}
              index={index}
              lastIndex={techs.length - 1}
              locked={false}
              onMove={(direction) => onMove(id, direction)}
            />
            <AdminIconButton
              label={`${name} 빼기`}
              icon={X}
              {...{ [REMOVE_BUTTON_ATTRIBUTE]: id }}
              onClick={() => onRemove(id)}
            />
          </div>
        </li>
      ))}
    </ol>
  );
}
