'use client';

import dynamic from 'next/dynamic';

// 에디터 본체(CodeMirror 포함)는 관리자 편집 화면에서만 동적으로 불러온다 (지시서 M3-11 규약 11, 프론트 §9).
// 공개 라우트 번들에 들어가지 않고, 관리자 목록 화면도 에디터 코드를 받지 않는다.
// CodeMirror는 브라우저 DOM에서만 동작하므로 서버 렌더는 하지 않는다(ssr: false).
const PostEditor = dynamic(() => import('./PostEditor').then((loaded) => loaded.PostEditor), {
  ssr: false,
  loading: () => (
    <p aria-live="polite" className="text-b4 text-muted">
      에디터를 불러오고 있습니다…
    </p>
  ),
});

export function PostEditorLoader({ postId }: { postId: number | 'new' }) {
  return <PostEditor postId={postId} />;
}
