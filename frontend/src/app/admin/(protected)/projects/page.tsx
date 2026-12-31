'use client';

import { ProjectManager } from '@/features/admin-projects/components/ProjectManager';

// 프로젝트 목록 /admin/projects (지시서 M4-10b 규약 1). 조건을 주소에 두지 않으므로 Suspense가 필요 없다.
export default function AdminProjectsPage() {
  return <ProjectManager />;
}
