import { ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { PanelCard } from '@/components/admin/ui/PanelCard';
import { StatusTag } from '@/components/admin/ui/StatusTag';
import { formatDateTime } from '@/lib/format-date-time';
import { lastSavedAt, recentWork, useDashboardPosts } from '../../lib/dashboard-posts';
import { isSignedOutFailure } from '../../lib/error-messages';
import { listHref } from '../../lib/list-query';
import type { AdminPostSummary } from '../../lib/post-api';
import { CardFailure, CardLoading } from './CardMessage';
import { PostRow } from './PostRow';

const NO_CATEGORY = '카테고리 없음';
const EMPTY_MESSAGE = '쓰던 글이 없습니다.';
const ICON_SIZE = 16;

const AllDraftsLink = () => (
  <Link
    href={listHref({ status: 'draft', q: '', page: 1 })}
    className="text-b5-medium text-primary-text inline-flex min-h-11 items-center gap-1"
  >
    초안 모두 보기
    <ChevronRight size={ICON_SIZE} aria-hidden="true" />
  </Link>
);

/** 발행 글이면서 예약된 글도 작업본이 있으면 여기서는 "편집 중" 하나만 보인다(이어 쓸 이유가 작업본이다). */
const WorkTag = ({ post }: { post: AdminPostSummary }) =>
  post.hasDraft ? (
    <StatusTag tone="draft">편집 중</StatusTag>
  ) : (
    <StatusTag tone="neutral">초안</StatusTag>
  );

function WorkList() {
  const drafts = useDashboardPosts('draft');
  const editing = useDashboardPosts('editing');

  // 한쪽만으로 그리면 가장 최근 글이 빠진 목록을 맞는 것처럼 보이게 되므로 둘 다 있어야 그린다.
  if (drafts.data && editing.data) {
    const posts = recentWork(drafts.data.items, editing.data.items);
    if (posts.length === 0) return <p className="text-b5 text-muted">{EMPTY_MESSAGE}</p>;
    return (
      <ul>
        {posts.map((post) => (
          <PostRow
            key={post.id}
            post={post}
            description={`${post.category?.name ?? NO_CATEGORY} · 저장 ${formatDateTime(lastSavedAt(post))}`}
            aside={<WorkTag post={post} />}
          />
        ))}
      </ul>
    );
  }
  const error = drafts.error ?? editing.error;
  if (error) return <CardFailure signedOut={isSignedOutFailure(error)} />;
  return <CardLoading />;
}

/** 초안과 편집 중인 글을 마지막에 저장한 순서로 보인다 (규약 5). */
export function WorkCard() {
  const { data: drafts } = useDashboardPosts('draft');
  const hasDrafts = drafts !== undefined && drafts.totalItems > 0;
  return (
    <PanelCard title="이어 쓸 글" action={hasDrafts && <AllDraftsLink />}>
      <WorkList />
    </PanelCard>
  );
}
