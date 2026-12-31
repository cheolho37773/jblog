'use client';

import { TechStackManager } from '@/features/admin-tech-stacks/components/TechStackManager';

// About 기술스택 /admin/tech-stacks/about (지시서 M4-09c 규약 7). 조건을 주소에 두지 않으므로 Suspense가 필요 없다.
export default function AdminAboutTechStacksPage() {
  return <TechStackManager scope="ABOUT" />;
}
