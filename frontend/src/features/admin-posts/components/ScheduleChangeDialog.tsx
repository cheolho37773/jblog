'use client';

import { useId, useState } from 'react';
import { futureIsoOf, toLocalInputValue } from '../lib/local-date-time';
import { DIALOG_INPUT_CLASS, FormDialog } from './FormDialog';

// 예약 글의 예약 시각 변경 확인창 (지시서 M3-12b2 규약 6·10, 프론트 §7.3 PublishPanel 예약 시각).
// 지금 예약 시각을 브라우저 지역 시각으로 채워 연다. 미래 시각이 아니면 [변경]을 막고 이유를 보인다.
// 서버가 미래가 아니라고 거부하면(400, 그사이 시각이 지난 경우) 같은 안내를 role="alert"로 알린다.

const TITLE = '예약 시각 변경';
const DESCRIPTION = '글이 공개될 시각을 바꿉니다. 브라우저의 지역 시각 기준입니다.';
const FUTURE_HINT = '지금보다 뒤의 시각을 고르세요.';

type ScheduleChangeDialogProps = {
  /** 지금 예약 시각(ISO). */
  currentPublishedAt: string;
  /** 요청 중이면 true. [변경]을 막는다. */
  pending: boolean;
  /** 서버가 미래가 아니라고 거부했으면 true. */
  invalid: boolean;
  /** 고른 시각(ISO). */
  onSubmit(publishedAt: string): void;
  onCancel(): void;
};

export function ScheduleChangeDialog({
  currentPublishedAt,
  pending,
  invalid,
  onSubmit,
  onCancel,
}: ScheduleChangeDialogProps) {
  const inputId = useId();
  const hintId = useId();
  const [localTime, setLocalTime] = useState(() => toLocalInputValue(new Date(currentPublishedAt)));
  // 고를 수 있는 가장 이른 시각(확인창을 연 때). 최종 판단은 [변경]을 누를 때의 값으로 다시 한다.
  const [earliest] = useState(() => toLocalInputValue(new Date()));
  const publishedAt = futureIsoOf(localTime);

  function submit() {
    if (publishedAt) onSubmit(publishedAt);
  }

  return (
    <FormDialog
      title={TITLE}
      description={DESCRIPTION}
      submitLabel="변경"
      submitDisabled={pending || !publishedAt}
      onSubmit={submit}
      onCancel={onCancel}
    >
      <div className="mt-4 flex flex-col gap-2">
        <label htmlFor={inputId} className="text-b5-medium text-strong">
          예약 시각
        </label>
        <input
          id={inputId}
          type="datetime-local"
          value={localTime}
          min={earliest}
          aria-invalid={invalid || !publishedAt}
          aria-describedby={hintId}
          onChange={(event) => setLocalTime(event.target.value)}
          className={DIALOG_INPUT_CLASS}
        />
        {invalid ? (
          <p id={hintId} role="alert" className="text-b5 text-danger">
            {FUTURE_HINT}
          </p>
        ) : (
          <p id={hintId} aria-live="polite" className="text-b5 text-danger">
            {publishedAt ? '' : FUTURE_HINT}
          </p>
        )}
      </div>
    </FormDialog>
  );
}
