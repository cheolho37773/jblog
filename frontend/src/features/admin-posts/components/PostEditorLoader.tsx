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

// 글이 바뀌면 에디터를 새로 마운트한다(판정 14). 이전 글의 진행 상태(저장 중·발행 잠금)·ref·타이머가
// 새 글에 남지 않고, 이전 글의 늦은 응답은 끝난 세션으로 무시된다(판정 12).
// 새 글이 생성되면 /admin/posts/new → /admin/posts/{id}는 다른 라우트라 어차피 새로 마운트되고,
// 백업은 생성 때 draft:<id>로 옮겨져 새 화면이 이어받는다.
export function PostEditorLoader({ postId }: { postId: number | 'new' }) {
  return <PostEditor key={postId} postId={postId} />;
}
