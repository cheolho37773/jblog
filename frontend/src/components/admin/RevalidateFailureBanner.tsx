'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import {
  FAILED_COUNT_QUERY_KEY,
  RevalidateApiError,
  fetchFailedCount,
  listFailedEventIds,
  retryEvent,
} from '@/lib/revalidate/revalidate-api';

const POLL_INTERVAL_MS = 60_000;
const SUCCESS_VISIBLE_MS = 5_000;

const SUMMARY_ID = 'revalidate-failure-summary';
const DESCRIPTION_ID = 'revalidate-failure-description';
const DESCRIPTION = '공개 사이트에 바뀐 내용이 늦게 반영될 수 있습니다.';
const RETRY_LABEL = '재시도';
const RETRYING_LABEL = '재시도 중…';
const SUCCESS_MESSAGE = '재시도를 요청했습니다.';
const FAILURE_MESSAGE = '재시도하지 못한 이벤트가 있습니다. 잠시 후 다시 시도해 주세요.';

type RetryOutcome = 'success' | 'partial-failure';

/**
 * 실패한 이벤트를 하나씩 차례로 되돌린다. 일부가 실패해도 나머지는 끝까지 시도한다.
 * 401이면 adminApi가 로그인으로 보내는 중이라 안내 없이 null을 돌려준다.
 */
async function retryAllFailed(): Promise<RetryOutcome | null> {
  let ids: string[];
  try {
    ids = await listFailedEventIds();
  } catch (error) {
    return isSignedOut(error) ? null : 'partial-failure';
  }

  let hadFailure = false;
  for (const id of ids) {
    try {
      await retryEvent(id);
    } catch (error) {
      if (isSignedOut(error)) return null;
      hadFailure = true;
    }
  }
  return hadFailure ? 'partial-failure' : 'success';
}

function isSignedOut(error: unknown): boolean {
  return error instanceof RevalidateApiError && error.isSignedOut;
}

/**
 * 캐시 갱신 실패(FAILED) 이벤트가 있으면 알리고 [재시도]를 준다 (지시서 M3-12b3).
 * 조회에 실패하거나 0건이면 아무것도 그리지 않는다. 관리자 화면을 막지 않는다.
 */
export function RevalidateFailureBanner() {
  const queryClient = useQueryClient();
  const { data: failedCount = 0 } = useQuery({
    queryKey: FAILED_COUNT_QUERY_KEY,
    queryFn: fetchFailedCount,
    refetchInterval: POLL_INTERVAL_MS,
    refetchOnWindowFocus: false,
  });
  const [retrying, setRetrying] = useState(false);
  const [outcome, setOutcome] = useState<RetryOutcome | null>(null);
  // 같은 틱의 연속 클릭은 state가 갱신되기 전이라 막지 못하므로 ref로 막는다.
  const retryInFlight = useRef(false);

  // 성공 안내는 잠깐만 보인다. 배너가 사라진 뒤에도 스크린리더가 읽도록 그동안 남겨 둔다.
  useEffect(() => {
    if (outcome !== 'success') return;
    const timer = setTimeout(() => setOutcome(null), SUCCESS_VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [outcome]);

  async function handleRetry() {
    if (retryInFlight.current) return;
    retryInFlight.current = true;
    setRetrying(true);
    setOutcome(null);
    try {
      setOutcome(await retryAllFailed());
      await queryClient.invalidateQueries({ queryKey: FAILED_COUNT_QUERY_KEY });
    } finally {
      retryInFlight.current = false;
      setRetrying(false);
    }
  }

  const hasFailures = failedCount > 0;
  if (!hasFailures && outcome === null) return null;

  return (
    <div aria-live="polite" className="mb-6 flex flex-col gap-2">
      {hasFailures && (
        <div
          role="status"
          aria-live="polite"
          className="bg-surface border-border flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-md border px-4 py-3"
        >
          <div className="min-w-0">
            <p id={SUMMARY_ID} className="text-b4-medium text-danger">
              캐시 갱신 실패 {failedCount}건
            </p>
            <p id={DESCRIPTION_ID} className="text-b5 text-body">
              {DESCRIPTION}
            </p>
          </div>
          <Button
            variant="outline"
            className="px-3 py-2"
            onClick={handleRetry}
            disabled={retrying}
            aria-describedby={`${SUMMARY_ID} ${DESCRIPTION_ID}`}
          >
            {retrying ? RETRYING_LABEL : RETRY_LABEL}
          </Button>
        </div>
      )}
      {outcome === 'success' && <p className="text-b5 text-body">{SUCCESS_MESSAGE}</p>}
      {outcome === 'partial-failure' && (
        <p role="alert" className="text-b5 text-danger">
          {FAILURE_MESSAGE}
        </p>
      )}
    </div>
  );
}
