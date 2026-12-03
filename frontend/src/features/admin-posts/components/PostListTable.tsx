import Link from 'next/link';
import { Button } from '@/components/ui/Button';
import { formatDateTime } from '@/lib/format-date-time';
import type { AdminPostSummary } from '../lib/post-api';
import { PostStateBadges } from './PostStateBadges';

export type RowAction = 'publish' | 'unpublish' | 'delete';

const EMPTY_DATE = '-';
const NO_CATEGORY = '없음';
const ACTION_BUTTON = 'px-3 py-1.5 text-b5-medium';

/**
 * 비공개는 작업본이 없는 발행·예약 글에만 보인다. 작업본이 있으면 합칠지·버릴지를 묻는 확인창이 필요한데,
 * 그것은 M3-12 범위라 이 작업에서는 동작을 숨긴다(지시서 M3-11 규약 2-a).
 */
const canUnpublish = (post: AdminPostSummary) => post.state !== 'DRAFT' && !post.hasDraft;

function RowActions({
  post,
  onAction,
}: {
  post: AdminPostSummary;
  onAction: (action: RowAction, post: AdminPostSummary) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      <Button asChild variant="outline" className={ACTION_BUTTON}>
        <Link href={`/admin/posts/${post.id}`}>편집</Link>
      </Button>
      <Button asChild variant="outline" className={ACTION_BUTTON}>
        <a href={`/admin/preview/${post.id}`} target="_blank" rel="noopener noreferrer">
          미리보기
        </a>
      </Button>
      {post.state === 'DRAFT' && (
        <Button
          variant="outline"
          className={ACTION_BUTTON}
          onClick={() => onAction('publish', post)}
        >
          발행
        </Button>
      )}
      {canUnpublish(post) && (
        <Button
          variant="outline"
          className={ACTION_BUTTON}
          onClick={() => onAction('unpublish', post)}
        >
          비공개
        </Button>
      )}
      <Button
        variant="outline"
        className={`${ACTION_BUTTON} text-danger`}
        onClick={() => onAction('delete', post)}
      >
        삭제
      </Button>
    </div>
  );
}

const HEAD_CELL = 'text-b5-medium text-muted px-3 py-2 text-left whitespace-nowrap';
const CELL = 'text-b5 text-body px-3 py-3 align-top';

/** 글 목록 표 (지시서 M3-11 규약 2). 순서는 API가 정한 그대로(최근 수정순) 그린다. */
export function PostListTable({
  posts,
  onAction,
}: {
  posts: AdminPostSummary[];
  onAction: (action: RowAction, post: AdminPostSummary) => void;
}) {
  return (
    <div className="border-border overflow-x-auto rounded-lg border">
      <table className="w-full min-w-200 border-collapse">
        <thead className="bg-bg-subtle">
          <tr>
            <th scope="col" className={HEAD_CELL}>
              제목
            </th>
            <th scope="col" className={HEAD_CELL}>
              상태
            </th>
            <th scope="col" className={HEAD_CELL}>
              카테고리
            </th>
            <th scope="col" className={HEAD_CELL}>
              발행일
            </th>
            <th scope="col" className={HEAD_CELL}>
              수정일
            </th>
            <th scope="col" className={HEAD_CELL}>
              작업
            </th>
          </tr>
        </thead>
        <tbody className="divide-border divide-y">
          {posts.map((post) => (
            <tr key={post.id}>
              <td className={`${CELL} min-w-48`}>
                <Link
                  href={`/admin/posts/${post.id}`}
                  className="text-b4-medium text-strong hover:text-primary-text wrap-anywhere"
                >
                  {post.title}
                </Link>
              </td>
              <td className={CELL}>
                <PostStateBadges state={post.state} hasDraft={post.hasDraft} />
              </td>
              <td className={CELL}>{post.category?.name ?? NO_CATEGORY}</td>
              <td className={`${CELL} whitespace-nowrap`}>
                {post.publishedAt ? formatDateTime(post.publishedAt) : EMPTY_DATE}
              </td>
              <td className={`${CELL} whitespace-nowrap`}>{formatDateTime(post.updatedAt)}</td>
              <td className={CELL}>
                <RowActions post={post} onAction={onAction} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
