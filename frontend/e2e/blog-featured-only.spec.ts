import { spawn, type ChildProcess } from 'node:child_process';
import { createServer as createNetServer, type AddressInfo, type Server } from 'node:net';
import type http from 'node:http';
import { expect, test } from '@playwright/test';
import { ADMIN_JWT_ACCESS_DUMMY_FIXTURE } from './fixtures/admin-auth';
import { PROD_BUILD, standaloneApp } from './fixtures/build-output';
import { REVALIDATE_DUMMY_FIXTURE } from './fixtures/revalidate';
import {
  DEFAULT_FIXTURE_INTERNAL_KEY,
  FEATURED_SLUG,
  POST_SUMMARIES,
  createFixtureServer,
} from './fixtures/server';
import {
  PAGE_SIZE,
  gridCards,
  gridSlugs,
  loadMoreButton,
  openBlog,
  overlayCard,
} from './helpers/blog';

// M3-12d ① 선작성: 블로그 상단 Overlay 카드는 Featured 글이 있을 때만 나온다 (프론트 §6.2 v0.6.5).
// 규약 1(Featured 있음)·3(필터·2페이지)은 기본 prod 서버(blog-list.spec.ts)가 지킨다. 여기서는 규약 2(Featured 없음)를 본다.
// Featured 없는 상태를 만들려고 기본 픽스처·공유 서버는 건드리지 않는다(병렬 테스트·시각 회귀에 영향). 대신 이 파일이
// "Featured 글이 없는 픽스처 API"와 그것을 바라보는 prod 빌드 서버를 임시 포트로 따로 띄운다.

const FIRST_PAGE = POST_SUMMARIES.slice(0, PAGE_SIZE);
const LOOPBACK = '127.0.0.1';
const STANDALONE_SERVER = `${standaloneApp(PROD_BUILD)}/server.js`;
const READY_TIMEOUT_MS = 30_000;
const READY_POLL_MS = 250;

let apiServer: http.Server;
let webServer: ChildProcess;
let origin: string;

async function listen(server: http.Server | Server): Promise<number> {
  await new Promise<void>((resolve) => server.listen(0, LOOPBACK, resolve));
  return (server.address() as AddressInfo).port;
}

/** 임시 포트를 먼저 받아 두었다가 닫고 그 번호를 Next 서버에 준다. */
async function freePort(): Promise<number> {
  const probe = createNetServer();
  const port = await listen(probe);
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

async function waitUntilReady(url: string): Promise<void> {
  const deadline = Date.now() + READY_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const ready = await fetch(url).then(
      (response) => response.status === 200,
      () => false,
    );
    if (ready) return;
    await new Promise((resolve) => setTimeout(resolve, READY_POLL_MS));
  }
  throw new Error(`서버가 ${READY_TIMEOUT_MS}ms 안에 뜨지 않았다: ${url}`);
}

test.describe('Featured 글이 없을 때 /blog (규약 2)', () => {
  test.beforeAll(async () => {
    apiServer = createFixtureServer(DEFAULT_FIXTURE_INTERNAL_KEY, { featuredHidden: true });
    const apiPort = await listen(apiServer);
    const webPort = await freePort();
    origin = `http://${LOOPBACK}:${webPort}`;
    const env: NodeJS.ProcessEnv = {
      NODE_ENV: 'production',
      API_INTERNAL_URL: `http://${LOOPBACK}:${apiPort}`,
      INTERNAL_API_KEY: DEFAULT_FIXTURE_INTERNAL_KEY,
      REVALIDATE_SECRET: REVALIDATE_DUMMY_FIXTURE,
      JWT_ACCESS_SECRET: ADMIN_JWT_ACCESS_DUMMY_FIXTURE,
      NEXT_PUBLIC_SITE_URL: origin,
      PORT: String(webPort),
      HOSTNAME: LOOPBACK,
      JBLOG_DEV_PAGES: '',
    };
    webServer = spawn(process.execPath, [STANDALONE_SERVER], { env, stdio: 'ignore' });
    await waitUntilReady(`${origin}/blog`);
  });

  test.afterAll(async () => {
    webServer?.kill();
    await new Promise((resolve) => apiServer?.close(resolve));
  });

  test('상단 Overlay 카드가 없고 최신 글로 대신하지 않는다(빈 자리도 없다)', async ({ page }) => {
    await openBlog(page, `${origin}/blog`);

    await expect(overlayCard(page)).toHaveCount(0);
    // 격자 카드의 제목도 h2라 목록 밖만 본다
    await expect(page.locator('main h2:not(li *)')).toHaveCount(0);
  });

  test('목록은 그대로다: 첫 글을 포함한 9개가 격자에 한 번씩만 나오고 더 보기가 있다', async ({
    page,
  }) => {
    await openBlog(page, `${origin}/blog`);

    await expect(gridCards(page)).toHaveCount(PAGE_SIZE);
    expect(await gridSlugs(page)).toEqual(FIRST_PAGE.map((post) => post.slug));
    // 최신 글(목록 첫 글)이 상단 카드로 한 번 더 나오지 않는다.
    await expect(page.locator(`main a[href="/blog/${FIRST_PAGE[0]!.slug}"]`)).toHaveCount(1);
    await expect(loadMoreButton(page)).toBeVisible();
  });

  test('자바스크립트를 끄고 받은 서버 HTML에도 상단 카드가 없다', async ({ request }) => {
    const html = await (await request.get(`${origin}/blog`)).text();

    expect(html).toContain('aria-label="글 목록"');
    // 푸터에도 h2(Quick Link·Category)가 있으므로 본문(main) 안만 본다.
    const main = /<main[\s>][\s\S]*<\/main>/.exec(html)?.[0] ?? '';
    expect(main).toContain('aria-label="글 목록"');
    const outsideGrid = main.replace(/<ul aria-label="글 목록"[\s\S]*?<\/ul>/, '');
    expect(outsideGrid).not.toContain('aria-label="글 목록"');
    expect(outsideGrid).not.toMatch(/<h2[\s>]/);
  });

  test('Featured 지정이 있던 글(기본 픽스처의 Featured 글)도 상단 카드가 아니라 격자에만 나온다', async ({
    page,
  }) => {
    await openBlog(page, `${origin}/blog`);
    await expect(page.locator(`main a[href="/blog/${FEATURED_SLUG}"]`)).toHaveCount(1);
  });

  test('필터·?page=2는 이전처럼 카드가 없다(회귀)', async ({ page }) => {
    for (const path of ['/blog?category=frontend', '/blog?tag=nextjs', '/blog?page=2']) {
      await openBlog(page, `${origin}${path}`);
      await expect(overlayCard(page), path).toHaveCount(0);
    }
  });
});
