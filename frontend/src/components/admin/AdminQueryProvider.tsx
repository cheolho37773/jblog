'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';

// 관리자 데이터는 TanStack Query로 다룬다 (프론트 §2). Provider는 관리자 레이아웃 안에만 두어
// 공개 사이트 번들에 들어가지 않게 한다 (지시서 M3-10 규약 8).
function createAdminQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      // 401은 adminApi가 refresh 뒤 한 번 재시도한다. 여기서 또 재시도하면 요청이 겹친다.
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
}

export function AdminQueryProvider({ children }: { children: ReactNode }) {
  // 렌더마다 새로 만들지 않도록 처음 한 번만 만든다(캐시 유지).
  const [queryClient] = useState(createAdminQueryClient);
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}
