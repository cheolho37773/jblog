'use client';

import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  type UseQueryResult,
} from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { Pager } from '@/components/admin/Pager';
import { Button } from '@/components/ui/Button';
import { cn } from '@/lib/cn';
import type { PostDraft } from '../lib/editor-fields';
import { failureMessage, isBadRequestFailure, isSignedOutFailure } from '../lib/error-messages';
import { LIST_TABS, listHref, readListQuery, type ListQuery } from '../lib/list-query';
import {
  deletePost,
  fetchPostDetail,
  fetchPostList,
  PostApiError,
  publishPost,
  unpublishPost,
  type AdminPostList,
  type AdminPostSummary,
} from '../lib/post-api';
import { unpublishBodyOf, type UnpublishChoice } from '../lib/unpublish-request';
import { PostListTable, type RowAction } from './PostListTable';
import { UnpublishDialog } from './UnpublishDialog';

// 제목 검색은 입력이 멈춘 뒤 이 시간에 조회한다(지시서 M3-11 규약 2). Enter(제출)는 바로 조회한다.
const SEARCH_DEBOUNCE_MS = 300;

const LIST_QUERY_KEY = ['admin', 'posts', 'list'] as const;

const MESSAGES = {
  loading: '글 목록을 불러오고 있습니다…',
  loadFailed: '글 목록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
  empty: '글이 없습니다.',
  emptySearch: '조건에 맞는 글이 없습니다.',
} as const;

const CONFIRM_TEXTS: Record<RowAction, (title: string) => { title: string; description: string }> =
  {
    publish: (title) => ({
      title: '글을 발행할까요?',
      description: `"${title}"을(를) 지금 공개합니다.`,
    }),
    unpublish: (title) => ({
      title: '글을 비공개로 바꿀까요?',
      description: `"${title}"이(가) 공개 사이트에서 내려가고 초안이 됩니다.`,
    }),
    delete: (title) => ({
      title: '글을 삭제할까요?',
      description: `"${title}"을(를) 삭제합니다. 되돌릴 수 없습니다.`,
    }),
  };

// 작업본 처리를 골라 보낸 비공개가 목록에서는 풀 수 없는 이유로 거부됐을 때의 안내(지시서 M3-12b2 규약 9, 오케스트레이터 판정).
// 목록에는 비교할 편집 내용이 없으므로 확인창 대신 문구로 알리고 목록을 다시 불러온다.
const UNPUBLISH_FAILURES = {
  /** 400: 그사이 다른 곳이 작업본을 폐기했다(서버는 작업본이 없을 때 합침·버림 필드를 거부한다). */
  draftChanged: '작업본 상태가 바뀌었습니다. 목록을 새로 불러왔습니다.',
  /** DRAFT_BASE_OUTDATED: 작업본을 만든 뒤 공개본이 바뀌어, 바뀐 내용을 비교해 본 뒤 강제로 합쳐야 한다. */
  baseOutdated: '편집 화면에서 공개본 변경을 확인한 뒤 비공개로 바꿔 주세요.',
} as const;
const DRAFT_BASE_OUTDATED_CODE = 'DRAFT_BASE_OUTDATED';

type PendingAction = {
  action: RowAction;
  post: AdminPostSummary;
  /** 비공개할 글의 작업본(누를 때 글 상세로 받은 값). 있으면 합침·버림을 고르게 한다. */
  draft?: Pick<PostDraft, 'draftId' | 'version'> | null;
  /** 작업본 처리 선택. 작업본이 없으면 없다. */
  choice?: UnpublishChoice;
};

function runRowAction({ action, post, draft, choice }: PendingAction): Promise<unknown> {
  if (action === 'publish') return publishPost(post.id, { expectedVersion: post.version });
  if (action === 'unpublish') {
    // 목록에는 편집 중 내용이 없으므로 합침·버림 모두 저장 없이 보낸다.
    const body = unpublishBodyOf({ postVersion: post.version, draft: draft ?? null, choice });
    return unpublishPost(post.id, body);
  }
  return deletePost(post.id, post.version);
}

function rowFailureMessage(error: unknown, { choice }: PendingAction): string {
  if (choice && isBadRequestFailure(error)) return UNPUBLISH_FAILURES.draftChanged;
  const baseOutdated = error instanceof PostApiError && error.code === DRAFT_BASE_OUTDATED_CODE;
  if (choice && baseOutdated) return UNPUBLISH_FAILURES.baseOutdated;
  return failureMessage(error);
}

/** 고른 행 동작의 확인창. 작업본이 있는 글의 비공개는 작업본 처리를 고르게 한다(규약 9). */
function RowActionDialog({
  pending,
  onConfirm,
  onCancel,
}: {
  pending: PendingAction;
  onConfirm: (choice?: UnpublishChoice) => void;
  onCancel: () => void;
}) {
  const text = CONFIRM_TEXTS[pending.action](pending.post.title);
  if (pending.action === 'unpublish' && pending.draft) {
    return (
      <UnpublishDialog description={text.description} onConfirm={onConfirm} onCancel={onCancel} />
    );
  }
  return (
    <ConfirmDialog
      title={text.title}
      description={text.description}
      onConfirm={() => onConfirm()}
      onCancel={onCancel}
    />
  );
}

function StatusTabs({
  current,
  onSelect,
}: {
  current: string;
  onSelect: (status: ListQuery['status']) => void;
}) {
  return (
    <div role="tablist" aria-label="글 상태" className="flex gap-1 overflow-x-auto">
      {LIST_TABS.map((tab) => {
        const selected = tab.status === current;
        return (
          <button
            key={tab.status}
            type="button"
            role="tab"
            aria-selected={selected}
            onClick={() => onSelect(tab.status)}
            className={cn(
              'text-b5-medium min-h-11 shrink-0 rounded-md px-4',
              selected ? 'bg-primary-soft text-primary-text' : 'text-body hover:text-primary-text',
            )}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}

/** 검색 상자. 입력은 300ms 뒤, 제출은 바로 onSearch를 부른다. 주소가 바뀌면(뒤로 가기) 글자를 맞춘다. */
function TitleSearch({ query, onSearch }: { query: string; onSearch: (q: string) => void }) {
  const inputId = useId();
  const [text, setText] = useState(query);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // 내가 마지막으로 보낸 검색어. 주소가 그 값으로 바뀐 것은 입력 중인 글자를 덮지 않는다.
  const requested = useRef(query);

  useEffect(() => {
    if (query !== requested.current) setText(query);
    requested.current = query;
  }, [query]);

  useEffect(() => () => clearTimeout(timer.current), []);

  function search(value: string) {
    clearTimeout(timer.current);
    requested.current = value.trim();
    onSearch(value.trim());
  }

  function handleChange(value: string) {
    setText(value);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => search(value), SEARCH_DEBOUNCE_MS);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    search(text);
  }

  return (
    <form role="search" onSubmit={handleSubmit} className="flex flex-col gap-2 laptop:w-72">
      <label htmlFor={inputId} className="sr-only">
        제목 검색
      </label>
      <input
        id={inputId}
        type="search"
        value={text}
        placeholder="제목 검색"
        onChange={(event) => handleChange(event.target.value)}
        className="text-b4 bg-input-bg text-body placeholder:text-input-placeholder border-border-strong rounded-md border px-4 py-2"
      />
    </form>
  );
}

/**
 * 응답 페이지가 마지막 페이지를 넘었으면 마지막 페이지 번호를, 아니면 undefined (판정 13).
 * 마지막 페이지의 마지막 행을 삭제·발행·비공개했거나 큰 page로 들어온 경우다. 글이 하나도 없으면(totalPages 0) 보정하지 않는다.
 */
function lastPageIfBeyond(list: AdminPostList | undefined): number | undefined {
  if (!list || list.totalPages < 1 || list.page <= list.totalPages) return undefined;
  return list.totalPages;
}

/** 목록 영역: 불러오는 중·실패·빈 결과·표 중 하나를 그린다. */
function ListBody({
  list,
  searching,
  onAction,
}: {
  list: UseQueryResult<AdminPostList>;
  searching: boolean;
  onAction: (action: RowAction, post: AdminPostSummary) => void;
}) {
  // 범위를 벗어난 페이지는 곧 마지막 페이지로 다시 조회하므로 빈 상태 대신 불러오는 중으로 보인다.
  if (list.isPending || lastPageIfBeyond(list.data) !== undefined) {
    return (
      <p role="status" aria-live="polite" className="text-b4 text-muted">
        {MESSAGES.loading}
      </p>
    );
  }
  if (list.isError) {
    if (isSignedOutFailure(list.error)) return null;
    return (
      <p role="alert" className="text-b4 text-danger">
        {MESSAGES.loadFailed}
      </p>
    );
  }
  if (list.data.items.length === 0) {
    return (
      <p className="text-b4 text-muted">{searching ? MESSAGES.emptySearch : MESSAGES.empty}</p>
    );
  }
  return <PostListTable posts={list.data.items} onAction={onAction} />;
}

/**
 * 글 목록 (지시서 M3-11 규약 2·2-a, 프론트 §7.2). 조건은 URL 쿼리가 원천이다: 탭·검색·페이지를 바꾸면 주소를 바꾸고,
 * 주소가 바뀌면 그 조건으로 다시 조회한다. 행 액션은 확인창을 거쳐 보내고, 성공·실패 모두 목록을 다시 조회한다.
 */
export function PostList() {
  const router = useRouter();
  const query = readListQuery(useSearchParams());
  const queryClient = useQueryClient();
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const list = useQuery({
    queryKey: [...LIST_QUERY_KEY, query.status, query.q, query.page],
    queryFn: () => fetchPostList(query),
    placeholderData: keepPreviousData,
  });

  const action = useMutation({
    mutationFn: runRowAction,
    onSuccess: () => setActionError(null),
    onError: (error, pendingAction) => {
      if (!isSignedOutFailure(error)) setActionError(rowFailureMessage(error, pendingAction));
    },
    // 실패해도 다시 조회한다: 409·404면 목록이 이미 바뀐 것이다(자동 재시도는 하지 않는다).
    onSettled: () => queryClient.invalidateQueries({ queryKey: LIST_QUERY_KEY }),
  });

  const moveTo = (next: Partial<ListQuery>) => router.push(listHref({ ...query, ...next }));

  // 범위를 벗어난 페이지면 다른 조건은 그대로 두고 마지막 페이지로 주소를 바꾼다(기록을 남기지 않는 replace).
  const lastPage = lastPageIfBeyond(list.data);
  const listHrefOfLastPage =
    lastPage !== undefined && query.page > lastPage ? listHref({ ...query, page: lastPage }) : null;
  useEffect(() => {
    if (listHrefOfLastPage) router.replace(listHrefOfLastPage);
  }, [listHrefOfLastPage, router]);

  /**
   * 작업본이 있는 글의 비공개: 작업본 id·version을 글 상세로 받아 선택 확인창을 연다(규약 9). 받지 못하면 목록 오류로 알린다.
   * 그사이 작업본이 없어졌으면 작업본 처리 없이 묻는 확인창이 열린다.
   */
  async function openUnpublishWithDraft(post: AdminPostSummary) {
    try {
      const { draft } = await fetchPostDetail(post.id);
      setPending({ action: 'unpublish', post, draft });
    } catch (error) {
      if (!isSignedOutFailure(error)) setActionError(failureMessage(error));
    }
  }

  function requestRowAction(kind: RowAction, post: AdminPostSummary) {
    if (kind === 'unpublish' && post.hasDraft) {
      void openUnpublishWithDraft(post);
      return;
    }
    setPending({ action: kind, post });
  }

  function confirmPending(choice?: UnpublishChoice) {
    if (!pending) return;
    setPending(null);
    action.mutate({ ...pending, choice });
  }

  return (
    <section className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-h1 text-strong">글</h1>
        <Button asChild variant="primary" className="px-4 py-2">
          <Link href="/admin/posts/new">새 글</Link>
        </Button>
      </div>

      {/* 탭 5개(약 314px)와 검색칸(w-72)은 laptop(1024) 이상에서만 한 줄에 둔다. 768에서는 탭 줄이 241px로 줄어 "편집 중"이 가려졌다. */}
      <div className="flex flex-col gap-4 laptop:flex-row laptop:items-center laptop:justify-between">
        <StatusTabs current={query.status} onSelect={(status) => moveTo({ status, page: 1 })} />
        <TitleSearch query={query.q} onSearch={(q) => moveTo({ q, page: 1 })} />
      </div>

      {actionError && (
        <p role="alert" className="text-b5 text-danger">
          {actionError}
        </p>
      )}

      <ListBody list={list} searching={query.q !== ''} onAction={requestRowAction} />
      {list.data && (
        <Pager
          page={query.page}
          totalPages={list.data.totalPages}
          onMove={(page) => moveTo({ page })}
        />
      )}

      {pending && (
        <RowActionDialog
          pending={pending}
          onConfirm={confirmPending}
          onCancel={() => setPending(null)}
        />
      )}
    </section>
  );
}
