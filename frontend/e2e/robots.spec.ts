import { expect, test } from '@playwright/test';

// FEAT-209 선작성: GET /robots.txt (prod 프로젝트, 픽스처 API).
// 이 파일은 e2e 루트에 있어 playwright.config.ts의 prod 프로젝트만 실행한다(components·visual 등은 testDir이 다르다).
// baseURL = 프록시 주소 = e2e 서버의 NEXT_PUBLIC_SITE_URL(playwright.config.ts의 envOf)이라 sitemap 기대값도 baseURL로 만든다.

const OK = 200;
const SITE_FALLBACK = 'http://localhost:3200';

test.describe('/robots.txt (브라우저 주소)', () => {
  test('200 이고 text/plain 이다', async ({ request }) => {
    const response = await request.get('/robots.txt');

    expect(response.status()).toBe(OK);
    expect(response.headers()['content-type']).toContain('text/plain');
  });

  test('User-Agent: *, Allow: /, Disallow: /admin 줄을 담는다', async ({ request }) => {
    const text = await (await request.get('/robots.txt')).text();

    expect(text).toMatch(/^User-Agent: \*$/m);
    expect(text).toMatch(/^Allow: \/$/m);
    expect(text).toMatch(/^Disallow: \/admin$/m);
  });

  test('Sitemap 줄은 사이트 주소(NEXT_PUBLIC_SITE_URL)의 /sitemap.xml 이다', async ({
    request,
    baseURL,
  }) => {
    const text = await (await request.get('/robots.txt')).text();

    const expected = new URL('/sitemap.xml', baseURL ?? SITE_FALLBACK).toString();
    expect(text).toMatch(
      new RegExp(`^Sitemap: ${expected.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'm'),
    );
  });

  test('Sitemap 줄이 가리키는 주소가 실제 sitemap 으로 이어진다', async ({ request, baseURL }) => {
    const text = await (await request.get('/robots.txt')).text();
    const line = text.split('\n').find((row) => row.startsWith('Sitemap: '));

    expect(line).toBeDefined();
    const sitemapPath = new URL((line ?? '').replace('Sitemap: ', '')).pathname;
    expect((await request.get(sitemapPath)).status()).toBe(OK);
    expect(baseURL).toBeDefined();
  });
});
