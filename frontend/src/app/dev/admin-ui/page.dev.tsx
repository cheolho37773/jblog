import type { Metadata } from 'next';
import { AdminUiPreview } from './AdminUiPreview.dev';

// 개발 전용 페이지다. JBLOG_DEV_PAGES=1 빌드에서만 라우트가 되고 운영 빌드에는 들어가지 않는다 (next.config.ts).
export const metadata: Metadata = {
  title: 'Admin UI (dev)',
  robots: { index: false, follow: false },
};

export default function AdminUiPreviewPage() {
  return <AdminUiPreview />;
}
