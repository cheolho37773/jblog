import Link from 'next/link';
import { isSignedOutFailure } from '../../lib/error-messages';
import { useDashboardPosts } from '../../lib/dashboard-posts';
import { LIST_TABS, listHref } from '../../lib/list-query';
import type { PostListStatus } from '../../lib/post-api';

const UNKNOWN_COUNT = '–';
const FAILED_MESSAGE = '일부 글 수를 불러오지 못했습니다.';

// 칸이 줄을 바꿔도 안쪽 선만 보이도록, 모든 칸에 왼쪽·위쪽 선을 두고 1px씩 당겨 바깥 선은 상자 밖으로 숨긴다.
const CELL = 'border-admin-line -mt-px -ml-px flex flex-[1_1_130px] border-t border-l';
// 상자가 넘친 부분을 숨기므로 포커스 테두리는 칸 안쪽에 그린다.
const CELL_LINK =
  'hover:bg-admin-active flex flex-1 flex-col gap-1 px-5 py-4 focus-visible:-outline-offset-2';

function CountCell({ status, label }: { status: PostListStatus; label: string }) {
  const { data: posts } = useDashboardPosts(status);
  return (
    <li className={CELL}>
      <Link href={listHref({ status, q: '', page: 1 })} className={CELL_LINK}>
        <span className="text-b5-medium text-muted">{label}</span>{' '}
        <span className="text-admin-title text-strong tabular-nums">
          {posts ? posts.totalItems : UNKNOWN_COUNT}
        </span>
      </Link>
    </li>
  );
}

function useCountFailed(): boolean {
  const results = [
    useDashboardPosts('all'),
    useDashboardPosts('published'),
    useDashboardPosts('draft'),
    useDashboardPosts('scheduled'),
    useDashboardPosts('editing'),
  ];
  return results.some(
    (result) => !result.data && result.isError && !isSignedOutFailure(result.error),
  );
}

/** 상태별 글 수. 누르면 글 목록의 그 탭으로 간다. */
export function PostCounts() {
  const failed = useCountFailed();
  return (
    <div className="flex flex-col gap-2">
      <ul
        aria-label="글 수"
        className="border-admin-line flex flex-wrap overflow-hidden rounded-lg border"
      >
        {LIST_TABS.map((tab) => (
          <CountCell key={tab.status} {...tab} />
        ))}
      </ul>
      {failed && (
        <p role="alert" className="text-b5 text-danger">
          {FAILED_MESSAGE}
        </p>
      )}
    </div>
  );
}
