'use client';

import { PostEditorLoader } from '@/features/admin-posts/components/PostEditorLoader';

// 새 글 /admin/posts/new (지시서 M3-11 규약 1). 첫 저장이 글을 만들고 편집 주소로 바꾼다.
export default function NewPostPage() {
  return <PostEditorLoader postId="new" />;
}
