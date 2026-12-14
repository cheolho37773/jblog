import { adminApi } from '@/lib/api/client';
import { CSRF_HEADERS } from '@/lib/auth/refresh-session';

const HTTP_NO_CONTENT = 204;
const REFRESH_IN_PROGRESS_CODE = 'REFRESH_IN_PROGRESS';

/** 로그인 페이지의 조용한 refresh 결과. */
export type SilentRefreshOutcome = 'refreshed' | 'in-progress' | 'signed-out';

/**
 * POST /api/auth/refresh를 한 번만 보낸다 (지시서 M3-10 규약 5). 재시도하지 않는다.
 * - 204: 새 쿠키를 받았다.
 * - 409 REFRESH_IN_PROGRESS: 다른 탭이 이미 회전 중이다(곧 쿠키가 바뀐다).
 * - 그 밖(401·403·네트워크 오류 등): 로그인이 필요하다.
 */
export async function trySilentRefresh(): Promise<SilentRefreshOutcome> {
  try {
    const { response, error } = await adminApi.POST('/api/auth/refresh', {
      params: { header: CSRF_HEADERS },
    });
    if (response.status === HTTP_NO_CONTENT) return 'refreshed';
    if (error?.code === REFRESH_IN_PROGRESS_CODE) return 'in-progress';
    return 'signed-out';
  } catch {
    return 'signed-out';
  }
}
