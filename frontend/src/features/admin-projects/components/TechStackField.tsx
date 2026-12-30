'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { Plus } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { OrderDirection } from '@/components/admin/OrderButtons';
import { useOrderFocus } from '@/components/admin/use-order-focus';
import { AdminButton } from '@/components/admin/ui/AdminButton';
import { PanelCard } from '@/components/admin/ui/PanelCard';
import { useTechIconLookup } from '@/lib/tech-icons/use-tech-icon-lookup';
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

/** 뺀 뒤 포커스를 옮길 "기술 추가" 버튼을 찾는 표시. */
const PICKER_TOGGLE_ATTRIBUTE = 'data-tech-picker-toggle';
const TECH_STACKS_PATH = '/admin/tech-stacks/project';

/**
 * 뺀 줄의 버튼은 사라지므로 포커스를 옮긴다: 같은 자리의 "빼기" → 마지막 줄의 "빼기" → "기술 추가" 버튼.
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
    const addButton = group.querySelector<HTMLElement>(`[${PICKER_TOGGLE_ATTRIBUTE}]`);
    (sameOrLast ?? addButton ?? group).focus();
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

type KnownTech = { name: string; iconKey: string };

/**
 * 고른 id를 이름·로고 키가 있는 줄 정보로 바꾼다. 고른 뒤 목록에서 사라지거나 목록 조회가 실패해도
 * 이름과 로고 키를 쓸 수 있게, 저장돼 있던 기술과 고른 기술의 값을 따로 기억한다.
 */
function useChosenTechs({
  chosenIds,
  listedTechs,
  listLoaded,
  initialTechs,
}: {
  chosenIds: number[];
  /** 불러온 기술 목록. 아직이거나 실패했으면 없다. */
  listedTechs: ProjectTechOption[] | undefined;
  listLoaded: boolean;
  initialTechs: AdminProject['techStacks'];
}) {
  const [knownTechs, setKnownTechs] = useState(
    () => new Map<number, KnownTech>(initialTechs.map((tech) => [tech.id, tech])),
  );
  const listed = new Map<number, KnownTech>(listedTechs?.map((tech) => [tech.id, tech]));
  const chosen = chosenIds.map((id) => {
    const tech = listed.get(id) ?? knownTechs.get(id);
    return {
      id,
      name: tech?.name ?? '',
      iconKey: tech?.iconKey ?? '',
      // 조회가 실패했거나 아직이면 삭제됐는지 알 수 없다.
      deleted: listLoaded && !listed.has(id),
    };
  });
  // 로고는 고른 기술이 아니라 "불러온 목록 전체 + 저장돼 있던 기술"의 키로 한 번에 조회한다.
  // 그래야 기술을 더하고 빼도 키 집합이 바뀌지 않아 로고가 다시 사라지지 않는다. 목록 조회가 실패해도 저장된 기술의 로고는 나온다.
  const [initialIconKeys] = useState(() => initialTechs.map((tech) => tech.iconKey));
  const iconKeys = useMemo(
    () => [...initialIconKeys, ...(listedTechs?.map((tech) => tech.iconKey) ?? [])],
    [initialIconKeys, listedTechs],
  );
  const remember = (tech: ProjectTechOption) =>
    setKnownTechs((techs) => new Map(techs).set(tech.id, tech));
  return { chosen, iconKeys, remember };
}

/** 프로젝트에 쓴 기술을 고르고 순서를 정한다 (지시서 M4-U7 규약 11). 요청은 저장할 때 한꺼번에 간다. */
export function TechStackField({ chosenIds, onChange, initialTechs }: TechStackFieldProps) {
  const options = useQuery({ queryKey: PROJECT_TECH_QUERY_KEY, queryFn: fetchProjectTechOptions });
  const [pickerOpen, setPickerOpen] = useState(false);
  const pickerId = useId();
  const { groupRef, rememberRemoved } = useFocusAfterRemove(chosenIds);
  const { containerRef, remember } = useOrderFocus({ ids: chosenIds, pending: false });
  const {
    chosen,
    iconKeys,
    remember: rememberTech,
  } = useChosenTechs({
    chosenIds,
    listedTechs: options.data,
    listLoaded: options.isSuccess,
    initialTechs,
  });
  const lookupLogo = useTechIconLookup(iconKeys);
  const signedOut = options.error instanceof ProjectApiError && options.error.isSignedOut;

  function toggle(tech: ProjectTechOption, checked: boolean) {
    if (!checked) {
      onChange(chosenIds.filter((id) => id !== tech.id));
      return;
    }
    rememberTech(tech);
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
    <PanelCard title="기술스택">
      <fieldset ref={groupRef} tabIndex={-1} className="flex min-w-0 flex-col gap-3">
        <legend className="sr-only">기술스택</legend>
        <p className="text-b5 text-muted">{TECH_MESSAGES.help}</p>
        {options.isError && !signedOut && (
          <p role="alert" className="text-b5 text-danger">
            {TECH_MESSAGES.loadFailed}
          </p>
        )}
        {options.isSuccess && options.data.length === 0 && <EmptyOptions />}
        <div ref={containerRef} className="empty:hidden">
          {chosen.length > 0 && (
            <ChosenTechList
              techs={chosen}
              lookupLogo={lookupLogo}
              onMove={move}
              onRemove={remove}
            />
          )}
        </div>
        {/* 늘 그려 두어야 스크린리더가 변경을 읽는다. 비었을 때는 줄 사이 간격(gap-3) 하나를 되돌려 빈 간격이 두 배로 보이지 않게 한다. */}
        <p aria-live="polite" className="text-b5 text-muted empty:-mt-3">
          {chosenIds.length >= TECH_STACK_MAX_COUNT ? TECH_MESSAGES.limit : ''}
        </p>
        <AdminButton
          {...{ [PICKER_TOGGLE_ATTRIBUTE]: '' }}
          icon={Plus}
          className="w-full"
          aria-expanded={pickerOpen}
          aria-controls={pickerId}
          onClick={() => setPickerOpen((open) => !open)}
        >
          기술 추가
        </AdminButton>
        {/* 접힌 동안은 체크박스를 그리지 않아 화면과 스크린리더에서 모두 빠진다. */}
        <div id={pickerId} className="empty:hidden">
          {pickerOpen && (
            <TechCheckboxes options={options.data ?? []} chosenIds={chosenIds} onToggle={toggle} />
          )}
        </div>
      </fieldset>
    </PanelCard>
  );
}
