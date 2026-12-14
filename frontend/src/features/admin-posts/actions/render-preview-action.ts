'use server';

import { cookies } from 'next/headers';
import { verifyAccessToken } from '@/lib/auth/access-token';
import { env } from '@/lib/env';
import { renderMarkdown } from '@/lib/markdown';
import { MAX_PREVIEW_CHARS } from './preview-limits';
import type { PreviewResult } from './preview-result';

// 관리자 에디터 미리보기 서버 액션 (지시서 M3-11 규약 12, 프론트 §5.3, M3 결정 2).
// 공개 상세와 같은 renderMarkdown(같은 sanitize·shiki)을 서버에서 돌려 결과 React 노드를 돌려준다.
// 그래서 shiki·unified가 브라우저 번들에 들어가지 않고, 미리보기와 공개 화면의 결과가 어긋나지 않는다.
// 서버 액션은 화면을 거치지 않고도 불릴 수 있으므로 요청 쿠키의 access 토큰을 여기서 직접 확인한다(proxy와 같은 판정).
// 토큰 값은 어떤 경우에도 로그에 남기지 않는다.

const ACCESS_COOKIE = 'jb_at';

async function isSignedIn(): Promise<boolean> {
  const cookieStore = await cookies();
  const token = cookieStore.get(ACCESS_COOKIE)?.value;
  return verifyAccessToken(token, env.server.JWT_ACCESS_SECRET);
}

// 외부 링크 판정 기준 오리진. 공개 상세와 같은 값을 써야 링크의 target·rel이 같게 나온다.
function siteOrigin(): string {
  return new URL(env.public.NEXT_PUBLIC_SITE_URL).origin;
}

export async function renderPreview(markdown: string): Promise<PreviewResult> {
  if (!(await isSignedIn())) return { ok: false, reason: 'unauthorized' };
  // 서버 액션 인자는 브라우저가 보낸 값이라 타입을 믿지 않는다.
  if (typeof markdown !== 'string' || markdown.length > MAX_PREVIEW_CHARS) {
    return { ok: false, reason: 'too_large' };
  }
  const node = await renderMarkdown(markdown, { siteOrigin: siteOrigin() });
  return { ok: true, node };
}
