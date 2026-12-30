'use client';

import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import { AdminButton } from '@/components/admin/ui/AdminButton';
import { StatusTag } from '@/components/admin/ui/StatusTag';
import {
  fetchMediaUsages,
  MEDIA_QUERY_KEY,
  MediaApiError,
  type MediaUsageItem,
} from '@/lib/media/media-api';
import { usageTargetOf } from '../lib/usage-target';

const HTTP_NOT_FOUND = 404;

const MESSAGES = {
  loading: '사용처를 불러오고 있습니다…',
  empty: '사용하는 곳이 없습니다.',
  failed: '사용처를 불러오지 못했습니다.',
  notFound: '이미 삭제된 파일입니다.',
  retry: '다시 시도',
  listLabel: '사용처',
} as const;

function UsageRow({ usage }: { usage: MediaUsageItem }) {
  const { kind, name, href } = usageTargetOf(usage);
  return (
    // 이름이 길면 종류 표시 아래 줄로 내려가므로, 어느 항목의 것인지 보이게 항목 사이에 선을 긋는다.
    <li className="border-admin-line flex flex-wrap items-center gap-x-2 gap-y-1 py-2 not-last:border-b">
      {kind && (
        <StatusTag tone="neutral" dot={false}>
          {kind}
        </StatusTag>
      )}
      {href ? (
        // 터치 영역 44: 이름이 한 줄이어도 링크 높이가 44다.
        <Link
          href={href}
          className="text-b4 text-primary-text inline-flex min-h-11 min-w-0 items-center underline wrap-anywhere"
        >
          {name}
        </Link>
      ) : (
        <span className="text-b4 text-muted min-w-0 wrap-anywhere">{name}</span>
      )}
    </li>
  );
}

/**
 * 파일 하나의 사용처 목록 (지시서 M4-U8f 규약 1~6). 제목 없이 상태와 목록만 그린다.
 * 열 때마다·다른 파일로 옮길 때마다 새로 조회한다: 파일 id가 쿼리 키에 있고, 쓰이지 않는 동안은 캐시에 두지 않는다(gcTime 0).
 * 그래서 다른 화면에서 고치고 돌아와도 옛 목록이 남지 않고, 앞 파일의 응답은 앞 파일의 키에만 들어간다.
 */
export function MediaUsageList({ mediaId }: { mediaId: string }) {
  // 파일이 바뀌면 "다시 시도" 중이던 상태도 버린다(앞 파일의 실패가 새 파일 이름 옆에 남지 않게).
  return <UsagesOfMedia key={mediaId} mediaId={mediaId} />;
}

function UsagesOfMedia({ mediaId }: { mediaId: string }) {
  // 삭제 안내와 상세 창이 같은 파일을 함께 보일 수 있다. 캐시를 나눠 쓰면 새로 연 쪽에 옛 목록이 먼저 보이므로 영역마다 따로 조회한다.
  const areaId = useId();
  const usages = useQuery({
    queryKey: [...MEDIA_QUERY_KEY, 'usages', mediaId, areaId],
    queryFn: () => fetchMediaUsages(mediaId),
    staleTime: 0,
    gcTime: 0,
  });
  const [retrying, setRetrying] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const canRetry = (usages.isError && !isNotFound(usages.error)) || retrying;
  // "다시 시도" 버튼에 포커스가 있었다면, 버튼이 사라질 때(성공·404) 포커스를 잃지 않도록 영역으로 옮긴다.
  const restoreFocus = useRef(false);

  useEffect(() => {
    if (canRetry || !restoreFocus.current) return;
    restoreFocus.current = false;
    // 그사이 다른 곳으로 옮긴 포커스는 빼앗지 않는다. 버튼과 함께 사라진 포커스는 body에 있다.
    if (document.activeElement === document.body) rootRef.current?.focus();
  }, [canRetry]);

  function retry(button: HTMLButtonElement) {
    if (retrying) return;
    restoreFocus.current = document.activeElement === button;
    setRetrying(true);
    // 다시 조회하는 동안 상태가 '불러오는 중'으로 바뀌어도 버튼이 사라지지 않게 retrying으로 붙잡는다.
    void usages.refetch().finally(() => setRetrying(false));
  }

  const error = usages.error;
  if (error instanceof MediaApiError && error.isSignedOut) return null;

  return (
    <div ref={rootRef} tabIndex={-1} className="flex flex-col gap-2 outline-none">
      <UsageBody usages={usages} canRetry={canRetry} retrying={retrying} onRetry={retry} />
    </div>
  );
}

function isNotFound(error: unknown): boolean {
  return error instanceof MediaApiError && error.status === HTTP_NOT_FOUND;
}

type UsageBodyProps = {
  usages: UseQueryResult<MediaUsageItem[]>;
  /** 실패했거나 다시 조회하는 중이라 "다시 시도"를 보인다. */
  canRetry: boolean;
  retrying: boolean;
  onRetry: (button: HTMLButtonElement) => void;
};

function UsageBody({ usages, canRetry, retrying, onRetry }: UsageBodyProps) {
  if (canRetry) {
    return (
      <>
        <p role="alert" className="text-b5 text-danger">
          {MESSAGES.failed}
        </p>
        <div>
          <AdminButton
            variant="secondary"
            aria-disabled={retrying}
            className="aria-disabled:opacity-50"
            onClick={(event) => onRetry(event.currentTarget)}
          >
            {MESSAGES.retry}
          </AdminButton>
        </div>
      </>
    );
  }
  if (isNotFound(usages.error)) return <p className="text-b4 text-muted">{MESSAGES.notFound}</p>;
  if (usages.isPending) {
    return (
      <p role="status" aria-live="polite" className="text-b4 text-muted">
        {MESSAGES.loading}
      </p>
    );
  }
  if (!usages.data || usages.data.length === 0) {
    return <p className="text-b4 text-muted">{MESSAGES.empty}</p>;
  }
  return (
    <ul aria-label={MESSAGES.listLabel} className="flex flex-col">
      {usages.data.map((usage) => (
        <UsageRow key={`${usage.ownerType}-${usage.ownerId}`} usage={usage} />
      ))}
    </ul>
  );
}
