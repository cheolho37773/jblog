import { useId, type ReactNode } from 'react';
import { FormField } from '@/components/admin/FormField';
import type { TechIconOption } from '@/lib/tech-icons/tech-icon';
import type { LogoSearchState } from '../lib/use-tech-icon-search';
import { MESSAGES } from '../lib/tech-stack-messages';
import { TechLogo } from '@/components/admin/TechLogo';

type LogoSearchFieldProps = {
  value: string;
  error?: string;
  search: LogoSearchState;
  /** 사용자가 직접 입력했을 때. 검색도 이 입력으로 시작한다. */
  onType: (value: string) => void;
  /** 결과를 눌렀을 때. 입력값만 바꾸고 다시 검색하지 않는다(결과 목록·포커스를 그대로 둔다). */
  onPick: (key: string) => void;
};

/** 입력한 키와 정확히 맞는 로고 한 개를 보이거나, 검색이 끝났는데 없으면 안내한다. 둘 다 아니면 비운다. */
function statusLine(key: string, { status, icons }: LogoSearchState): ReactNode {
  const exact = icons.find((icon) => icon.key === key);
  if (key !== '' && exact) {
    return (
      <span className="text-b5 text-body flex items-center gap-2">
        <TechLogo path={exact.path} />
        <span>{exact.title}</span>
      </span>
    );
  }
  if (status === 'unauthorized') return MESSAGES.searchUnauthorized;
  if (status === 'failed') return MESSAGES.searchFailed;
  if (status === 'done' && key !== '') return MESSAGES.noMatchingLogo;
  return null;
}

function ResultButton({
  icon,
  selected,
  onPick,
}: {
  icon: TechIconOption;
  selected: boolean;
  onPick: (key: string) => void;
}) {
  return (
    <button
      type="button"
      aria-label={`${icon.title} 로고 선택`}
      aria-pressed={selected}
      onClick={() => onPick(icon.key)}
      className="text-b5 text-body border-border-strong aria-pressed:bg-primary-soft aria-pressed:text-strong flex min-h-11 items-center gap-2 rounded-md border px-3 py-2"
    >
      <TechLogo path={icon.path} />
      <span>{icon.title}</span>
    </button>
  );
}

/**
 * "아이콘 키" 입력과 로고 검색 결과 (지시서 M4-08a 규약 11·12). 입력이 곧 검색어이고,
 * 맞는 로고가 없어도 저장은 막지 않는다(Java처럼 라이브러리에 로고가 없는 기술이 있다).
 */
export function LogoSearchField({ value, error, search, onType, onPick }: LogoSearchFieldProps) {
  const key = value.trim();
  const hintId = useId();
  return (
    <div className="flex flex-col gap-2">
      <FormField
        id={`${hintId}-input`}
        label="아이콘 키"
        value={value}
        error={error}
        autoComplete="off"
        describedBy={hintId}
        onChange={onType}
      />
      {/* 안내 영역은 내용이 생기기 전에도 있어야 보조기기가 변화를 알린다. */}
      <div id={hintId} aria-live="polite" className="text-b5 text-muted empty:hidden">
        {statusLine(key, search)}
      </div>
      {search.icons.length > 0 && (
        <div role="group" aria-label="로고 검색 결과" className="flex flex-wrap gap-2">
          {search.icons.map((icon) => (
            <ResultButton key={icon.key} icon={icon} selected={icon.key === key} onPick={onPick} />
          ))}
        </div>
      )}
    </div>
  );
}
