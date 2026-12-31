import { expect, test, type Page } from '@playwright/test';
import * as simpleIcons from 'simple-icons';
import { signIn } from './helpers/admin';
import {
  FIXED_PROJECT_TECH_STACKS,
  FIXED_TECH_STACKS,
  mockTechStackApi,
} from './helpers/tech-stacks-mock';

// M4-08a ① 선작성: simple-icons 전체(약 3,400개)가 브라우저로 가지 않는다 (지시서 규약 14, 하지 말 것). admin-public-bundle.spec.ts와 같은 방식이다.
// 로고 검색·조회는 서버 액션이라 아이콘 경로는 응답(fetch)으로만 오고 스크립트에는 없어야 한다.
// 관리자 기술스택 화면(창 열기·검색까지 한 뒤)과 공개 화면이 받은 모든 스크립트 본문에서, 쓰지 않는 아이콘의 path 앞부분을 찾는다.
// 대조군: 검색한 로고(react)는 실제로 화면에 그려진다(= 아이콘 데이터는 다른 길로 오고 있다).

const SAMPLE_STEP = 25;
// 화면·시험이 쓰는 로고. 서버 응답으로 오는 것이라 스크립트에는 없어도 되고 있어도 이 검사의 대상이 아니다.
const EXPECTED_SLUGS = new Set([
  'typescript',
  'react',
  'nodedotjs',
  'docker',
  'springboot',
  'postgresql',
  'github',
  'instagram',
  'x',
  'youtube',
]);
const PATH_PREFIX_LENGTH = 60;
const PUBLIC_PATHS = ['/', '/blog', '/about'];

type LibraryIcon = { slug: string; path: string };
const icons = (Object.values(simpleIcons) as LibraryIcon[]).filter(
  (icon) => typeof icon.slug === 'string' && typeof icon.path === 'string',
);
const sampled = icons.filter(
  (icon, index) => index % SAMPLE_STEP === 0 && !EXPECTED_SLUGS.has(icon.slug),
);

function collectScripts(page: Page): () => Promise<Array<{ url: string; body: string }>> {
  const pending: Array<Promise<{ url: string; body: string }>> = [];
  page.on('response', (response) => {
    if (response.request().resourceType() !== 'script') return;
    pending.push(response.text().then((body) => ({ url: response.url(), body })));
  });
  return () => Promise.all(pending);
}

async function leakedSlugs(loaded: Array<{ body: string }>): Promise<string[]> {
  const code = loaded.map(({ body }) => body).join('\n');
  return sampled
    .filter((icon) => code.includes(icon.path.slice(0, PATH_PREFIX_LENGTH)))
    .map((icon) => icon.slug);
}

test('시험 전제: 라이브러리에 아이콘이 충분하고 표본이 있다', () => {
  expect(icons.length).toBeGreaterThan(1000);
  expect(sampled.length).toBeGreaterThan(50);
});

// M4-09c: 두 화면(About·프로젝트) 모두 같은 로고 검색 화면 부품을 쓴다. 둘 다 같은 방식으로 본다.
for (const [path, heading] of [
  ['/admin/tech-stacks/about', 'About 기술스택'],
  ['/admin/tech-stacks/project', '프로젝트 기술스택'],
] as const) {
  test(`관리자 ${heading} 화면(${path}, 창·검색 사용 후)이 받은 스크립트에 simple-icons 경로가 없다`, async ({
    page,
    context,
    baseURL,
  }) => {
    await signIn(context, baseURL!);
    await mockTechStackApi(page, {
      ABOUT: [...FIXED_TECH_STACKS],
      PROJECT: [...FIXED_PROJECT_TECH_STACKS],
    });
    const scripts = collectScripts(page);

    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
    await page.getByRole('button', { name: '새 기술' }).click();
    const dialog = page.getByRole('dialog', { name: '새 기술' });
    await dialog.getByLabel('아이콘 키').fill('react');
    const result = dialog
      .getByRole('group', { name: '로고 검색 결과' })
      .getByRole('button', { name: 'React 로고 선택', exact: true });
    await expect(result).toBeVisible();
    await expect(result.locator('svg path')).toHaveAttribute('d', /.+/);
    await page.waitForLoadState('networkidle');

    const loaded = await scripts();
    expect(loaded.length, '받은 스크립트 수').toBeGreaterThan(0);
    expect(await leakedSlugs(loaded)).toEqual([]);
  });
}

for (const path of PUBLIC_PATHS) {
  test(`공개 화면 ${path} 이 받은 스크립트에 simple-icons 경로가 없다`, async ({ page }) => {
    const scripts = collectScripts(page);

    await page.goto(path);
    await page.waitForLoadState('networkidle');

    const loaded = await scripts();
    expect(loaded.length, '받은 스크립트 수').toBeGreaterThan(0);
    expect(await leakedSlugs(loaded)).toEqual([]);
  });
}
