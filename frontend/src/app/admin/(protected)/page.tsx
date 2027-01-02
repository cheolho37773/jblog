import { AdminDashboard } from '@/features/admin-posts/components/dashboard/AdminDashboard';

// 관리자 첫 화면 (지시서 M5-04, 프론트 §7.2). OAuth 콜백도 여기로 온다.
export default function AdminHomePage() {
  return <AdminDashboard />;
}
