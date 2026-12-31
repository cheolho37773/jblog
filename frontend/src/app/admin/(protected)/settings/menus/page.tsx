import { HomeSectionSettings } from '@/features/admin-site-settings/components/HomeSectionSettings';
import { PublicThemeSettings } from '@/features/admin-site-settings/components/PublicThemeSettings';
import { SiteMenuSettings } from '@/features/admin-site-menus/components/SiteMenuSettings';

// /admin/settings/menus (지시서 M3-20 규약 1, M4-T3 규약 8, M4-05b 규약 1, M4-U9a 규약 2·3). 데이터는 브라우저에서 adminApi로 조회한다(쿠키·CSRF).
// 기능끼리 import하지 않으므로 제목 줄과 세 카드를 여기서 조립한다.
// 1024 이상은 두 열(왼쪽 공개 메뉴, 오른쪽 Home 섹션과 테마), 미만은 한 열이다. 열 높이는 맞추지 않는다(items-start).
export default function SiteMenuSettingsPage() {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-admin-title text-strong">메뉴 설정</h1>
        <p className="text-b5 text-muted">바꾸면 공개 사이트에 바로 반영됩니다.</p>
      </div>
      <div className="laptop:grid-cols-2 grid grid-cols-1 items-start gap-6">
        <SiteMenuSettings />
        <div className="flex flex-col gap-6">
          <HomeSectionSettings />
          <PublicThemeSettings />
        </div>
      </div>
    </div>
  );
}
