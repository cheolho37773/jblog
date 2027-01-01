'use client';

import { Plus } from 'lucide-react';
import Link from 'next/link';
import { AdminButton } from '@/components/admin/ui/AdminButton';
import { PostCounts } from './PostCounts';
import { ReflectionCard } from './ReflectionCard';
import { ScheduledCard } from './ScheduledCard';
import { WorkCard } from './WorkCard';

/** 관리자 첫 화면 (지시서 M5-04, UI §7.8). 영역마다 따로 불러오고 따로 실패한다. */
export function AdminDashboard() {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 tabIndex={-1} className="text-admin-title text-strong">
          대시보드
        </h1>
        <AdminButton asChild variant="primary" icon={Plus}>
          <Link href="/admin/posts/new">새 글</Link>
        </AdminButton>
      </div>
      <PostCounts />
      <div className="laptop:grid-cols-5 grid items-start gap-5">
        <div className="laptop:col-span-3 min-w-0">
          <WorkCard />
        </div>
        <div className="laptop:col-span-2 flex min-w-0 flex-col gap-5">
          <ScheduledCard />
          <ReflectionCard />
        </div>
      </div>
    </div>
  );
}
