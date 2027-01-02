import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test, type APIResponse } from '@playwright/test';
import { signIn } from './helpers/admin';

// 화면 보안 헤더 (M5-03, 프론트 기획 §9). prod 프로젝트는 운영 빌드(standalone 서버)라 실제로 나가는 응답을 본다.

const SECURITY_HEADERS = {
  'x-frame-options': 'SAMEORIGIN',
  'content-security-policy': "frame-ancestors 'self'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
} as const;

const ADMIN_LOGIN_PATH = '/admin/login';

const PUBLIC_RESPONSES = [
  ['공개 홈', '/', 200],
  ['공개 블로그 목록', '/blog', 200],
  ['검색', '/search?q=a', 200],
  ['관리자 로그인', ADMIN_LOGIN_PATH, 200],
  ['로그인하지 않은 관리자 화면(로그인으로 이동)', '/admin/posts', 307],
  ['없는 주소', '/nope-m5-03', 404],
  ['RSS(route handler)', '/feed.xml', 200],
  ['정적 파일', '/fonts/Pretendard-OFL-LICENSE.txt', 200],
] as const;

function expectSecurityHeaders(response: APIResponse): void {
  expect(response.headers()).toMatchObject(SECURITY_HEADERS);
}

for (const [name, path, status] of PUBLIC_RESPONSES) {
  test(`${name}(${path}) 응답에 보안 헤더 4가지가 있다`, async ({ request }) => {
    const response = await request.get(path, { maxRedirects: 0 });

    expect(response.status()).toBe(status);
    expectSecurityHeaders(response);
  });
}

test('로그인한 관리자 화면에도 보안 헤더가 있고 기존 관리자 헤더가 남아 있다', async ({
  context,
  baseURL,
}) => {
  await signIn(context, baseURL!);

  const response = await context.request.get('/admin/posts', { maxRedirects: 0 });

  expect(response.status()).toBe(200);
  expectSecurityHeaders(response);
  expect(response.headers()['x-robots-tag']).toBe('noindex, nofollow');
  expect(response.headers()['cache-control']).toContain('no-store');
});

test.describe('다른 화면의 틀(iframe) 안에 넣기', () => {
  const SAME_SITE_HOST_PATH = '/__frame-host';
  const FRAME_SELECTOR = 'iframe';
  // 응답 헤더 때문에 막혔을 때의 이유다. 다른 이유(로컬 네트워크 제한 등)로 막힌 것을 통과로 보지 않게 확인한다.
  const BLOCKED_BY_HEADER = 'net::ERR_BLOCKED_BY_RESPONSE';

  const hostPageOf = (target: string) => `<iframe src="${target}"></iframe>`;

  // 다른 사이트는 실제 서버로 띄운다. 가짜 응답(route.fulfill)으로 만들면 브라우저가 헤더와 상관없이 막는다.
  async function startOtherSite(target: string): Promise<{ url: string; server: Server }> {
    const server = createServer((_request, response) => {
      response.setHeader('content-type', 'text/html');
      response.end(hostPageOf(target));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    return { url: `http://127.0.0.1:${port}/`, server };
  }

  for (const path of ['/', ADMIN_LOGIN_PATH]) {
    test(`${path}는 같은 사이트의 틀에는 나온다`, async ({ page, baseURL }) => {
      await page.route(`**${SAME_SITE_HOST_PATH}`, (route) =>
        route.fulfill({ contentType: 'text/html', body: hostPageOf(`${baseURL}${path}`) }),
      );

      await page.goto(SAME_SITE_HOST_PATH);

      await expect(page.frameLocator(FRAME_SELECTOR).locator('main')).toBeAttached();
    });

    test(`${path}는 다른 사이트의 틀에는 나오지 않는다`, async ({ page, baseURL }) => {
      const target = `${baseURL}${path}`;
      const otherSite = await startOtherSite(target);
      try {
        const settled = Promise.race([
          page.waitForEvent('requestfailed', (request) => request.url() === target),
          page.waitForEvent('requestfinished', (request) => request.url() === target),
        ]);

        await page.goto(otherSite.url);

        expect((await settled).failure()?.errorText).toBe(BLOCKED_BY_HEADER);
        await expect(page.frameLocator(FRAME_SELECTOR).locator('main')).not.toBeAttached();
      } finally {
        otherSite.server.close();
      }
    });
  }
});
