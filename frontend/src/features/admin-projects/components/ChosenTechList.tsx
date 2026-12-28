'use client';

import { OrderButtons, type OrderDirection } from '@/components/admin/OrderButtons';
import { Button } from '@/components/ui/Button';
import { TECH_MESSAGES } from '../lib/project-messages';

/** 뺀 뒤 포커스를 옮길 "빼기" 버튼을 찾는 표시. */
export const REMOVE_BUTTON_ATTRIBUTE = 'data-remove-tech';

export type ChosenTech = {
  id: number;
  name: string;
  /** 불러온 목록에 없다(그사이 삭제됨). 빼야 저장된다. */
  deleted: boolean;
};

type ChosenTechListProps = {
  techs: ChosenTech[];
  onMove: (id: number, direction: OrderDirection) => void;
  onRemove: (id: number) => void;
};

/** 고른 순서대로 보이는 기술 목록. 줄마다 순서 버튼과 빼기 버튼이 있다 (지시서 M4-10b 규약 15). */
export function ChosenTechList({ techs, onMove, onRemove }: ChosenTechListProps) {
  return (
    <ol
      aria-label="고른 기술"
      className="border-border divide-border flex flex-col divide-y rounded-md border"
    >
      {techs.map(({ id, name, deleted }, index) => (
        <li key={id} className="flex items-center gap-2 px-3 py-2">
          <div className="min-w-0 flex-1">
            <p className="text-b5-medium text-strong wrap-anywhere">{name}</p>
            {deleted && <p className="text-b5 text-danger">{TECH_MESSAGES.deleted}</p>}
          </div>
          <OrderButtons
            id={id}
            name={name}
            index={index}
            lastIndex={techs.length - 1}
            locked={false}
            onMove={(direction) => onMove(id, direction)}
          />
          <Button
            variant="outline"
            className="text-b5-medium shrink-0 px-3 py-1.5"
            aria-label={`${name} 빼기`}
            {...{ [REMOVE_BUTTON_ATTRIBUTE]: id }}
            onClick={() => onRemove(id)}
          >
            빼기
          </Button>
        </li>
      ))}
    </ol>
  );
}
