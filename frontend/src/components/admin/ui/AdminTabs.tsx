import { cn } from '@/lib/cn';

type AdminTabsProps<T extends string> = {
  /** tablist의 aria-label */
  label: string;
  tabs: ReadonlyArray<{ value: T; label: string }>;
  value: T;
  onChange: (value: T) => void;
};

export function AdminTabs<T extends string>({ label, tabs, value, onChange }: AdminTabsProps<T>) {
  return (
    <div role="tablist" aria-label={label} className="border-admin-line flex gap-1 border-b">
      {tabs.map((tab) => {
        const selected = tab.value === value;
        return (
          <button
            key={tab.value}
            type="button"
            role="tab"
            aria-selected={selected}
            onClick={() => onChange(tab.value)}
            className={cn(
              'text-b5-medium -mb-px min-h-11 border-b-2 px-4',
              selected ? 'text-primary-text border-primary-text' : 'text-muted border-transparent',
            )}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
