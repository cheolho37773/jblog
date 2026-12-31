'use client';

import { useEffect, useRef, useState } from 'react';
import { DialogActions } from '@/components/admin/AdminDialog';
import { AdminButton } from '@/components/admin/ui/AdminButton';
import type { ImageAlign, ImageLayout, ImageWidth } from '@/lib/markdown-editor/markdown-commands';

// [이미지 배치] 패널 (지시서 M3-11b 규약 11): 폭·정렬을 고르고 [적용]·[취소]. 열 때마다 기본값으로 시작한다.
// 닫기·포커스 복귀는 버튼을 가진 EditorToolbar가 맡고, 이 컴포넌트는 값 선택과 키보드 닫기(Esc)만 다룬다.

const WIDTH_OPTIONS: ReadonlyArray<{ value: ImageWidth; label: string }> = [
  { value: '25%', label: '25%' },
  { value: '33%', label: '33%' },
  { value: '50%', label: '50%' },
  { value: '75%', label: '75%' },
  { value: '100%', label: '100%' },
];
const ALIGN_OPTIONS: ReadonlyArray<{ value: ImageAlign; label: string }> = [
  { value: 'left', label: '왼쪽' },
  { value: 'center', label: '가운데' },
  { value: 'right', label: '오른쪽' },
];

const DEFAULT_LAYOUT: ImageLayout = { width: '50%', align: 'center' };

function RadioGroup<Value extends string>({
  label,
  name,
  options,
  value,
  onChange,
}: {
  label: string;
  name: string;
  options: ReadonlyArray<{ value: Value; label: string }>;
  value: Value;
  onChange: (value: Value) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <span className="text-b5-medium text-strong">{label}</span>
      <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-x-4 gap-y-2">
        {options.map((option) => (
          <label key={option.value} className="text-b5 text-body flex items-center gap-2">
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
              className="accent-primary size-4"
            />
            {option.label}
          </label>
        ))}
      </div>
    </div>
  );
}

export function ImageLayoutPanel({
  id,
  onApply,
  onCancel,
}: {
  id: string;
  onApply: (layout: ImageLayout) => void;
  /** [취소]와 Esc. 포커스를 [이미지 배치] 버튼으로 돌리는 일은 호출하는 쪽이 한다. */
  onCancel: () => void;
}) {
  const [layout, setLayout] = useState<ImageLayout>(DEFAULT_LAYOUT);
  const panelRef = useRef<HTMLDivElement>(null);

  // 열리면 선택된 폭으로 포커스를 옮겨 키보드로 바로 고를 수 있게 한다.
  useEffect(() => {
    panelRef.current?.querySelector<HTMLInputElement>('input[type="radio"]:checked')?.focus();
  }, []);

  // 포커스가 패널 밖(본문 입력 등)에 있어도 Esc로 닫힌다.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onCancel();
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onCancel]);

  return (
    <div
      ref={panelRef}
      id={id}
      className="bg-surface border-border absolute top-full left-0 z-10 mt-2 flex w-72 flex-col gap-4 rounded-md border p-4 shadow-md"
    >
      <RadioGroup
        label="폭"
        name={`${id}-width`}
        options={WIDTH_OPTIONS}
        value={layout.width}
        onChange={(width) => setLayout((current) => ({ ...current, width }))}
      />
      <RadioGroup
        label="정렬"
        name={`${id}-align`}
        options={ALIGN_OPTIONS}
        value={layout.align}
        onChange={(align) => setLayout((current) => ({ ...current, align }))}
      />
      <DialogActions className="mt-0">
        <AdminButton type="button" variant="text" onClick={onCancel}>
          취소
        </AdminButton>
        <AdminButton type="button" variant="primary" onClick={() => onApply(layout)}>
          적용
        </AdminButton>
      </DialogActions>
    </div>
  );
}
