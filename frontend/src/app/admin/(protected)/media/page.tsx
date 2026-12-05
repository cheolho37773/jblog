'use client';

import { Suspense } from 'react';
import { MediaLibrary } from '@/features/admin-media/components/MediaLibrary';

// 미디어 /admin/media (지시서 M3-12c 규약 1). 조건은 URL 쿼리(useSearchParams)에서 읽는다.
export default function AdminMediaPage() {
  return (
    <Suspense fallback={null}>
      <MediaLibrary />
    </Suspense>
  );
}
