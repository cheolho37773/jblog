import type { ReactNode } from 'react';
import { AdminThemeProvider } from '@/components/ui/ThemeProvider';

// 개발용 페이지는 전환 버튼(ThemeToggle) 시험용이라 관리자와 같은 테마 provider를 쓴다. 운영 빌드에는 들어가지 않는다(*.dev.tsx).
export default function DevLayout({ children }: { children: ReactNode }) {
  return <AdminThemeProvider>{children}</AdminThemeProvider>;
}
