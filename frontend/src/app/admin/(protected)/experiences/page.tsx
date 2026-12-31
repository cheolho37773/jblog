'use client';

import { ExperienceManager } from '@/features/admin-experiences/components/ExperienceManager';

// 경력 /admin/experiences (지시서 M4-09 규약 1). 조건을 주소에 두지 않으므로 Suspense가 필요 없다.
export default function AdminExperiencesPage() {
  return <ExperienceManager />;
}
