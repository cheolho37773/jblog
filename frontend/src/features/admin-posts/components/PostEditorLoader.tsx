'use client';

import dynamic from 'next/dynamic';
import { useState } from 'react';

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
// 새 글이 처음 저장되면 주소만 /admin/posts/{id}로 바꾸고(history.replaceState) 에디터는 다시 마운트하지 않는다
// (M3-12a Codex r7). 백업은 생성 때 draft:<id>로 옮겨져 새 화면이 이어받는다.
const EDIT_PATH = /^\/admin\/posts\/(\d+)$/;

/**
 * 마운트되는 순간의 실제 주소가 이미 편집 주소(/admin/posts/<숫자>)인 새 글 화면이면 그 글의 id를 돌려준다.
 * 첫 저장 뒤 [글] 메뉴로 갔다가 뒤로가기하면 Next가 주소는 편집 주소로 두고 화면은 /admin/posts/new의 것을
 * 복원하므로, 그대로 두면 빈 새 글이 열려 저장 때 글이 하나 더 생긴다.
 */
function editedPostIdAtMount(postId: number | 'new'): number | 'new' {
  if (postId !== 'new' || typeof window === 'undefined') return postId;
  const matched = EDIT_PATH.exec(window.location.pathname);
  return matched ? Number(matched[1]) : postId;
}

export function PostEditorLoader({ postId }: { postId: number | 'new' }) {
  // 마운트 때 한 번만 정한다: 첫 저장으로 주소가 바뀌어도 열려 있는 에디터는 그대로 둔다.
  const [openedId] = useState(() => editedPostIdAtMount(postId));
  const effectiveId = postId === 'new' ? openedId : postId;
  return <PostEditor key={effectiveId} postId={effectiveId} />;
}
