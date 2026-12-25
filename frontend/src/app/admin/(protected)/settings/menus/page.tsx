import { HomeSectionSettings } from '@/features/admin-site-settings/components/HomeSectionSettings';
import { PublicThemeSettings } from '@/features/admin-site-settings/components/PublicThemeSettings';
import { SiteMenuSettings } from '@/features/admin-site-menus/components/SiteMenuSettings';

// /admin/settings/menus (지시서 M3-20 규약 1, M4-T3 규약 8, M4-05b 규약 1). 데이터는 브라우저에서 adminApi로 조회한다(쿠키·CSRF).
// 기능끼리 import하지 않으므로 세 칸을 여기서 조립한다.
export default function SiteMenuSettingsPage() {
  return (
    <div className="flex flex-col gap-10">
      <SiteMenuSettings />
      <HomeSectionSettings />
      <PublicThemeSettings />
    </div>
  );
}
