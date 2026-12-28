'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import type { OrderDirection } from '@/components/admin/OrderButtons';
import { useOrderFocus } from '@/components/admin/use-order-focus';
import { swapOrder } from '@/lib/ordering/swap-order';
import {
  PROJECT_TECH_QUERY_KEY,
  ProjectApiError,
  fetchProjectTechOptions,
  type AdminProject,
  type ProjectTechOption,
} from '../lib/project-api';
import { TECH_STACK_MAX_COUNT } from '../lib/project-form';
import { TECH_MESSAGES } from '../lib/project-messages';
import { ChosenTechList, REMOVE_BUTTON_ATTRIBUTE } from './ChosenTechList';

const TECH_STACKS_PATH = '/admin/tech-stacks/project';

/**
 * 뺀 줄의 버튼은 사라지므로 포커스를 옮긴다: 같은 자리의 "빼기" → 마지막 줄의 "빼기" → 첫 체크박스 → 묶음.
 * 돌려주는 함수는 빼기 직전에 뺄 줄의 자리(0부터)로 부른다.
 */
function useFocusAfterRemove(chosenIds: number[]) {
  const groupRef = useRef<HTMLFieldSetElement>(null);
  const removedIndex = useRef<number | null>(null);

  useEffect(() => {
    const group = groupRef.current;
    const index = removedIndex.current;
    if (!group || index === null) return;
    removedIndex.current = null;
    const removeButtons = group.querySelectorAll<HTMLElement>(`[${REMOVE_BUTTON_ATTRIBUTE}]`);
    const sameOrLast = removeButtons[Math.min(index, removeButtons.length - 1)];
    const firstCheckbox = group.querySelector<HTMLElement>('input[type="checkbox"]');
    (sameOrLast ?? firstCheckbox ?? group).focus();
  }, [chosenIds]);

  return {
    groupRef,
    rememberRemoved: (index: number) => {
      removedIndex.current = index;
    },
  };
}

function TechCheckboxes({
  options,
  chosenIds,
  onToggle,
}: {
  options: ProjectTechOption[];
  chosenIds: number[];
  onToggle: (tech: ProjectTechOption, checked: boolean) => void;
}) {
  const full = chosenIds.length >= TECH_STACK_MAX_COUNT;
  return (
    <div className="flex flex-wrap gap-x-4">
      {options.map((tech) => {
        const checked = chosenIds.includes(tech.id);
        return (
          <label
            key={tech.id}
            className="text-b5 text-body flex min-h-11 items-center gap-2 wrap-anywhere"
          >
            <input
              type="checkbox"
              checked={checked}
              disabled={full && !checked}
              onChange={(event) => onToggle(tech, event.target.checked)}
              className="accent-primary-strong size-4 shrink-0"
            />
            {tech.name}
          </label>
        );
      })}
    </div>
  );
}

function EmptyOptions() {
  return (
    <p className="text-b5 text-muted">
      {TECH_MESSAGES.empty}{' '}
      <Link href={TECH_STACKS_PATH} className="text-primary-text underline">
        기술스택 등록하기
      </Link>
    </p>
  );
}

type TechStackFieldProps = {
  /** 고른 순서의 id. */
  chosenIds: number[];
  onChange: (ids: number[]) => void;
  /** 화면을 열 때 저장돼 있던 기술. 목록 조회가 실패해도 이름을 보이려고 쓴다. */
  initialTechs: AdminProject['techStacks'];
};

/** 프로젝트에 쓴 기술을 고르고 순서를 정한다 (지시서 M4-10b 규약 15). 요청은 저장할 때 한꺼번에 간다. */
export function TechStackField({ chosenIds, onChange, initialTechs }: TechStackFieldProps) {
  const options = useQuery({ queryKey: PROJECT_TECH_QUERY_KEY, queryFn: fetchProjectTechOptions });
  // 고른 뒤 목록에서 사라진 기술도 이름을 보일 수 있게, 고른 기술의 이름을 따로 기억한다.
  const [knownNames, setKnownNames] = useState(
    () => new Map(initialTechs.map((tech) => [tech.id, tech.name])),
  );
  const { groupRef, rememberRemoved } = useFocusAfterRemove(chosenIds);
  const { containerRef, remember } = useOrderFocus({ ids: chosenIds, pending: false });

  const listed = new Map(options.data?.map((tech) => [tech.id, tech.name]));
  const chosen = chosenIds.map((id) => ({
    id,
    name: listed.get(id) ?? knownNames.get(id) ?? '',
    // 조회가 실패했거나 아직이면 삭제됐는지 알 수 없다.
    deleted: options.isSuccess && !listed.has(id),
  }));
  const signedOut = options.error instanceof ProjectApiError && options.error.isSignedOut;

  function toggle(tech: ProjectTechOption, checked: boolean) {
    if (!checked) {
      onChange(chosenIds.filter((id) => id !== tech.id));
      return;
    }
    setKnownNames((names) => new Map(names).set(tech.id, tech.name));
    onChange([...chosenIds, tech.id]);
  }

  function move(id: number, direction: OrderDirection) {
    remember({ id, direction });
    onChange(swapOrder(chosenIds, chosenIds.indexOf(id), direction));
  }

  function remove(id: number) {
    rememberRemoved(chosenIds.indexOf(id));
    onChange(chosenIds.filter((chosenId) => chosenId !== id));
  }

  return (
    <fieldset ref={groupRef} tabIndex={-1} className="flex min-w-0 flex-col gap-3">
      <legend className="text-b5-medium text-strong mb-3">기술스택</legend>
      <p className="text-b5 text-muted">{TECH_MESSAGES.help}</p>
      {options.isError && !signedOut && (
        <p role="alert" className="text-b5 text-danger">
          {TECH_MESSAGES.loadFailed}
        </p>
      )}
      {options.isSuccess && options.data.length === 0 && <EmptyOptions />}
      <TechCheckboxes options={options.data ?? []} chosenIds={chosenIds} onToggle={toggle} />
      <p aria-live="polite" className="text-b5 text-muted empty:hidden">
        {chosenIds.length >= TECH_STACK_MAX_COUNT ? TECH_MESSAGES.limit : ''}
      </p>
      <div ref={containerRef}>
        {chosen.length > 0 && <ChosenTechList techs={chosen} onMove={move} onRemove={remove} />}
      </div>
    </fieldset>
  );
}
