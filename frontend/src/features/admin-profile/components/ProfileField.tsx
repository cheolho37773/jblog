import { useId, type ReactNode } from 'react';
import { cn } from '@/lib/cn';

// 라벨·입력·오류·도움말을 한 묶음으로 그리고, 도움말과 오류를 입력의 aria-describedby로 잇는다 (지시서 M4-08b 규약 6·9).

const CONTROL_CLASS =
  'text-b4 bg-input-bg text-body placeholder:text-input-placeholder w-full rounded-md border px-4 py-3 disabled:cursor-not-allowed disabled:opacity-50';

type ProfileFieldProps = {
  /** 입력 요소의 id. 첫 오류 필드로 포커스를 옮길 때 이 id로 찾는다. */
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  help?: ReactNode;
  disabled?: boolean;
  /** 주면 textarea로 그린다(줄 수). */
  rows?: number;
  /** 라벨을 화면에서 숨기고 보조기기에만 읽힌다(줄마다 이미 위치가 분명한 입력). */
  hideLabel?: boolean;
  inputMode?: 'email';
  /** 이 묶음 밖의 요소(예: 미리보기 설명)를 aria-describedby에 더 잇는다. */
  describedBy?: string;
  className?: string;
};

export function ProfileField({
  id,
  label,
  value,
  onChange,
  error,
  help,
  disabled,
  rows,
  hideLabel,
  inputMode,
  describedBy,
  className,
}: ProfileFieldProps) {
  const helpId = useId();
  const errorId = `${id}-error`;
  const descriptions = [help ? helpId : undefined, describedBy, error ? errorId : undefined]
    .filter(Boolean)
    .join(' ');
  const controlProps = {
    id,
    value,
    disabled,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': descriptions || undefined,
    className: cn(CONTROL_CLASS, error ? 'border-danger' : 'border-border-strong'),
  } as const;

  return (
    <div className={cn('flex flex-col gap-2', className)}>
      <label htmlFor={id} className={hideLabel ? 'sr-only' : 'text-b5-medium text-strong'}>
        {label}
      </label>
      {rows === undefined ? (
        <input
          type="text"
          inputMode={inputMode}
          onChange={(event) => onChange(event.target.value)}
          {...controlProps}
        />
      ) : (
        <textarea
          rows={rows}
          onChange={(event) => onChange(event.target.value)}
          {...controlProps}
        />
      )}
      {error && (
        <p id={errorId} className="text-b5 text-danger">
          {error}
        </p>
      )}
      {help && (
        <p id={helpId} className="text-b5 text-muted">
          {help}
        </p>
      )}
    </div>
  );
}
