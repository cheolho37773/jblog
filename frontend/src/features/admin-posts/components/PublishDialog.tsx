'use client';

import { useId, useState } from 'react';
import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { ADMIN_INPUT_CLASS } from '@/components/admin/ui/input-class';
import { futureIsoOf, toLocalInputValue } from '../lib/local-date-time';

// 초안 발행 확인창 (지시서 M3-11 규약 9): 즉시(기본) 또는 예약. 예약은 지금보다 미래 시각만 받는다.

const PAST_TIME_MESSAGE = '예약 시각은 지금보다 뒤여야 합니다.';

export function PublishDialog({
  onPublish,
  onCancel,
}: {
  /** publishedAt이 있으면 예약 발행이다. */
  onPublish: (publishedAt?: string) => void;
  onCancel: () => void;
}) {
  const name = useId();
  const timeId = useId();
  const [scheduled, setScheduled] = useState(false);
  const [localTime, setLocalTime] = useState('');
  const [error, setError] = useState<string | null>(null);
  // 고를 수 있는 가장 이른 시각(확인창을 연 때). 최종 판단은 확인을 누를 때 다시 한다.
  const [earliest] = useState(() => toLocalInputValue(new Date()));

  function confirm() {
    if (!scheduled) {
      onPublish();
      return;
    }
    const publishedAt = futureIsoOf(localTime);
    if (!publishedAt) {
      setError(PAST_TIME_MESSAGE);
      return;
    }
    onPublish(publishedAt);
  }

  return (
    <ConfirmDialog
      title="글을 발행할까요?"
      description="즉시 공개하거나 시각을 정해 예약할 수 있습니다."
      onConfirm={confirm}
      onCancel={onCancel}
    >
      <fieldset className="mt-4 flex flex-col gap-2">
        <legend className="sr-only">발행 시점</legend>
        <label className="text-b5 text-body flex items-center gap-2">
          <input
            type="radio"
            name={name}
            checked={!scheduled}
            onChange={() => setScheduled(false)}
          />
          즉시
        </label>
        <label className="text-b5 text-body flex items-center gap-2">
          <input type="radio" name={name} checked={scheduled} onChange={() => setScheduled(true)} />
          예약
        </label>
        {scheduled && (
          <div className="flex flex-col gap-1 pl-6">
            <label htmlFor={timeId} className="text-b5-medium text-strong">
              예약 시각
            </label>
            <input
              id={timeId}
              type="datetime-local"
              value={localTime}
              min={earliest}
              onChange={(event) => {
                setLocalTime(event.target.value);
                setError(null);
              }}
              className={ADMIN_INPUT_CLASS}
            />
          </div>
        )}
        {error && (
          <p role="alert" className="text-b5 text-danger">
            {error}
          </p>
        )}
      </fieldset>
    </ConfirmDialog>
  );
}
