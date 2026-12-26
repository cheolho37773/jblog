'use client';

import { TechStackManager } from '@/features/admin-tech-stacks/components/TechStackManager';

// 기술스택 /admin/tech-stacks (지시서 M4-08a 규약 4). 조건을 주소에 두지 않으므로 Suspense가 필요 없다.
export default function AdminTechStacksPage() {
  return <TechStackManager />;
}
