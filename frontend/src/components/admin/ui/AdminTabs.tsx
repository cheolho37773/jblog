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
    // 폭이 모자라면(320) 이 줄 안에서만 가로로 스크롤한다. 아래 1px 선은 줄 전체에 이어지도록 이 요소의 border로 둔다.
    // 스크롤 상자는 안쪽 넘침을 잘라 세로 스크롤을 만들므로, 탭의 2px 선은 -mb-px로 내리지 않고 상자 안에 둔다.
    <div
      role="tablist"
      aria-label={label}
      className="border-admin-line flex gap-1 overflow-x-auto border-b"
    >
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
              // 포커스 선은 스크롤 상자에 잘리지 않도록 안쪽으로 그린다. 글자는 줄바꿈·축소하지 않는다.
              'text-b5-medium min-h-11 shrink-0 border-b-2 px-4 whitespace-nowrap focus-visible:-outline-offset-2!',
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
