import { useId, type ReactNode } from 'react';
import { cn } from '@/lib/cn';

// 라벨·입력·오류·도움말을 한 묶음으로 그리고, 도움말과 오류를 입력의 aria-describedby로 잇는다 (지시서 M4-08b 규약 6·9, M4-09 규약 16).

const CONTROL_CLASS =
  'text-b4 bg-input-bg text-body placeholder:text-input-placeholder w-full rounded-md border px-4 py-3 disabled:cursor-not-allowed disabled:opacity-50';

const joinIds = (...ids: Array<string | undefined>): string => ids.filter(Boolean).join(' ');

type FormFieldProps = {
  /** 입력 요소의 id. 첫 오류 필드로 포커스를 옮길 때 이 id로 찾는다. */
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** 한 줄 입력의 종류. 날짜는 브라우저 달력 입력을 쓰고 값은 YYYY-MM-DD 문자열이다. */
  type?: 'text' | 'date';
  error?: string;
  help?: ReactNode;
  disabled?: boolean;
  /** 주면 textarea로 그린다(줄 수). */
  rows?: number;
  /** 라벨을 화면에서 숨기고 보조기기에만 읽힌다(줄마다 이미 위치가 분명한 입력). */
  hideLabel?: boolean;
  inputMode?: 'email';
  /** 입력 앞에 붙여 보이는 글자(예: 주소의 "/projects/"). 값에는 들어가지 않는다. */
  prefix?: string;
  /** 이 묶음 밖의 요소(예: 미리보기 설명)를 aria-describedby에 더 잇는다. */
  describedBy?: string;
  className?: string;
};

type ControlProps = Pick<FormFieldProps, 'type' | 'rows' | 'inputMode' | 'onChange'> & {
  controlProps: Record<string, unknown>;
};

/** 한 줄 입력 또는 textarea(rows를 주면). 둘의 공통 속성은 controlProps로 받는다. */
function Control({ controlProps, type, rows, inputMode, onChange }: ControlProps) {
  const handleChange = (event: { target: { value: string } }) => onChange(event.target.value);
  if (rows === undefined) {
    return <input type={type} inputMode={inputMode} onChange={handleChange} {...controlProps} />;
  }
  return <textarea rows={rows} onChange={handleChange} {...controlProps} />;
}

/** prefix가 있으면 입력 앞에 붙인다. 없으면 감싸는 요소 없이 입력만 그린다. */
function Prefixed({ prefix, children }: { prefix?: string; children: ReactNode }) {
  if (prefix === undefined) return children;
  return (
    <div className="flex items-center gap-1">
      <span aria-hidden="true" className="text-b5 text-muted">
        {prefix}
      </span>
      {children}
    </div>
  );
}

export function FormField({
  id,
  label,
  value,
  onChange,
  type = 'text',
  error,
  help,
  disabled,
  rows,
  hideLabel,
  inputMode,
  prefix,
  describedBy,
  className,
}: FormFieldProps) {
  const helpId = useId();
  const errorId = `${id}-error`;
  const descriptions = joinIds(help ? helpId : undefined, describedBy, error ? errorId : undefined);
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
      <Prefixed prefix={prefix}>
        <Control
          controlProps={controlProps}
          type={type}
          rows={rows}
          inputMode={inputMode}
          onChange={onChange}
        />
      </Prefixed>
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
