'use client';

import { use } from 'react';
import { ProjectEditorLoader } from '@/features/admin-projects/components/ProjectEditorLoader';

// 프로젝트 편집 /admin/projects/[id] (지시서 M4-10b 규약 9). 경로의 id는 양의 정수만 받는다.
export default function EditProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const projectId = Number(use(params).id);
  if (!Number.isInteger(projectId) || projectId <= 0) {
    return <p className="text-b4 text-muted">프로젝트를 찾을 수 없습니다.</p>;
  }
  return <ProjectEditorLoader projectId={projectId} />;
}
