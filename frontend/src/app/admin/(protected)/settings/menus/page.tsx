import { SiteMenuSettings } from '@/features/admin-site-menus/components/SiteMenuSettings';

// /admin/settings/menus (지시서 M3-20 규약 1). 데이터는 브라우저에서 adminApi로 조회한다(쿠키·CSRF).
export default function SiteMenuSettingsPage() {
  return <SiteMenuSettings />;
}
