'use client';

import { Suspense } from 'react';
import { PostList } from '@/features/admin-posts/components/PostList';

// 글 목록 /admin/posts (지시서 M3-11 규약 2). 조건은 URL 쿼리(useSearchParams)에서 읽는다.
export default function AdminPostsPage() {
  return (
    <Suspense fallback={null}>
      <PostList />
    </Suspense>
  );
}
