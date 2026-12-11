import { expect, test } from '@playwright/test';
import { PROD_WEB_DIRECT_URL } from './fixtures/revalidate';

// MD1-03: /healthz (prod 프로젝트). 픽스처 API 호출 여부는 단위 테스트(test/healthz-route.spec.ts)가 본다.
const OK = 200;

test.describe('/healthz', () => {
  test('프록시 주소에서 200과 {status:"ok"}, no-store를 돌려준다', async ({ request }) => {
    const response = await request.get('/healthz');

    expect(response.status()).toBe(OK);
    expect(response.headers()['cache-control']).toBe('no-store');
    expect(await response.json()).toEqual({ status: 'ok' });
  });

  test('프론트 서버 직접 주소에서도 같은 응답이다(두 번 호출해도 요청마다 실행)', async ({
    request,
  }) => {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const response = await request.get(`${PROD_WEB_DIRECT_URL}/healthz`);

      expect(response.status()).toBe(OK);
      expect(await response.json()).toEqual({ status: 'ok' });
    }
  });
});
