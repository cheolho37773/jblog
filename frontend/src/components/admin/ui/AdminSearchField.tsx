'use client';

import { Search } from 'lucide-react';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { cn } from '@/lib/cn';

// 입력이 멈춘 뒤 이 시간에 검색한다. Enter(제출)는 바로 검색한다.
const SEARCH_DEBOUNCE_MS = 300;

// 검색칸 안쪽 왼쪽 장식 아이콘 크기(글자는 pl-11로 아이콘 오른쪽에서 시작한다)
const SEARCH_ICON_SIZE = 18;

type AdminSearchFieldProps = {
  /** 접근 가능한 이름이자 placeholder */
  label: string;
  /** 주소에 있는 검색어. 뒤로 가기처럼 바깥에서 바뀌면 글자를 맞춘다. */
  value: string;
  /** 앞뒤 공백을 뺀 검색어로 부른다. */
  onSearch: (q: string) => void;
  className?: string;
};

/** 관리자 목록의 검색 상자. 입력은 300ms 뒤, 제출은 바로 onSearch를 부른다. */
export function AdminSearchField({ label, value, onSearch, className }: AdminSearchFieldProps) {
  const inputId = useId();
  const [text, setText] = useState(value);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // 보냈지만 아직 주소에 반영되지 않은 검색어(보낸 순서). 주소가 이 값으로 바뀐 것은 입력 중인 글자를 덮지 않는다.
  const sent = useRef<string[]>([]);
  const appliedValue = useRef(value);
  // 예약된 타이머는 예전 렌더의 콜백을 쥐므로, 나갈 때는 항상 최신 콜백을 부른다(바꾼 탭을 되돌리지 않게).
  const onSearchRef = useRef(onSearch);
  useEffect(() => {
    onSearchRef.current = onSearch;
  });

  useEffect(() => {
    if (value === appliedValue.current) return;
    appliedValue.current = value;
    const sentIndex = sent.current.indexOf(value);
    if (sentIndex >= 0) {
      sent.current = sent.current.slice(sentIndex + 1);
      return;
    }
    // 뒤로 가기처럼 바깥에서 바뀌었다. 예약된 검색이 나가면 그 이동을 되돌리므로 함께 취소한다.
    clearTimeout(timer.current);
    sent.current = [];
    setText(value);
  }, [value]);

  useEffect(() => () => clearTimeout(timer.current), []);

  function search(raw: string) {
    clearTimeout(timer.current);
    const trimmed = raw.trim();
    sent.current.push(trimmed);
    onSearchRef.current(trimmed);
  }

  function handleChange(raw: string) {
    setText(raw);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => search(raw), SEARCH_DEBOUNCE_MS);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    search(text);
  }

  return (
    <form role="search" onSubmit={handleSubmit} className={cn('relative', className)}>
      <label htmlFor={inputId} className="sr-only">
        {label}
      </label>
      <Search
        size={SEARCH_ICON_SIZE}
        aria-hidden="true"
        className="text-muted pointer-events-none absolute top-1/2 left-4 -translate-y-1/2"
      />
      <input
        id={inputId}
        type="search"
        value={text}
        placeholder={label}
        onChange={(event) => handleChange(event.target.value)}
        className="text-b4 bg-surface text-body placeholder:text-input-placeholder border-border-strong rounded-admin-control h-[46px] w-full border pr-4 pl-11"
      />
    </form>
  );
}
