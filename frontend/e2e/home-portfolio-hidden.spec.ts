import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import * as simpleIcons from 'simple-icons';
import { buildOutput, PROD_BUILD } from './fixtures/build-output';

// M4-05c ① 선작성(prod 프로젝트): 개발용 /dev/home-portfolio가 운영 빌드에 없고(dev-pages-hidden.spec.ts와 같은 방식),
// 브라우저 청크에는 쓰지 않는 simple-icons 경로가 들어가지 않는다(규약 12: 아이콘 대조는 서버에서만).
// 페이지 약속: /dev/home-portfolio는 예시를 감싸는 요소에 data-testid="home-portfolio-preview"를 둔다.

const DEV_PAGE_PATH = '/dev/home-portfolio';
const DEV_MARKER = 'home-portfolio-preview'; // 운영 산출물에 있으면 개발용 페이지 코드가 새어 든 것이다.
const PROD_DIST_DIR = buildOutput(PROD_BUILD); // components 빌드는 보지 않는다.
const BUILD_OUTPUT_DIRS = ['static', 'server'];
const BROWSER_CHUNK_DIR = path.join('static', 'chunks');
// 사이트가 브라우저에서 쓰는 아이콘(components/ui/Icon.tsx의 SIMPLE_ICONS). 이 밖의 아이콘 경로는 브라우저 청크에 있으면 안 된다.
const BROWSER_USED_SLUGS = new Set(['github', 'instagram', 'x', 'youtube']);
// 라이브러리 전체를 매번 훑으면 오래 걸리므로 일정 간격으로 표본을 뽑고, 기술 스택에 흔한 이름은 반드시 넣는다.
const SAMPLE_STEP = 40;
const ALWAYS_CHECKED_SLUGS = [
  'typescript',
  'nextdotjs',
  'react',
  'postgresql',
  'docker',
  'nestjs',
  'prisma',
];

function filesUnder(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return (fs.readdirSync(dir, { recursive: true }) as string[])
    .map((relative) => path.join(dir, relative))
    .filter((file) => fs.statSync(file).isFile());
}

test('운영 빌드에서 /dev/home-portfolio는 404이다', async ({ request, page }) => {
  const response = await request.get(DEV_PAGE_PATH);
  expect(response.status()).toBe(404);

  const browserResponse = await page.goto(DEV_PAGE_PATH);
  expect(browserResponse?.status()).toBe(404);
});

test('운영 빌드에서 ?case=minimal도 404이다', async ({ request }) => {
  const response = await request.get(`${DEV_PAGE_PATH}?case=minimal`);

  expect(response.status()).toBe(404);
});

test(`운영 빌드 산출물(클라이언트 청크·서버 번들)에 dev 페이지 코드 문자열 ${DEV_MARKER}이 없다`, () => {
  const files = BUILD_OUTPUT_DIRS.flatMap((dir) => filesUnder(path.resolve(PROD_DIST_DIR, dir)));
  // 산출물이 비어 있어 "없음"이 우연히 통과하는 것을 막는다.
  expect(files.length, '검사할 빌드 산출물이 없다').toBeGreaterThan(0);

  const leaked = files
    .filter((file) => /\.(js|html|rsc|json|txt)$/.test(file))
    .filter((file) => fs.readFileSync(file, 'utf8').includes(DEV_MARKER));
  expect(leaked).toEqual([]);
});

test('브라우저 청크에 쓰지 않는 simple-icons 경로가 없다 (아이콘 대조는 서버에서만)', () => {
  const chunks = filesUnder(path.resolve(PROD_DIST_DIR, BROWSER_CHUNK_DIR)).filter((file) =>
    file.endsWith('.js'),
  );
  expect(chunks.length, '검사할 브라우저 청크가 없다').toBeGreaterThan(0);
  const browserCode = chunks.map((file) => fs.readFileSync(file, 'utf8')).join('\n');

  type LibraryIcon = { slug: string; path: string };
  const icons = (Object.values(simpleIcons) as LibraryIcon[]).filter(
    (icon) => typeof icon.slug === 'string' && typeof icon.path === 'string',
  );
  expect(icons.length, 'simple-icons 아이콘 목록').toBeGreaterThan(1000);
  const unused = icons.filter((icon) => !BROWSER_USED_SLUGS.has(icon.slug));
  const sampled = unused.filter(
    (icon, index) => index % SAMPLE_STEP === 0 || ALWAYS_CHECKED_SLUGS.includes(icon.slug),
  );

  const leaked = sampled.filter((icon) => browserCode.includes(icon.path)).map((icon) => icon.slug);
  expect(leaked).toEqual([]);
});
