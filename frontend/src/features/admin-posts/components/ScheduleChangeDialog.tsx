'use client';

import { useEffect, useId, useState } from 'react';
import { ADMIN_INPUT_CLASS } from '@/components/admin/ui/input-class';
import { futureIsoOf, toLocalInputValue } from '../lib/local-date-time';
import { FormDialog } from './FormDialog';

// 예약 글의 예약 시각 변경 확인창 (지시서 M3-12b2 규약 6·10, 프론트 §7.3 PublishPanel 예약 시각).
// 지금 예약 시각을 브라우저 지역 시각으로 채워 연다. 미래 시각이 아니면 [변경]을 막고 이유를 보인다.
// 서버가 미래가 아니라고 거부하면(400, 그사이 시각이 지난 경우) 같은 안내를 role="alert"로 알린다.

const TITLE = '예약 시각 변경';
const DESCRIPTION = '글이 공개될 시각을 바꿉니다. 브라우저의 지역 시각 기준입니다.';
const FUTURE_HINT = '지금보다 뒤의 시각을 고르세요.';
// 확인창을 열어 둔 채 시간이 흘러도 버튼·안내가 현재 시각을 따르도록 다시 평가하는 주기.
const REEVALUATE_INTERVAL_MS = 5_000;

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
  // 입력이 그대로여도 시각이 지나면 미래 여부가 바뀐다. 값은 렌더마다 지금 시각으로 계산하고,
  // 주기적으로 다시 그려 입력 변경 없이도 버튼·안내가 갱신되게 한다. 확인창이 닫히면 정리한다.
  const [, setTick] = useState(0);
  const [stale, setStale] = useState(false);
  useEffect(() => {
    const timer = setInterval(() => setTick((tick) => tick + 1), REEVALUATE_INTERVAL_MS);
    return () => clearInterval(timer);
  }, []);
  const publishedAt = futureIsoOf(localTime);

  function submit() {
    // 화면 값이 오래됐을 수 있어(재평가 전) 누르는 순간 다시 계산한다. 미래가 아니면 요청하지 않는다.
    const latest = futureIsoOf(localTime);
    setStale(!latest);
    if (latest) onSubmit(latest);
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
          aria-invalid={invalid || stale || !publishedAt}
          aria-describedby={hintId}
          onChange={(event) => {
            setStale(false);
            setLocalTime(event.target.value);
          }}
          className={ADMIN_INPUT_CLASS}
        />
        {invalid ? (
          <p id={hintId} role="alert" className="text-b5 text-danger">
            {FUTURE_HINT}
          </p>
        ) : (
          <p id={hintId} aria-live="polite" className="text-b5 text-danger">
            {publishedAt && !stale ? '' : FUTURE_HINT}
          </p>
        )}
      </div>
    </FormDialog>
  );
}
