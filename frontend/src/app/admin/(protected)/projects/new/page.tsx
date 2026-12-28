'use client';

import { ProjectEditorLoader } from '@/features/admin-projects/components/ProjectEditorLoader';

// 새 프로젝트 /admin/projects/new (지시서 M4-10b 규약 9). 첫 저장이 프로젝트를 만들고 편집 주소로 바꾼다.
export default function NewProjectPage() {
  return <ProjectEditorLoader projectId="new" />;
}
