import { useId, type ReactNode } from 'react';
import { ADMIN_INPUT_CLASS } from '@/components/admin/ui/input-class';
import { cn } from '@/lib/cn';

// 라벨·입력·오류·도움말을 한 묶음으로 그리고, 도움말과 오류를 입력의 aria-describedby로 잇는다 (지시서 M4-08b 규약 6·9, M4-09 규약 16, M4-U7 규약 12).

const CONTROL_CLASS = `${ADMIN_INPUT_CLASS} disabled:cursor-not-allowed disabled:opacity-50`;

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
  /** 라벨 앞에 스크린리더만 읽는 글자를 붙인다(보이는 라벨은 짧게 두고 이름은 대상까지 밝힐 때). 라벨과의 사이 공백은 이 부품이 넣는다. */
  labelPrefix?: string;
  inputMode?: 'email';
  /** 브라우저 자동완성 힌트. 아이콘 키·주소처럼 기억시킬 값이 아니면 'off'. */
  autoComplete?: 'off';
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

type FieldLabelProps = { id: string; label: string; lead?: string; hidden?: boolean };

function FieldLabel({ id, label, lead, hidden }: FieldLabelProps) {
  return (
    <label htmlFor={id} className={hidden ? 'sr-only' : 'text-b5-medium text-strong'}>
      {lead ? (
        <>
          <span className="sr-only">{lead.trim()}</span> <span>{label}</span>
        </>
      ) : (
        label
      )}
    </label>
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
  labelPrefix,
  inputMode,
  autoComplete,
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
    autoComplete,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': descriptions || undefined,
    className: cn(CONTROL_CLASS, error ? 'border-danger' : 'border-border-strong'),
  } as const;

  return (
    <div className={cn('flex flex-col gap-2', className)}>
      <FieldLabel id={id} label={label} lead={labelPrefix} hidden={hideLabel} />
      <Control
        controlProps={controlProps}
        type={type}
        rows={rows}
        inputMode={inputMode}
        onChange={onChange}
      />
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
