import createClient from 'openapi-fetch';
import type { paths } from '@/generated/api-types';
import type { AdminClient } from './admin-client';

// 브라우저는 같은 오리진의 상대 경로(/api/...)로 호출한다.
// 공개 Load More용. 쿠키·CSRF·refresh가 필요 없으므로 그대로 둔다.
export const browserApi = createClient<paths>({ baseUrl: '' });

// ───────────────────────── 관리자 API (지시서 M3-10 규약 6) ─────────────────────────
// 실제 클라이언트(쿠키·CSRF·401 refresh 조정)는 admin-client.ts에 있다. 공개 화면도 browserApi 때문에 이 모듈을
// 가져가므로, 관리자 코드는 처음 호출할 때 동적으로 불러 공개 번들에 들어가지 않게 한다(번들러가 쓰지 않는
// 다시 내보내기를 덜어 내지 않는다). 여기에는 호출을 넘기는 얇은 껍데기만 둔다.

type AdminMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

const loadAdminClient = async (): Promise<AdminClient> =>
  (await import('./admin-client')).adminClient;

// openapi-fetch의 메서드는 경로마다 타입이 달라지는 제네릭이라, 호출을 그대로 넘기고 타입은 원래 메서드 것을 쓴다.
function forwardTo<M extends AdminMethod>(method: M): AdminClient[M] {
  const forward = async (...args: unknown[]) => {
    const client = await loadAdminClient();
    const target = client[method] as (...forwarded: unknown[]) => Promise<unknown>;
    return target(...args);
  };
  return forward as unknown as AdminClient[M];
}

export const adminApi: Pick<AdminClient, AdminMethod> = {
  GET: forwardTo('GET'),
  POST: forwardTo('POST'),
  PUT: forwardTo('PUT'),
  PATCH: forwardTo('PATCH'),
  DELETE: forwardTo('DELETE'),
};
