import { Badge } from '@/components/ui/Badge';

export type FilterChip = {
  key: string;
  label: string;
  href: string;
  isActive: boolean;
};

type FilterChipsProps = {
  /** nav 랜드마크 이름 (예: "카테고리", "기술 스택") */
  label: string;
  chips: FilterChip[];
};

/**
 * 목록 화면의 필터 칩 줄 (UI §7.2). 가로 스크롤, 줄바꿈 없음.
 * 세로 여백(py-2)은 칩의 44px 터치 영역과 포커스 링이 스크롤 영역에 잘리지 않게 하려는 것이다.
 */
export function FilterChips({ label, chips }: FilterChipsProps) {
  return (
    <nav aria-label={label} className="overflow-x-auto py-2">
      <ul className="flex w-max gap-2 px-1">
        {chips.map((chip) => (
          <li key={chip.key}>
            <Badge
              href={chip.href}
              variant={chip.isActive ? 'solid' : 'soft'}
              aria-current={chip.isActive ? 'page' : undefined}
              className="whitespace-nowrap"
            >
              {chip.label}
            </Badge>
          </li>
        ))}
      </ul>
    </nav>
  );
}
