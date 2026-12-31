'use client';

import { useRefocusAfterPending } from '@/components/admin/use-refocus-after-pending';
import { cn } from '@/lib/cn';

/**
 * 관리자 화면의 켜기·끄기 스위치. 메뉴·카테고리·Home 섹션 화면이 같은 모양을 쓴다.
 * 터치 영역은 after 가상 요소로 넓힌다(보이는 크기는 그대로).
 * 요청 중 잠겼다 풀리면 키보드로 누른 스위치로 포커스를 돌려준다(브라우저가 잠긴 요소의 포커스를 버리기 때문).
 */
export function Switch({
  checked,
  label,
  disabled,
  describedBy,
  onToggle,
}: {
  checked: boolean;
  label: string;
  disabled?: boolean;
  describedBy?: string;
  onToggle: () => void;
}) {
  const { remember } = useRefocusAfterPending(Boolean(disabled));
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      aria-describedby={describedBy}
      disabled={disabled}
      onClick={(event) => {
        remember(event);
        onToggle();
      }}
      className={cn(
        'relative h-7 w-12 shrink-0 rounded-full after:absolute after:-inset-2 after:content-[""] disabled:cursor-not-allowed disabled:opacity-50',
        checked ? 'bg-primary-strong' : 'bg-switch-off',
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'bg-toggle-knob shadow-toggle absolute top-0.5 left-0.5 size-6 rounded-full transition-transform duration-200 ease-in-out',
          checked && 'translate-x-5',
        )}
      />
    </button>
  );
}
