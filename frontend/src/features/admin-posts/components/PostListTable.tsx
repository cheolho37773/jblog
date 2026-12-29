import { Pencil } from 'lucide-react';
import Link from 'next/link';
import { ActionMenu } from '@/components/admin/ui/ActionMenu';
import { AdminIconLink } from '@/components/admin/ui/AdminIconButton';
import { formatDateTime } from '@/lib/format-date-time';
import type { AdminPostSummary } from '../lib/post-api';
import { PostStateBadges } from './PostStateBadges';

export type RowAction = 'publish' | 'unpublish' | 'delete';

const EMPTY_DATE = '-';
const NO_CATEGORY = '카테고리 없음';

/** 발행·예약 글은 비공개로 바꿀 수 있다. 작업본이 있으면 누른 뒤 작업본을 합칠지·버릴지 묻는다(지시서 M3-12b2 규약 9). */
const canUnpublish = (post: AdminPostSummary) => post.state !== 'DRAFT';

/** 편집은 아이콘으로 두고 나머지 작업은 ⋯ 메뉴에 모은다(UI 기획서 §5.10). */
function RowActions({
  post,
  onAction,
}: {
  post: AdminPostSummary;
  onAction: (action: RowAction, post: AdminPostSummary) => void;
}) {
  const stateItem = canUnpublish(post)
    ? { label: '비공개로 전환', onSelect: () => onAction('unpublish', post) }
    : { label: '발행', onSelect: () => onAction('publish', post) };

  return (
    <div className="flex items-center justify-end">
      <AdminIconLink label={`${post.title} 편집`} icon={Pencil} href={`/admin/posts/${post.id}`} />
      <ActionMenu
        label={`${post.title} 작업 더 보기`}
        items={[
          { label: '미리보기', href: `/admin/preview/${post.id}`, newTab: true },
          stateItem,
          { label: '삭제', tone: 'danger', onSelect: () => onAction('delete', post) },
        ]}
      />
    </div>
  );
}

const HEAD_CELL = 'text-admin-group text-muted px-4 py-3 text-left whitespace-nowrap';
// 줄은 칸마다 아래 선으로 그린다. 작업 칸을 고정(sticky)하면 border-collapse의 선이 따라 움직이지 못해서다.
const CELL = 'text-b5 text-body border-admin-line border-b px-4 py-3 align-middle';
const DATE_CELL = `${CELL} whitespace-nowrap`;
// 상태 두 표시(발행 + 편집 중)가 좁은 표에서도 한 줄에 놓이는 최소 폭
const STATUS_CELL = `${CELL} min-w-44`;
// 표가 가로로 넘쳐도 편집·⋯ 버튼은 오른쪽에 고정되어 늘 보인다(UI §5.10). 뒤 칸이 비치지 않게 배경을 준다.
// 768 미만은 고정한 칸이 상태를 가려서 고정하지 않는다.
const PINNED = 'bg-surface tablet:sticky tablet:right-0';

/** 글 목록 표 (지시서 M3-11 규약 2, M4-U4 규약 3). 순서는 API가 정한 그대로(최근 수정순) 그린다. */
export function PostListTable({
  posts,
  onAction,
}: {
  posts: AdminPostSummary[];
  onAction: (action: RowAction, post: AdminPostSummary) => void;
}) {
  return (
    // relative: 아래 sr-only 머리글(absolute)이 스크롤 상자 밖에 자리 잡아 페이지를 가로로 넓히지 않게 한다.
    <div className="relative overflow-x-auto">
      <table className="w-full min-w-180 border-separate border-spacing-0">
        <thead>
          <tr>
            <th scope="col" className={HEAD_CELL}>
              제목
            </th>
            <th scope="col" className={HEAD_CELL}>
              상태
            </th>
            <th scope="col" className={HEAD_CELL}>
              발행일
            </th>
            <th scope="col" className={HEAD_CELL}>
              수정일
            </th>
            {/* 편집·⋯ 버튼은 이름이 있어 머리글 글자는 스크린리더만 읽는다. */}
            <th scope="col" className={`${HEAD_CELL} ${PINNED}`}>
              <span className="sr-only">작업</span>
            </th>
          </tr>
        </thead>
        <tbody className="[&>tr:last-child>td]:border-b-0">
          {posts.map((post) => (
            <tr key={post.id}>
              <td className={`${CELL} min-w-48`}>
                <div className="flex flex-col">
                  <Link
                    href={`/admin/posts/${post.id}`}
                    className="text-b4-medium text-strong hover:text-primary-text wrap-anywhere"
                  >
                    {post.title}
                  </Link>
                  <span className="text-admin-group text-muted">
                    {post.category?.name ?? NO_CATEGORY}
                  </span>
                </div>
              </td>
              <td className={STATUS_CELL}>
                <PostStateBadges state={post.state} hasDraft={post.hasDraft} />
              </td>
              <td className={DATE_CELL}>
                {post.publishedAt ? formatDateTime(post.publishedAt) : EMPTY_DATE}
              </td>
              <td className={DATE_CELL}>{formatDateTime(post.updatedAt)}</td>
              <td className={`${CELL} ${PINNED}`}>
                <RowActions post={post} onAction={onAction} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
