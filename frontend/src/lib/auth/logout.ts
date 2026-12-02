import { adminApi } from '@/lib/api/client';
import { CSRF_HEADERS } from './refresh-session';
import { ADMIN_LOGIN_PATH } from './next-path';

const HTTP_NO_CONTENT = 204;

type LogoutOptions = {
  /** true면 모든 기기에서 로그아웃한다(tokenVersion 증가, 백엔드 §5.6). */
  allDevices?: boolean;
};

/**
 * 로그아웃을 요청하고, 성공하면 로그인 페이지로 전체 이동한다(관리자 캐시·화면 상태를 남기지 않는다).
 * 실패하면 false를 돌려준다. 쿠키가 남아 있을 수 있으므로 이동하지 않고 화면이 알린다.
 */
export async function logoutAndLeave({ allDevices = false }: LogoutOptions = {}): Promise<boolean> {
  try {
    const { response } = await adminApi.POST('/api/auth/logout', {
      params: { header: CSRF_HEADERS, ...(allDevices && { query: { all: true } }) },
    });
    if (response.status !== HTTP_NO_CONTENT) return false;
  } catch {
    return false;
  }
  window.location.assign(ADMIN_LOGIN_PATH);
  return true;
}
