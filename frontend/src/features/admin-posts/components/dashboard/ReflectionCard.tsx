import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CircleCheck, Clock, TriangleAlert, type LucideIcon } from 'lucide-react';
import { useEffect } from 'react';
import { PanelCard } from '@/components/admin/ui/PanelCard';
import { cn } from '@/lib/cn';
import { formatDateTime } from '@/lib/format-date-time';
import {
  FAILED_COUNT_QUERY_KEY,
  REFLECTION_QUERY_KEY,
  RevalidateApiError,
  fetchFailedCount,
  fetchReflectionState,
  type ReflectionState,
} from '@/lib/revalidate/revalidate-api';
import { CardFailure, CardLoading } from './CardMessage';

const ICON_SIZE = 22;
const PENDING_POLL_MS = 10_000;

type ReflectionView = { icon: LucideIcon; tone: string; title: string; description: string };

function viewOf({ pendingCount, failedCount, lastDoneAt }: ReflectionState): ReflectionView {
  if (failedCount > 0) {
    return {
      icon: TriangleAlert,
      tone: 'text-status-danger-text',
      title: `${failedCount}건 반영 실패`,
      description: '위의 재시도를 누르면 다시 보냅니다.',
    };
  }
  if (pendingCount > 0) {
    return {
      icon: Clock,
      tone: 'text-status-warning-text',
      title: `${pendingCount}건 반영 중`,
      description: '잠시 뒤 자동으로 끝납니다.',
    };
  }
  return {
    icon: CircleCheck,
    tone: 'text-status-success-text',
    title: '모두 반영됨',
    description: lastDoneAt
      ? `마지막 반영 ${formatDateTime(lastDoneAt)}`
      : '최근 7일 동안 반영한 내용이 없습니다.',
  };
}

/**
 * 재시도는 모든 화면에 있는 배너(RevalidateFailureBanner)가 한다. 실패 건수는 배너와 같은 조회값을 함께 쓴다.
 * 카드가 먼저 알게 되면 그 값에 넣고, 배너의 주기 조회로 값이 바뀌면 카드도 나머지 상태까지 다시 조회한다.
 */
function useReflectionState() {
  const queryClient = useQueryClient();
  // 조회는 배너가 하고 여기서는 값만 지켜본다.
  const { data: sharedFailedCount } = useQuery({
    queryKey: FAILED_COUNT_QUERY_KEY,
    queryFn: fetchFailedCount,
    enabled: false,
  });
  const reflectionQuery = useQuery({
    queryKey: REFLECTION_QUERY_KEY,
    queryFn: async () => {
      const state = await fetchReflectionState();
      queryClient.setQueryData(FAILED_COUNT_QUERY_KEY, state.failedCount);
      return state;
    },
    refetchInterval: (query) => (query.state.data?.pendingCount ? PENDING_POLL_MS : false),
  });
  const { data: reflection, error, isError, refetch } = reflectionQuery;
  const isOutdated =
    reflection !== undefined &&
    sharedFailedCount !== undefined &&
    sharedFailedCount !== reflection.failedCount;
  useEffect(() => {
    // 이미 조회 중이면 그 결과가 공유 값까지 맞추므로 새로 시작하지 않는다.
    if (isOutdated) void refetch({ cancelRefetch: false });
  }, [isOutdated, refetch]);
  return { reflection: isOutdated ? undefined : reflection, error, isError };
}

function ReflectionStatus() {
  const { reflection, error, isError } = useReflectionState();
  // 마지막 조회가 실패했으면 이전 상태는 지금과 다를 수 있어 보이지 않는다.
  if (isError) {
    return <CardFailure signedOut={error instanceof RevalidateApiError && error.isSignedOut} />;
  }
  if (!reflection) return <CardLoading />;
  const { icon: Icon, tone, title, description } = viewOf(reflection);
  return (
    <div className="flex items-center gap-3">
      <Icon size={ICON_SIZE} aria-hidden="true" className={cn('shrink-0', tone)} />
      <div className="flex min-w-0 flex-col gap-0.5">
        <p className="text-b5-medium text-strong">{title}</p>
        <p className="text-admin-group text-muted">{description}</p>
      </div>
    </div>
  );
}

/** 바꾼 내용이 공개 사이트에 반영됐는지 보인다 (규약 7). */
export function ReflectionCard() {
  return (
    <PanelCard title="공개 사이트 반영">
      <ReflectionStatus />
    </PanelCard>
  );
}
