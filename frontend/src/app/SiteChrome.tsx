import type { ReactNode } from 'react';
import { Footer } from '@/components/layout/Footer';
import { Navbar } from '@/components/layout/Navbar';
import { PublicThemeProvider } from '@/components/ui/ThemeProvider';
import { ProtectedShell } from '@/components/protection/ProtectedShell';
import { loadVisibleMenus } from '@/features/site-menus/lib/load-visible-menus';
import { loadPublicTheme } from '@/features/site-settings/lib/load-public-theme';
import { loadCategories } from '@/features/posts/lib/blog-list-api';
import { toFooterProfile } from '@/features/profile/lib/footer-profile';
import { loadOptionalProfile } from '@/features/profile/lib/profile-api';

const FOOTER_CATEGORY_LIMIT = 6;

/**
 * 사이트 공통 틀: 건너뛰기 링크 · Navbar · main · Footer.
 * (site)/layout과 루트 not-found(어느 라우트에도 맞지 않는 주소)가 함께 쓴다.
 * 전체를 ProtectedShell(복사 방지, M2-10)로 감싼다. 래퍼가 body의 세로 flex를 이어받아 Navbar(sticky)·main·Footer를 세로로 둔다.
 * Footer 소개·연락처는 프로필 값이며 프로필이 없거나 조회가 실패하면 그 칸만 빠진다(오류 페이지를 내지 않는다).
 * 메뉴는 관리자가 끈 것을 뺀 목록이며 조회가 실패하면 모든 메뉴다(오류 페이지를 내지 않는다).
 * 공개 화면 테마는 관리자 설정값이며 조회가 실패하면 기기 설정이다. 출력 전체를 PublicThemeProvider로 감싼다.
 * Footer 카테고리는 요청 시 조회한다. 호출 쪽이 connection()으로 요청 시 렌더를 보장한다(빌드 중 API 호출 금지).
 */
export async function SiteChrome({ children }: { children: ReactNode }) {
  // 조회들은 서로 기다릴 필요가 없어 동시에 시작한다.
  const [allCategories, menus, publicTheme, profile] = await Promise.all([
    loadCategories(),
    loadVisibleMenus(),
    loadPublicTheme(),
    loadOptionalProfile(),
  ]);
  const categories = allCategories
    .filter((category) => category.postCount > 0)
    .slice(0, FOOTER_CATEGORY_LIMIT);

  return (
    <PublicThemeProvider publicTheme={publicTheme}>
      <ProtectedShell>
        <a
          href="#main"
          className="bg-surface text-strong border-border focus:fixed focus:top-2 focus:left-2 focus:z-50 not-focus:sr-only rounded-md border px-4 py-2"
        >
          본문으로 건너뛰기
        </a>
        <Navbar menus={menus} />
        <main id="main" className="flex-1">
          {children}
        </main>
        <Footer categories={categories} menus={menus} {...toFooterProfile(profile)} />
      </ProtectedShell>
    </PublicThemeProvider>
  );
}
