import { SecuritySettings } from '@/features/admin-auth/components/SecuritySettings';

// /admin/settings/security (지시서 M3-10 규약 11). 데이터는 브라우저에서 adminApi로 조회한다(쿠키·CSRF).
export default function SecuritySettingsPage() {
  return <SecuritySettings />;
}
