'use client';

import { use } from 'react';
import { PostPreview } from '@/features/admin-posts/components/PostPreview';

// 관리자 미리보기 /admin/preview/[id] (지시서 M3-11 규약 13). 작업본이 있으면 작업본, 없으면 공개본을 그린다.
export default function PostPreviewPage({ params }: { params: Promise<{ id: string }> }) {
  const postId = Number(use(params).id);
  if (!Number.isInteger(postId) || postId <= 0) {
    return <p className="text-b4 text-muted">글을 찾을 수 없습니다.</p>;
  }
  return <PostPreview postId={postId} />;
}
