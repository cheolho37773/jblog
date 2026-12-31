import { Pencil } from 'lucide-react';
import Link from 'next/link';
import { rowFocusKey } from '@/components/admin/use-row-removed-focus';
import { ActionMenu } from '@/components/admin/ui/ActionMenu';
import { AdminIconLink } from '@/components/admin/ui/AdminIconButton';
import {
  ADMIN_CELL,
  ADMIN_HEAD_CELL,
  ADMIN_PINNED_CELL,
  ADMIN_TABLE_BASE,
  ADMIN_TABLE_BODY,
  ADMIN_TABLE_WRAPPER,
} from '@/components/admin/ui/admin-table';
import { formatDateTime } from '@/lib/format-date-time';
import type { AdminPostSummary } from '../lib/post-api';
import { PostStateBadges } from './PostStateBadges';

/** ⋯ 버튼의 `data-row-focus` 동작 이름. 목록 화면이 줄이 사라진 뒤 이 버튼으로 포커스를 잇는다. */
export const POST_MENU_ACTION = 'menu';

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
        rowFocus={rowFocusKey(POST_MENU_ACTION, post.id)}
        items={[
          { label: '미리보기', href: `/admin/preview/${post.id}`, newTab: true },
          stateItem,
          { label: '삭제', tone: 'danger', onSelect: () => onAction('delete', post) },
        ]}
      />
    </div>
  );
}

const DATE_CELL = `${ADMIN_CELL} whitespace-nowrap`;
// 상태 두 표시(발행 + 편집 중)가 좁은 표에서도 한 줄에 놓이는 최소 폭
const STATUS_CELL = `${ADMIN_CELL} min-w-44`;
/** 글 목록 표 (지시서 M3-11 규약 2, M4-U4 규약 3). 순서는 API가 정한 그대로(최근 수정순) 그린다. */
export function PostListTable({
  posts,
  onAction,
}: {
  posts: AdminPostSummary[];
  onAction: (action: RowAction, post: AdminPostSummary) => void;
}) {
  return (
    <div className={ADMIN_TABLE_WRAPPER}>
      <table className={`${ADMIN_TABLE_BASE} min-w-180`}>
        <thead>
          <tr>
            <th scope="col" className={ADMIN_HEAD_CELL}>
              제목
            </th>
            <th scope="col" className={ADMIN_HEAD_CELL}>
              상태
            </th>
            <th scope="col" className={ADMIN_HEAD_CELL}>
              발행일
            </th>
            <th scope="col" className={ADMIN_HEAD_CELL}>
              수정일
            </th>
            {/* 편집·⋯ 버튼은 이름이 있어 머리글 글자는 스크린리더만 읽는다. */}
            <th scope="col" className={`${ADMIN_HEAD_CELL} ${ADMIN_PINNED_CELL}`}>
              <span className="sr-only">작업</span>
            </th>
          </tr>
        </thead>
        <tbody className={ADMIN_TABLE_BODY}>
          {posts.map((post) => (
            <tr key={post.id}>
              <td className={`${ADMIN_CELL} min-w-48`}>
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
              <td className={`${ADMIN_CELL} ${ADMIN_PINNED_CELL}`}>
                <RowActions post={post} onAction={onAction} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
