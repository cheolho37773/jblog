'use client';

import { use } from 'react';
import { PostEditorLoader } from '@/features/admin-posts/components/PostEditorLoader';

// 글 편집 /admin/posts/[id] (지시서 M3-11 규약 1·3). 경로의 id는 양의 정수만 받는다.
export default function EditPostPage({ params }: { params: Promise<{ id: string }> }) {
  const postId = Number(use(params).id);
  if (!Number.isInteger(postId) || postId <= 0) {
    return <p className="text-b4 text-muted">글을 찾을 수 없습니다.</p>;
  }
  return <PostEditorLoader postId={postId} />;
}
