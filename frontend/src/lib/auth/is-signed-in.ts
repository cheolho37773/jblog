import 'server-only';
import { cookies } from 'next/headers';
import { verifyAccessToken } from '@/lib/auth/access-token';
import { env } from '@/lib/env';

const ACCESS_COOKIE = 'jb_at';

/**
 * 서버 액션이 요청마다 부르는 로그인 확인. 서버 액션은 화면을 거치지 않고도 불릴 수 있으므로
 * 요청 쿠키의 access 토큰을 직접 확인한다(proxy와 같은 판정). 토큰 값은 어떤 경우에도 로그에 남기지 않는다.
 */
export async function isSignedIn(): Promise<boolean> {
  const cookieStore = await cookies();
  const token = cookieStore.get(ACCESS_COOKIE)?.value;
  return verifyAccessToken(token, env.server.JWT_ACCESS_SECRET);
}
