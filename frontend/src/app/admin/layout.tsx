import type { Metadata } from 'next';
import { connection } from 'next/server';
import type { ReactNode } from 'react';
import { AdminQueryProvider } from '@/components/admin/AdminQueryProvider';

// /admin/** 전체(로그인 페이지 포함)는 검색 엔진에 색인되지 않는다 (접근 통제 04 §1.4, 지시서 M3-10 규약 2-a).
export const metadata: Metadata = {
  title: '관리자',
  robots: { index: false, follow: false },
};

// 요청 시 렌더로 고정한다. 정적 페이지로 굳으면 Next가 공유 캐시용 Cache-Control을 붙여
// proxy가 넣은 no-store를 덮는다. 요청 시 렌더면 Next 기본값(no-store 포함)이 붙는다.
// 공개 사이트 Navbar·Footer·복사 방지는 쓰지 않는다((site) 레이아웃 밖).
export default async function AdminRootLayout({ children }: { children: ReactNode }) {
  await connection();
  return <AdminQueryProvider>{children}</AdminQueryProvider>;
}
