'use client';

import { createContext, useContext, useId, type ReactNode } from 'react';
import { AdminCard } from '@/components/admin/ui/AdminCard';

// 발행 설정 카드들이 함께 쓰는 입력칸·안내·잠금 상태 (UI §5.10 입력칸·카드).

export const REFLECT_ON_PUBLISH = '수정사항 발행 시 반영';
const INSTANT_LABEL = '즉시 반영';
const TEXTAREA_ROWS = 3;

// :read-only는 select에도 맞는다(select는 편집 불가 요소). 그러면 카테고리 select의 글자가 흐려져 Light 대비가 4.5 밑이 되므로
// 읽기 전용 표시(opacity)는 input·textarea에만 건다.
export const INPUT_CLASS =
  'text-b4 bg-surface text-body placeholder:text-input-placeholder border-border-strong rounded-admin-control min-h-11.5 w-full border px-3.5 py-2 not-[select]:read-only:opacity-70';
export const LABEL_CLASS = 'text-b5-medium text-strong';
// 글자 버튼의 안쪽 여백(16)만큼 밖으로 당겨, 줄이 바뀌어도 버튼 글자가 다른 글자와 같은 끝에 맞는다.
export const INLINE_ACTION_CLASS = '-mx-4';
export const HINT_CLASS = 'text-b5 text-muted break-keep';

// 발행·폐기 요청 중에는 모든 입력을 잠근다(판정 8). 필드마다 넘기지 않고 패널 안에서 함께 읽는다.
export const LockedContext = createContext(false);

/** 발행 글(revision)의 즉시 반영 필드 조작(M3-12b2 규약 2~6). 초안·새 글이면 없다(모든 필드를 한 번에 저장한다). */
export interface InstantControls {
  /** 서버 요청 중이거나 편집이 잠겨 있으면 true: 저장·다른 즉시 반영과 동시에 보내지 않는다(규약 2). */
  disabled: boolean;
  /** 스위치에 보일 Featured 값(요청 중이면 고른 값). */
  featured: boolean;
  onFeaturedChange(checked: boolean): void;
  /** [주소 변경]: 주소 변경 확인창을 연다. */
  onChangeSlug(): void;
  /** [예약 변경]: 예약 시각 변경 확인창을 연다(예약 글만). */
  onChangeSchedule(): void;
}

/** "수정사항 발행 시 반영"과 구분되는 즉시 반영 표시. */
export function InstantLabel() {
  return <span className="text-b5-medium text-primary-text">{INSTANT_LABEL}</span>;
}

export function PanelCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    // 오른쪽 열은 288까지 좁아지므로 안쪽 여백을 넓은 화면에서도 20으로 둔다.
    <AdminCard className="tablet:p-5 flex flex-col gap-4">
      <h2 className="text-b4-medium text-strong">{title}</h2>
      {children}
    </AdminCard>
  );
}

export function TextField({
  label,
  value,
  onChange,
  multiline,
  maxLength,
  hint,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  multiline?: boolean;
  maxLength?: number;
  hint?: ReactNode;
}) {
  const inputId = useId();
  const locked = useContext(LockedContext);
  const inputProps = {
    id: inputId,
    value,
    maxLength,
    readOnly: locked,
    className: INPUT_CLASS,
  };
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={inputId} className={LABEL_CLASS}>
        {label}
      </label>
      {multiline ? (
        <textarea
          {...inputProps}
          rows={TEXTAREA_ROWS}
          onChange={(event) => onChange(event.target.value)}
        />
      ) : (
        <input {...inputProps} type="text" onChange={(event) => onChange(event.target.value)} />
      )}
      {hint}
    </div>
  );
}
