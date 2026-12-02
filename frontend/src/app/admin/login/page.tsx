'use client';

import { useSearchParams } from 'next/navigation';
import { LoginPanel } from '@/features/admin-auth/components/LoginPanel';

// /admin/login (지시서 M3-10 규약 5). proxy가 검사하지 않는 유일한 관리자 경로다.
// 관리자 레이아웃이 요청 시 렌더라 useSearchParams를 Suspense 없이 쓸 수 있다.
export default function AdminLoginPage() {
  const searchParams = useSearchParams();
  return <LoginPanel errorCode={searchParams.get('error')} nextParam={searchParams.get('next')} />;
}
