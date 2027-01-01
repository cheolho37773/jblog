import Link from 'next/link';
import type { ReactNode } from 'react';
import type { AdminPostSummary } from '../../lib/post-api';

type PostRowProps = {
  post: AdminPostSummary;
  description: string;
  /** 줄 오른쪽에 두는 상태·남은 날짜. */
  aside: ReactNode;
};

/** 대시보드 카드의 글 한 줄. 줄 전체가 편집 화면으로 가는 링크다. */
export function PostRow({ post, description, aside }: PostRowProps) {
  return (
    <li className="border-admin-line not-first:border-t">
      <Link
        href={`/admin/posts/${post.id}`}
        className="group flex min-h-16 flex-wrap items-center justify-between gap-x-4 gap-y-1.5 py-2.5"
      >
        <span className="flex min-w-0 flex-[1_1_200px] flex-col gap-0.5">
          <span className="text-b5-medium text-strong group-hover:text-primary-text wrap-anywhere">
            {post.title}
          </span>{' '}
          <span className="text-admin-group text-muted">{description}</span>
        </span>{' '}
        {aside}
      </Link>
    </li>
  );
}
