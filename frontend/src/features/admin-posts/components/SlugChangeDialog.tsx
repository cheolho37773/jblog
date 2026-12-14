'use client';

import { useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { cn } from '@/lib/cn';
import { isValidSlug } from '../lib/slug-rules';
import { DIALOG_INPUT_CLASS, FormDialog } from './FormDialog';

// 발행 글의 주소 변경 확인창 (지시서 M3-12b2 규약 5·10, 프론트 §7.3 PublishPanel slug).
// 형식(영문 소문자·숫자·-)이 아니거나 지금 주소와 같으면 [변경]을 막고 이유를 보인다. 서버가 쓰였거나 예약된 주소라고 거부하면
// 대안 주소를 버튼으로 보이고, 누르면 입력에 채우기만 한다(자동으로 보내지 않는다).

const TITLE = '주소 변경';
const DESCRIPTION = '이전 주소는 새 주소로 이동합니다. 사용한 주소는 다시 쓸 수 없습니다.';
const FORMAT_HINT = '영문 소문자, 숫자, -만 쓸 수 있습니다.';
const SAME_HINT = '지금 주소와 같습니다.';
const RESERVED_ALERT = '이미 쓰였거나 예약된 주소입니다.';
const SUGGESTIONS_LABEL = '쓸 수 있는 주소';

/** 서버가 거부한 이유: 쓰였거나 예약된 주소(대안 포함) / 형식. */
export type SlugChangeError =
  { kind: 'reserved'; suggestions: string[] } | { kind: 'invalid' } | null;

type SlugChangeDialogProps = {
  currentSlug: string;
  /** 요청 중이면 true. [변경]을 막아 같은 요청이 두 번 나가지 않게 한다. */
  pending: boolean;
  error: SlugChangeError;
  onSubmit(slug: string): void;
  onCancel(): void;
};

/** [변경]을 막는 입력 쪽 이유. 없으면 null. */
function blockReasonOf(slug: string, currentSlug: string): string | null {
  if (!isValidSlug(slug)) return FORMAT_HINT;
  if (slug === currentSlug) return SAME_HINT;
  return null;
}

function ServerError({
  error,
  onPick,
}: {
  error: SlugChangeError;
  onPick: (suggestion: string) => void;
}) {
  if (!error) return null;
  if (error.kind === 'invalid') {
    return (
      <p role="alert" className="text-b5 text-danger">
        {FORMAT_HINT}
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <p role="alert" className="text-b5 text-danger">
        {RESERVED_ALERT}
      </p>
      {error.suggestions.length > 0 && (
        <ul aria-label={SUGGESTIONS_LABEL} className="flex flex-wrap gap-2">
          {error.suggestions.map((suggestion) => (
            <li key={suggestion}>
              <Button
                variant="outline"
                className="text-b5-medium px-3 py-1.5"
                onClick={() => onPick(suggestion)}
              >
                {suggestion}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function SlugChangeDialog({
  currentSlug,
  pending,
  error,
  onSubmit,
  onCancel,
}: SlugChangeDialogProps) {
  const inputId = useId();
  const hintId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [slug, setSlug] = useState(currentSlug);
  const reason = blockReasonOf(slug, currentSlug);
  // 서버의 형식 거부 안내와 같은 문구는 한 번만 보인다.
  const shownReason = error?.kind === 'invalid' && reason === FORMAT_HINT ? null : reason;

  /** 제안을 입력에 채운다. 보내지는 않고, Enter로 바로 [변경]할 수 있게 입력에 포커스를 둔다. */
  function pick(suggestion: string) {
    setSlug(suggestion);
    inputRef.current?.focus();
  }

  return (
    <FormDialog
      title={TITLE}
      description={DESCRIPTION}
      submitLabel="변경"
      submitDisabled={pending || reason !== null}
      onSubmit={() => onSubmit(slug)}
      onCancel={onCancel}
    >
      <div className="mt-4 flex flex-col gap-2">
        <label htmlFor={inputId} className="text-b5-medium text-strong">
          새 주소
        </label>
        <div className="flex items-center gap-1">
          <span aria-hidden="true" className="text-b5 text-muted">
            /blog/
          </span>
          <input
            ref={inputRef}
            id={inputId}
            type="text"
            value={slug}
            autoComplete="off"
            spellCheck={false}
            aria-invalid={reason === FORMAT_HINT}
            aria-describedby={hintId}
            onChange={(event) => setSlug(event.target.value)}
            className={DIALOG_INPUT_CLASS}
          />
        </div>
        <p
          id={hintId}
          aria-live="polite"
          className={cn('text-b5', reason === FORMAT_HINT ? 'text-danger' : 'text-muted')}
        >
          {shownReason ?? ''}
        </p>
        <ServerError error={error} onPick={pick} />
      </div>
    </FormDialog>
  );
}
