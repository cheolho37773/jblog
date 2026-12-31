'use client';

import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  type UseQueryResult,
} from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import {
  startTransition,
  useCallback,
  useEffect,
  useOptimistic,
  useState,
  useTransition,
} from 'react';
import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { Pager } from '@/components/admin/Pager';
import { useRowRemovedFocus } from '@/components/admin/use-row-removed-focus';
import { AdminSearchField } from '@/components/admin/ui/AdminSearchField';
import { AdminTabs } from '@/components/admin/ui/AdminTabs';
import { useCopyFeedback, type CopyStatus } from '@/components/protection/copy-to-clipboard';
import { cn } from '@/lib/cn';
import {
  deleteMedia,
  listMedia,
  MEDIA_QUERY_KEY,
  MediaApiError,
  type MediaKind,
  type MediaListItem,
  type MediaListResponse,
} from '@/lib/media/media-api';
import { mediaHref, MEDIA_PAGE_SIZE, readMediaQuery, type MediaQuery } from '../lib/media-query';
import { useMediaNavigation } from '../lib/use-media-navigation';
import { useMediaUploadFlow } from '../lib/use-media-upload-flow';
import { MediaCardList } from './MediaCardList';
import { MediaPreviewDialog } from './MediaPreviewDialog';
import { MediaUsageList } from './MediaUsageList';
import { MediaUploadButton } from './MediaUploadButton';
import { UploadFailures, UploadStatus } from './MediaUploadNotices';

const HTTP_NOT_FOUND = 404;

const MESSAGES = {
  loading: '미디어 목록을 불러오고 있습니다…',
  loadFailed: '미디어 목록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
  empty: '업로드한 파일이 없습니다.',
  emptySearch: '검색 결과가 없습니다.',
  emptyUnused: '사용하지 않는 파일이 없습니다.',
  copied: '주소를 복사했습니다.',
  copyFailed: '주소를 복사하지 못했습니다.',
  deleted: '파일을 삭제했습니다.',
  inUse: '사용 중인 파일이라 삭제할 수 없습니다. 아래 사용처에서 먼저 빼 주세요.',
  alreadyDeleted: '이미 삭제된 파일입니다.',
  deleteFailed: '파일을 삭제하지 못했습니다. 잠시 후 다시 시도해 주세요.',
} as const;

const KIND_TABS: ReadonlyArray<{ value: MediaKind; label: string }> = [
  { value: 'image', label: '이미지' },
  { value: 'document', label: '문서' },
];

/** 상세 창을 연 때의 같은 종류 목록과 처음 보일 파일. */
type PreviewTarget = { items: MediaListItem[]; initialId: string };

/** 삭제가 실패했을 때 화면에 보일 안내. 사용처는 409(사용 중)일 때만, 그 파일 id로 조회해 보인다. */
type DeleteFailure = { text: string; inUseMediaId?: string };

/** 401이면 로그인으로 보내는 중이라 안내하지 않는다(undefined). */
function deleteFailureOf(error: unknown, mediaId: string): DeleteFailure | undefined {
  if (error instanceof MediaApiError && error.isSignedOut) return undefined;
  if (error instanceof MediaApiError && error.isInUse) {
    return { text: MESSAGES.inUse, inUseMediaId: mediaId };
  }
  if (error instanceof MediaApiError && error.status === HTTP_NOT_FOUND) {
    return { text: MESSAGES.alreadyDeleted };
  }
  return { text: MESSAGES.deleteFailed };
}

/** 안내 문구(alert)와, 사용 중이면 그 아래에 그 파일의 사용처. 사용처는 목록 조회 실패 등 자기 상태를 따로 가진다. */
function DeleteFailureNotice({ failure }: { failure: DeleteFailure }) {
  return (
    <div className="flex flex-col gap-2">
      <p role="alert" className="text-b5 text-danger">
        {failure.text}
      </p>
      {failure.inUseMediaId && (
        <section aria-label="사용처">
          <MediaUsageList mediaId={failure.inUseMediaId} />
        </section>
      )}
    </div>
  );
}

/**
 * 응답 페이지가 마지막 페이지를 넘었으면 마지막 페이지 번호를, 아니면 undefined (글 목록 판정 13과 같음).
 * 마지막 페이지의 마지막 파일을 삭제했거나 큰 page로 들어온 경우다. 파일이 하나도 없으면(totalPages 0) 보정하지 않는다.
 */
function lastPageIfBeyond(list: MediaListResponse | undefined): number | undefined {
  if (!list || list.totalPages < 1 || list.page <= list.totalPages) return undefined;
  return list.totalPages;
}

/** 주소 복사·삭제 결과 안내. 영역은 내용이 생기기 전에도 있어야 보조기기가 변화를 알린다. */
function ResultNotice({ copyStatus, deleted }: { copyStatus: CopyStatus; deleted: boolean }) {
  const copyMessage = { idle: '', copied: MESSAGES.copied, failed: MESSAGES.copyFailed }[
    copyStatus
  ];
  return (
    <p aria-live="polite" className="text-b5 text-muted empty:hidden">
      {copyMessage || (deleted ? MESSAGES.deleted : '')}
    </p>
  );
}

/** 검색어가 있으면 "미사용만"과 함께여도 검색 결과 없음 문구를 쓴다. */
function emptyMessage(unusedOnly: boolean, searching: boolean): string {
  if (searching) return MESSAGES.emptySearch;
  return unusedOnly ? MESSAGES.emptyUnused : MESSAGES.empty;
}

function ListBody({
  list,
  unusedOnly,
  searching,
  cardProps,
}: {
  list: UseQueryResult<MediaListResponse>;
  unusedOnly: boolean;
  searching: boolean;
  cardProps: Omit<Parameters<typeof MediaCardList>[0], 'items'>;
}) {
  const loading = (
    <p role="status" aria-live="polite" className="text-b4 text-muted">
      {MESSAGES.loading}
    </p>
  );
  // 범위를 벗어난 페이지는 곧 마지막 페이지로 다시 조회하므로 빈 상태 대신 불러오는 중으로 보인다.
  if (list.isPending || lastPageIfBeyond(list.data) !== undefined) return loading;
  if (list.isError) {
    if (list.error instanceof MediaApiError && list.error.isSignedOut) return null;
    return (
      <p role="alert" className="text-b4 text-danger">
        {MESSAGES.loadFailed}
      </p>
    );
  }
  if (list.data.items.length === 0) {
    // 이전 목록이 비어 있던 것이다. 새 조건의 응답이 오기 전에 결과가 없다고 알리지 않는다.
    if (list.isPlaceholderData) return loading;
    return <p className="text-b4 text-muted">{emptyMessage(unusedOnly, searching)}</p>;
  }
  return (
    <>
      {/* 쪽을 옮기는 중에는 이전 목록을 둔 채 불러오는 중임을 함께 알린다. */}
      {list.isPlaceholderData && loading}
      <MediaCardList items={list.data.items} {...cardProps} />
    </>
  );
}

/** 쪽을 뺀 조건(종류·미사용만·검색어)이 같은가. 검색어가 달라진 이동은 마지막 쪽 보정이 아니다. */
function sameFilters(a: MediaQuery, b: MediaQuery): boolean {
  return a.kind === b.kind && a.unused === b.unused && a.q === b.q;
}

/**
 * 조건(kind·unused·q·page)이 바뀌면 이전 삭제 안내를 지운다. 버튼뿐 아니라 뒤로·앞으로 가기·주소 직접 입력도 주소만 바뀌므로,
 * 이벤트 핸들러가 아니라 주소에서 읽은 조건을 이전 값과 비교해 맞춘다(렌더 중 state 조정: effect보다 깜빡임이 없다).
 * 예외: 삭제 뒤 마지막 페이지 보정(replace)으로 바뀐 경우만 안내를 유지한다. "새 page가 마지막 쪽이다"만으로는
 * 보정 replace가 반영되기 전 뒤로 가기로 마지막 쪽에 간 일반 이동과 구분되지 않으므로, 보정을 보내기 직전
 * 목표 page를 기록해 두고(replace가 진행 중인 동안만) 그 목표로 바뀐 경우에 한 번만 예외로 본다.
 */
function useClearOnConditionChange(query: MediaQuery, clear: () => void) {
  const [seen, setSeen] = useState(query);
  const [correctionPage, setCorrectionPage] = useState<number | null>(null);
  const [replacing, startReplace] = useTransition();
  if (!sameFilters(seen, query) || seen.page !== query.page) {
    // 보정은 쪽만 바꾼다: 검색어가 달라진 이동은 보정이 아니다.
    const isCorrection = sameFilters(seen, query) && query.page === correctionPage;
    setSeen(query);
    setCorrectionPage(null);
    if (!isCorrection) clear();
  }
  // 보정 replace가 끝나면(주소가 반영된 같은 커밋 포함: 위에서 먼저 판정했다) 기록을 비운다.
  // 반영되지 않은 채 끝났다면 이후 이동은 일반 이동이다.
  if (!replacing && correctionPage !== null) setCorrectionPage(null);
  // effect 의존성으로 쓰이므로 참조를 고정한다(바뀌면 보정 replace가 다시 나간다).
  return useCallback(
    (page: number, replace: () => void) => {
      setCorrectionPage(page);
      startReplace(replace);
    },
    [startReplace],
  );
}

/**
 * 관리자 미디어 화면 (지시서 M3-12c·M4-U8a, 프론트 §7.2). 조건은 URL 쿼리가 원천이다: 탭·필터·페이지를 바꾸면 주소를 바꾸고,
 * 주소가 바뀌면 그 조건으로 다시 조회한다. 삭제는 확인창을 거쳐 보내며, 사용 중인지는 서버가 판정한다(§5.5).
 * 올리기(버튼·끌어 놓기)는 보고 있는 탭의 종류로 올리고, 크게 보기는 지금 쪽의 이미지 안에서 옮긴다.
 */
export function MediaLibrary() {
  const query = readMediaQuery(useSearchParams());
  const queryClient = useQueryClient();
  const copyFeedback = useCopyFeedback();
  const [pendingDelete, setPendingDelete] = useState<MediaListItem | null>(null);
  const [preview, setPreview] = useState<PreviewTarget | null>(null);
  const [deletingIds, setDeletingIds] = useState<ReadonlySet<string>>(new Set());
  const [deleted, setDeleted] = useState(false);
  const [failure, setFailure] = useState<DeleteFailure | null>(null);
  // 체크 상태는 주소(비동기로 바뀐다)가 원천이다. 주소가 따라오기 전에도 눌린 모습이 바로 보이게 낙관적으로 둔다.
  const [unusedChecked, setUnusedChecked] = useOptimistic(query.unused);

  const list = useQuery({
    queryKey: [...MEDIA_QUERY_KEY, query.kind, query.unused, query.q, query.page],
    queryFn: () => listMedia({ ...query, size: MEDIA_PAGE_SIZE }),
    placeholderData: keepPreviousData,
  });

  // 지운 파일의 줄이 사라진 뒤 같은 자리의 삭제 버튼으로 포커스를 잇는다.
  const rowFocus = useRowRemovedFocus(list.data?.items);

  function askDelete(item: MediaListItem) {
    rowFocus.remember('delete', item.id);
    setPendingDelete(item);
  }

  const setDeleting = (id: string, on: boolean) =>
    setDeletingIds((current) => {
      const next = new Set(current);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const removal = useMutation({
    mutationFn: (item: MediaListItem) => deleteMedia(item.id),
    onMutate: (item) => setDeleting(item.id, true),
    onSuccess: () => setDeleted(true),
    onError: (error, item) => setFailure(deleteFailureOf(error, item.id) ?? null),
    // 실패해도 다시 조회한다: 409면 사용처 수가, 404면 목록이 이미 바뀐 것이다. 이미지 선택 창 목록도 같은 접두 아래다.
    onSettled: (_data, _error, item) => {
      setDeleting(item.id, false);
      return queryClient.invalidateQueries({ queryKey: MEDIA_QUERY_KEY });
    },
  });

  function clearNotices() {
    setDeleted(false);
    setFailure(null);
  }

  const lastPage = lastPageIfBeyond(list.data);

  const replaceWithCorrection = useClearOnConditionChange(query, clearNotices);

  const { current, moveTo, replaceTo } = useMediaNavigation(query);

  const { uploads, uploadHere, drop } = useMediaUploadFlow({
    current,
    moveTo,
    blocked: preview !== null || pendingDelete !== null,
  });

  // 범위를 벗어난 페이지면 다른 조건은 그대로 두고 마지막 페이지로 주소를 바꾼다(기록을 남기지 않는 replace).
  const hrefOfLastPage =
    lastPage !== undefined && query.page > lastPage
      ? mediaHref({ ...query, page: lastPage })
      : null;
  useEffect(() => {
    if (!hrefOfLastPage || lastPage === undefined) return;
    replaceWithCorrection(lastPage, () => replaceTo(hrefOfLastPage));
  }, [hrefOfLastPage, lastPage, replaceWithCorrection, replaceTo]);

  function confirmDelete() {
    if (!pendingDelete) return;
    const item = pendingDelete;
    setPendingDelete(null);
    clearNotices();
    removal.mutate(item);
  }

  // 열 때의 같은 종류(이미지끼리·문서끼리) 목록을 복사해 둔다: 열려 있는 동안 목록이 새로 불러와져도 창의 "n / 전체"와 이동 범위는 그대로다.
  function openPreview(item: MediaListItem) {
    const sameKind = (list.data?.items ?? []).filter((candidate) => candidate.kind === item.kind);
    setPreview({ items: sameKind, initialId: item.id });
  }

  return (
    <section>
      {/* 큰 창·확인창은 이 영역 밖에 그린다: 창 안에서 일어난 이벤트가 React 트리를 따라 올라와 끌어 놓기로 처리되지 않게 한다. */}
      <div
        {...drop.dropProps}
        className={cn(
          // 안쪽 여백만큼 바깥으로 넓혀, 평소 배치는 그대로 두고 끄는 동안의 테두리가 글자에 붙지 않게 한다.
          '-m-3 flex flex-col gap-6 rounded-lg p-3',
          drop.dragging &&
            'bg-primary-soft outline-primary outline-2 outline-dashed outline-offset-0',
        )}
      >
        <div className="flex items-center justify-between gap-4">
          <div className="flex min-w-0 flex-col gap-1">
            <h1 tabIndex={-1} className="text-admin-title text-strong">
              미디어
            </h1>
            <p className="text-b5 text-muted">파일을 이 화면에 끌어 놓아도 올라갑니다.</p>
          </div>
          <MediaUploadButton
            kind={query.kind}
            isUploading={uploads.isUploading}
            onFiles={uploadHere}
          />
        </div>

        {/* DOM·Tab 순서는 탭 → 미사용만 → 검색 칸. 768은 탭·미사용만이 한 줄, 검색 칸은 아랫줄 전체 폭, 1024 이상은 한 줄. */}
        <div className="flex flex-col gap-4 tablet:flex-row tablet:flex-wrap tablet:items-center laptop:flex-nowrap">
          <AdminTabs
            label="파일 종류"
            tabs={KIND_TABS}
            value={query.kind}
            onChange={(kind) => moveTo({ kind })}
          />
          <label className="text-b5 text-body flex min-h-11 items-center gap-2">
            <input
              type="checkbox"
              checked={unusedChecked}
              onChange={(event) => {
                const unused = event.target.checked;
                startTransition(() => {
                  setUnusedChecked(unused);
                  moveTo({ unused });
                });
              }}
            />
            미사용만
          </label>
          <AdminSearchField
            label="파일 이름 검색"
            value={query.q}
            onSearch={(q) => moveTo({ q })}
            className="w-full tablet:basis-full laptop:ml-auto laptop:w-72 laptop:basis-auto"
          />
        </div>

        <ResultNotice copyStatus={copyFeedback.status} deleted={deleted} />
        <UploadStatus
          progress={uploads.progress}
          uploadedCount={uploads.uploadedCount}
          busyNotice={uploads.busyNotice}
        />
        <UploadFailures failures={uploads.failures} onDismiss={uploads.dismissFailures} />
        {failure && <DeleteFailureNotice failure={failure} />}

        <ListBody
          list={list}
          unusedOnly={query.unused}
          searching={query.q !== ''}
          cardProps={{
            isDeleting: (item) => deletingIds.has(item.id),
            onOpen: openPreview,
            onCopy: (item) => void copyFeedback.copy(item.url),
            onDelete: askDelete,
          }}
        />
        {list.data && (
          <Pager
            page={query.page}
            totalPages={list.data.totalPages}
            onMove={(page) => moveTo({ page })}
          />
        )}
      </div>

      {preview && (
        <MediaPreviewDialog
          items={preview.items}
          initialId={preview.initialId}
          onClose={() => setPreview(null)}
        />
      )}
      {pendingDelete && (
        <ConfirmDialog
          title="파일을 삭제할까요?"
          description={`"${pendingDelete.originalName}"을(를) 삭제합니다. 되돌릴 수 없습니다.`}
          onConfirm={confirmDelete}
          onCancel={() => setPendingDelete(null)}
        />
      )}
    </section>
  );
}
