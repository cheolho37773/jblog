import type { MetadataRoute } from 'next';
import { env } from '@/lib/env';

// /admin 은 응답에 X-Robots-Tag: noindex 가 이미 붙지만, 크롤러가 요청 자체를 하지 않도록 robots.txt 에서도 막는다.
const ADMIN_PATH = '/admin';

// 사이트 주소를 빌드가 아닌 실행 env에서 읽어 sitemap·canonical과 같은 출처를 쓰게 한다 (sitemap.ts와 같은 이유).
export const dynamic = 'force-dynamic';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: '*', allow: '/', disallow: ADMIN_PATH },
    // 문자열을 이어 붙이면 끝 슬래시가 있을 때 // 가 생기므로 new URL 로 만든다.
    sitemap: new URL('/sitemap.xml', env.public.NEXT_PUBLIC_SITE_URL).toString(),
  };
}
