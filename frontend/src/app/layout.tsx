import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { env } from '@/lib/env';
import {
  buildShareMetadata,
  SITE_DESCRIPTION,
  SITE_NAME,
  TITLE_TEMPLATE,
} from '@/lib/metadata/share-metadata';
import { fontVariableClassNames } from './fonts';
import './globals.css';

export const metadata: Metadata = {
  metadataBase: new URL(env.public.NEXT_PUBLIC_SITE_URL),
  // 하위 페이지 title에 사이트 이름을 붙인다 (프론트엔드 §9). title이 없는 페이지는 default를 쓴다.
  title: { default: SITE_NAME, template: TITLE_TEMPLATE },
  // 따로 정하지 않은 페이지(검색·404 등)가 상속하는 링크 공유 기본값
  description: SITE_DESCRIPTION,
  ...buildShareMetadata({}),
};

export default function RootLayout({ children }: { children: ReactNode }) {
  // 테마 provider는 영역별로 둔다(공개 SiteChrome·관리자 layout). next-themes가 하이드레이션 전에 data-theme을 넣으므로 이 경고만 끈다.
  return (
    <html
      lang="ko"
      className={`${fontVariableClassNames} has-[dialog[open]]:overflow-hidden`}
      suppressHydrationWarning
    >
      <body className="flex min-h-dvh flex-col">{children}</body>
    </html>
  );
}
