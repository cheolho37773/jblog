'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { AdminButton } from '@/components/admin/ui/AdminButton';
import { isFocusLost } from '@/components/admin/use-refocus-after-pending';
import { cn } from '@/lib/cn';
import {
  FAILED_COUNT_QUERY_KEY,
  REVALIDATE_QUERY_KEY,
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
 * 화면이 사라졌으면(isMounted가 false) 남은 id는 보내지 않고 멈춘다 — 보는 사람이 없는 요청을 줄인다.
 */
async function retryAllFailed(isMounted: () => boolean): Promise<RetryOutcome | null> {
  let ids: string[];
  try {
    ids = await listFailedEventIds();
  } catch (error) {
    return isSignedOut(error) ? null : 'partial-failure';
  }

  let hadFailure = false;
  for (const id of ids) {
    if (!isMounted()) return null;
    try {
      await retryEvent(id);
    } catch (error) {
      if (isSignedOut(error)) return null;
      hadFailure = true;
    }
  }
  return hadFailure ? 'partial-failure' : 'success';
}

function shouldShowFailures(state: {
  failedCount: number;
  isError: boolean;
  retrying: boolean;
}): boolean {
  return state.failedCount > 0 && (!state.isError || state.retrying);
}

function isSignedOut(error: unknown): boolean {
  return error instanceof RevalidateApiError && error.isSignedOut;
}

/**
 * 재시도가 모두 성공해 [재시도]가 사라지면 포커스가 갈 곳이 없어진다. 본문 영역(main)으로 옮겨
 * 키보드 사용자가 화면 위치를 잃지 않게 한다. 재시도를 누른 때 버튼에 포커스가 있었고, 끝난 뒤 포커스가 없을 때만 옮긴다.
 * 배너가 남으면(일부 실패) [재시도] 버튼이 AdminButton의 복귀로 포커스를 되찾으므로 여기서는 하지 않는다.
 */
function useFocusMainWhenBannerGone(retrying: boolean, bannerVisible: boolean) {
  const retryHadFocus = useRef(false);

  useEffect(() => {
    if (retrying || bannerVisible || !retryHadFocus.current) return;
    retryHadFocus.current = false;
    const main = document.querySelector<HTMLElement>('main');
    if (!main || !isFocusLost()) return;
    // 스크립트로만 포커스를 받는 영역이다. 화면이 움직이지 않게 스크롤은 막는다.
    main.tabIndex = -1;
    main.focus({ preventScroll: true });
  }, [retrying, bannerVisible]);

  return (event: MouseEvent<HTMLElement>) => {
    retryHadFocus.current = document.activeElement === event.currentTarget;
  };
}

/**
 * 캐시 갱신 실패(FAILED) 이벤트가 있으면 알리고 [재시도]를 준다 (지시서 M3-12b3).
 * 조회에 실패하거나 0건이면 아무것도 그리지 않는다. 관리자 화면을 막지 않는다.
 */
export function RevalidateFailureBanner() {
  const queryClient = useQueryClient();
  const { data: failedCount = 0, isError } = useQuery({
    queryKey: FAILED_COUNT_QUERY_KEY,
    queryFn: fetchFailedCount,
    refetchInterval: POLL_INTERVAL_MS,
    refetchOnWindowFocus: false,
  });
  const [retrying, setRetrying] = useState(false);
  const [outcome, setOutcome] = useState<RetryOutcome | null>(null);
  // 같은 틱의 연속 클릭은 state가 갱신되기 전이라 막지 못하므로 ref로 막는다.
  const retryInFlight = useRef(false);
  // 재시도 루프는 컴포넌트보다 오래 살 수 있어, 언마운트를 알려 주는 표시를 따로 둔다.
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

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
      setOutcome(await retryAllFailed(() => mounted.current));
      await queryClient.invalidateQueries({ queryKey: REVALIDATE_QUERY_KEY });
    } finally {
      retryInFlight.current = false;
      setRetrying(false);
    }
  }

  // 마지막 조회가 실패했다면 남아 있는 이전 건수는 믿을 수 없어(이미 처리됐을 수 있다) 문구·[재시도]를 숨기고,
  // 다음 조회가 성공하면 그 결과로 다시 그린다. 재시도 진행 중에는 사라지지 않게 진행 표시를 유지한다.
  const hasFailures = shouldShowFailures({ failedCount, isError, retrying });
  const rememberRetryFocus = useFocusMainWhenBannerGone(retrying, hasFailures);
  const failureMessage = outcome === 'partial-failure' ? FAILURE_MESSAGE : '';
  const hasVisibleContent = hasFailures || outcome !== null;

  // status·alert 영역은 배너가 없을 때도 비운 채 항상 둔다. 처음부터 DOM에 있던 라이브 영역에
  // 글자가 들어와야 스크린리더가 읽는다(영역째 새로 삽입하면 읽히지 않을 수 있다).
  // 라이브 영역끼리는 중첩하지 않는다. 비어 있을 땐 높이·여백이 없도록 간격은 내용이 있을 때만 준다.
  return (
    <div className={cn(hasVisibleContent && 'mb-6')}>
      <div role="status" aria-live="polite" className="flex flex-col gap-2">
        {hasFailures && (
          <div className="bg-surface border-border flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-md border px-4 py-3">
            <div className="min-w-0">
              <p id={SUMMARY_ID} className="text-b4-medium text-danger">
                캐시 갱신 실패 {failedCount}건
              </p>
              <p id={DESCRIPTION_ID} className="text-b5 text-body">
                {DESCRIPTION}
              </p>
            </div>
            <AdminButton
              variant="secondary"
              onClick={(event) => {
                rememberRetryFocus(event);
                void handleRetry();
              }}
              disabled={retrying}
              aria-describedby={`${SUMMARY_ID} ${DESCRIPTION_ID}`}
            >
              {retrying ? RETRYING_LABEL : RETRY_LABEL}
            </AdminButton>
          </div>
        )}
        {outcome === 'success' && <p className="text-b5 text-body">{SUCCESS_MESSAGE}</p>}
      </div>
      <p role="alert" className={cn('text-b5 text-danger', failureMessage && 'mt-2')}>
        {failureMessage}
      </p>
    </div>
  );
}
