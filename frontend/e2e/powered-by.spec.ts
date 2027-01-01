import { expect, test } from '@playwright/test';

// M4-T3 ① 선작성: 응답에 X-Powered-By가 없다 (지시서 동작 규약 12, 관리자 comms [A-29] 3번).
// prod 프로젝트는 운영 빌드(standalone 서버)로 도므로 next.config.ts의 poweredByHeader: false가 실제 응답에 반영되는지 본다.
// 대상: 공개 페이지·관리자 로그인·/healthz·정적 파일·404·API 아닌 route handler(robots).
// 프록시(E2E Nginx 대용)를 거치므로 프록시가 헤더를 더하지 않는지도 함께 확인된다.

const PATHS = [
  ['공개 홈', '/'],
  ['공개 블로그 목록', '/blog'],
  ['관리자 로그인', '/admin/login'],
  ['/healthz', '/healthz'],
  ['robots.txt(route handler)', '/robots.txt'],
  ['정적 파일(글꼴 라이선스)', '/fonts/Pretendard-OFL-LICENSE.txt'],
  ['없는 주소(404)', '/nope-m4-t3'],
] as const;

for (const [name, path] of PATHS) {
  test(`${name}(${path}) 응답에 x-powered-by 헤더가 없다`, async ({ request }) => {
    const response = await request.get(path);

    expect(response.status(), `${path} 응답`).toBeLessThan(500);
    expect(response.headers()).not.toHaveProperty('x-powered-by');
  });
}

test('Next 정적 번들(/_next/static) 응답에도 x-powered-by 헤더가 없다', async ({
  page,
  request,
}) => {
  await page.goto('/');
  const scriptPath = await page
    .locator('script[src*="/_next/static/"]')
    .first()
    .getAttribute('src');
  expect(scriptPath, '페이지의 _next/static 스크립트').toBeTruthy();

  const response = await request.get(scriptPath!);

  expect(response.status()).toBe(200);
  expect(response.headers()).not.toHaveProperty('x-powered-by');
});
