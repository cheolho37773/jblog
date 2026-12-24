import type { Metadata } from 'next';
import { connection } from 'next/server';
import type { ReactNode } from 'react';
import { AdminQueryProvider } from '@/components/admin/AdminQueryProvider';
import { AdminThemeProvider } from '@/components/ui/ThemeProvider';
import { CodeCopyButton } from '@/lib/markdown/CodeCopyButton';

// /admin/** 전체(로그인 페이지 포함)는 검색 엔진에 색인되지 않는다 (접근 통제 04 §1.4, 지시서 M3-10 규약 2-a).
export const metadata: Metadata = {
  title: '관리자',
  robots: { index: false, follow: false },
};

// 미리보기 서버 액션(renderPreview)의 결과 노드는 코드 블록의 CodeCopyButton(클라이언트 컴포넌트)을 "참조"로 담는다. 서버가 그 참조를
// 응답에 쓰려면 페이지의 클라이언트 매니페스트에 컴포넌트가 있어야 한다. 관리자 페이지는 모두 'use client' 경계 아래라 서버 그래프에
// 직접 닿지 않아 운영 빌드에서 빠졌고, 코드 블록이 든 미리보기가 렌더되지 않았다. 서버 컴포넌트인 이 레이아웃에서 한 번 참조해 싣는다.
// (서버 액션 파일에서 참조하면 매니페스트에 실리지 않는다.) 값은 쓰지 않는다.
void CodeCopyButton;

// 요청 시 렌더로 고정한다. 정적 페이지로 굳으면 Next가 공유 캐시용 Cache-Control을 붙여
// proxy가 넣은 no-store를 덮는다. 요청 시 렌더면 Next 기본값(no-store 포함)이 붙는다.
// 공개 사이트 Navbar·Footer·복사 방지는 쓰지 않는다((site) 레이아웃 밖).
export default async function AdminRootLayout({ children }: { children: ReactNode }) {
  await connection();
  return (
    <AdminThemeProvider>
      <AdminQueryProvider>{children}</AdminQueryProvider>
    </AdminThemeProvider>
  );
}
