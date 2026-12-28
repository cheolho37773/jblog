'use client';

import dynamic from 'next/dynamic';
import { useState } from 'react';

// 편집 화면 본체(CodeMirror 포함)는 여기서만 동적으로 불러온다 (지시서 M4-10b 규약 28, 프론트 §9).
// 공개 화면과 프로젝트 목록 화면은 에디터 코드를 받지 않는다. CodeMirror는 브라우저 DOM에서만 동작해 서버 렌더는 하지 않는다.
const ProjectEditor = dynamic(
  () => import('./ProjectEditor').then((loaded) => loaded.ProjectEditor),
  {
    ssr: false,
    loading: () => (
      <p aria-live="polite" className="text-b4 text-muted">
        에디터를 불러오고 있습니다…
      </p>
    ),
  },
);

const EDIT_PATH = /^\/admin\/projects\/(\d+)$/;

/**
 * 마운트되는 순간의 실제 주소가 이미 편집 주소(/admin/projects/<숫자>)인 새 프로젝트 화면이면 그 프로젝트의 id를 돌려준다.
 * 첫 저장 뒤 목록으로 갔다가 뒤로가기하면 Next가 주소는 편집 주소로 두고 화면은 /admin/projects/new의 것을
 * 복원하므로, 그대로 두면 빈 새 프로젝트가 열려 저장 때 하나 더 생긴다(글 에디터와 같다).
 */
function editedProjectIdAtMount(projectId: number | 'new'): number | 'new' {
  if (projectId !== 'new' || typeof window === 'undefined') return projectId;
  const matched = EDIT_PATH.exec(window.location.pathname);
  return matched ? Number(matched[1]) : projectId;
}

export function ProjectEditorLoader({ projectId }: { projectId: number | 'new' }) {
  // 마운트 때 한 번만 정한다: 첫 저장으로 주소가 바뀌어도 열려 있는 편집 화면은 그대로 둔다.
  const [openedId] = useState(() => editedProjectIdAtMount(projectId));
  const effectiveId = projectId === 'new' ? openedId : projectId;
  // 프로젝트가 바뀌면 새로 마운트해 이전 입력·진행 중인 저장이 새 화면에 남지 않게 한다.
  return <ProjectEditor key={effectiveId} projectId={effectiveId} />;
}
