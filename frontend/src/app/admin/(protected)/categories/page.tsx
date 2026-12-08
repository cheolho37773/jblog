'use client';

import { CategoryManager } from '@/features/admin-categories/components/CategoryManager';

// 카테고리 /admin/categories (지시서 M3-18 규약 1). 조건을 주소에 두지 않으므로 Suspense가 필요 없다.
export default function AdminCategoriesPage() {
  return <CategoryManager />;
}
