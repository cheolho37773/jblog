import { useId } from 'react';

type CheckboxFieldProps = {
  label: string;
  checked: boolean;
  help?: string;
  onChange: (checked: boolean) => void;
};

/** 라벨이 붙은 체크박스 하나. 도움말은 aria-describedby로 잇는다. */
export function CheckboxField({ label, checked, help, onChange }: CheckboxFieldProps) {
  const helpId = useId();
  return (
    <div>
      <label className="text-b5-medium text-strong flex min-h-11 items-center gap-2">
        <input
          type="checkbox"
          checked={checked}
          aria-describedby={help ? helpId : undefined}
          onChange={(event) => onChange(event.target.checked)}
          className="accent-primary-strong size-4"
        />
        {label}
      </label>
      {help && (
        <p id={helpId} className="text-b5 text-muted">
          {help}
        </p>
      )}
    </div>
  );
}
