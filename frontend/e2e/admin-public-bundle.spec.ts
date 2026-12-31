import { expect, test, type Page } from '@playwright/test';
import {
  ACCESS_COOKIE,
  ADMIN_JWT_ACCESS_DUMMY_FIXTURE,
  accessClaims,
  signAccessJwt,
} from './fixtures/admin-auth';
import { EXCERPT_ONLY_QUERY, FEATURED_SLUG } from './fixtures/server';
import { signIn } from './helpers/admin';
import { FIXED_PROJECT_DETAIL, FIXED_PROJECTS, mockProjectApi } from './helpers/projects-mock';
import { FIXED_PROJECT_TECH_STACKS, mockTechStackApi } from './helpers/tech-stacks-mock';

// M3-10 ④ 독립 검증: 공개 화면이 실제로 받는 스크립트에 관리자 코드가 섞이지 않는다(지시서 규약 8, 개요 §6-b).
// 공개 Load More도 @/lib/api/client를 가져가므로, adminApi는 첫 호출 때만 관리자 청크를 불러와야 한다(인계 노트 ③).
// 표지 문자열은 압축해도 남는 문자열 상수다. 서명 값(더미)은 어떤 화면에도 없어야 한다.

const PUBLIC_PATHS = [
  '/',
  '/blog',
  // M4-10b: 관리자 프로젝트 화면이 생겨도 공개 프로젝트 목록은 관리자 코드를 받지 않는다.
  '/projects',
  `/blog/${FEATURED_SLUG}`,
  `/search?q=${encodeURIComponent(EXCERPT_ONLY_QUERY)}`,
  '/no-such-page-m310',
];

// M3-11: 에디터(CodeMirror)와 글 관리 화면 코드는 /admin에서만 동적 import 한다(프론트 §9, 규약 11).
// CodeMirror의 DOM 클래스 이름과 관리자 글 API 경로는 압축해도 남는 문자열이다. 대조군(관리자 에디터)이 실제로 받는지 확인한다.
const CODEMIRROR_MARKERS = ['cm-content', 'cm-editor'];
const EDITOR_MARKERS = [...CODEMIRROR_MARKERS, '/api/admin/posts'];

const ADMIN_ONLY_MARKERS = [
  // refresh 조정의 Web Locks 이름·BroadcastChannel 이름(규약 7)
  'jb-auth-refresh',
  // 관리자 전용 엔드포인트
  '/api/auth/refresh',
  '/api/admin/security',
  '/api/admin/projects',
  // TanStack Query가 Provider 없이 쓰일 때의 오류 문구(라이브러리 본문이 들어오면 남는다)
  'No QueryClient set',
  ...EDITOR_MARKERS,
  // 미리보기 서버 액션의 이름. 공개 화면 스크립트에 서버 액션 참조가 없어야 한다(M3-11 규약 12).
  // 운영 빌드가 참조에 이름을 남기는지는 보장되지 않아 대조군에서는 확인하지 않는다(없음 확인만 한다).
  'renderPreview',
];

/** 페이지가 받은 모든 스크립트 본문을 모은다(동적으로 불러온 청크 포함). */
function collectScripts(page: Page): () => Promise<Array<{ url: string; body: string }>> {
  const pending: Array<Promise<{ url: string; body: string }>> = [];
  page.on('response', (response) => {
    if (response.request().resourceType() !== 'script') return;
    pending.push(response.text().then((body) => ({ url: response.url(), body })));
  });
  return () => Promise.all(pending);
}

for (const path of PUBLIC_PATHS) {
  test(`공개 화면 ${path} 의 스크립트에 관리자 코드·TanStack Query·서명 값이 없다`, async ({
    page,
  }) => {
    const scripts = collectScripts(page);

    await page.goto(path);
    await page.waitForLoadState('networkidle');

    const loaded = await scripts();
    expect(loaded.length, '받은 스크립트 수').toBeGreaterThan(0);
    for (const marker of [...ADMIN_ONLY_MARKERS, ADMIN_JWT_ACCESS_DUMMY_FIXTURE]) {
      const offenders = loaded.filter(({ body }) => body.includes(marker)).map(({ url }) => url);
      expect(offenders, `"${marker}"가 든 스크립트`).toEqual([]);
    }
    expect(await page.content()).not.toContain(ADMIN_JWT_ACCESS_DUMMY_FIXTURE);
  });
}

test('관리자 화면은 실제로 관리자 청크를 받는다(위 검사가 표지를 놓치지 않음을 보인다)', async ({
  page,
}) => {
  const scripts = collectScripts(page);

  await page.goto('/admin/login');
  await page.waitForLoadState('networkidle');

  const bodies = (await scripts()).map(({ body }) => body).join('\n');
  expect(bodies).toContain('/api/auth/refresh');
  expect(bodies).toContain('No QueryClient set');
});

test('관리자 에디터 화면은 실제로 CodeMirror·글 관리 청크를 받는다(M3-11, 위 검사가 표지를 놓치지 않음을 보인다)', async ({
  page,
  context,
  baseURL,
}) => {
  await context.addCookies([
    {
      name: ACCESS_COOKIE,
      value: signAccessJwt(accessClaims(), ADMIN_JWT_ACCESS_DUMMY_FIXTURE),
      url: baseURL!,
      httpOnly: true,
      sameSite: 'Lax',
    },
  ]);
  const scripts = collectScripts(page);

  await page.goto('/admin/posts/new');
  await expect(page.locator('.cm-content')).toBeVisible();
  await page.waitForLoadState('networkidle');

  const bodies = (await scripts()).map(({ body }) => body).join('\n');
  for (const marker of EDITOR_MARKERS) expect(bodies, marker).toContain(marker);
});

// M4-10b 규약 28: 프로젝트 편집 화면은 동적으로 불러온다. 목록만 열면 CodeMirror 청크를 받지 않는다.
test('관리자 프로젝트 목록 화면은 CodeMirror 청크를 받지 않는다', async ({
  page,
  context,
  baseURL,
}) => {
  await signIn(context, baseURL!);
  await mockProjectApi(page);
  const scripts = collectScripts(page);

  await page.goto('/admin/projects');
  await expect(page.getByRole('list', { name: '프로젝트 목록' }).getByRole('listitem')).toHaveCount(
    FIXED_PROJECTS.length,
  );
  await page.waitForLoadState('networkidle');

  const loaded = await scripts();
  expect(loaded.length, '받은 스크립트 수').toBeGreaterThan(0);
  for (const marker of CODEMIRROR_MARKERS) {
    const offenders = loaded.filter(({ body }) => body.includes(marker)).map(({ url }) => url);
    expect(offenders, `"${marker}"가 든 스크립트`).toEqual([]);
  }
});

test('관리자 프로젝트 편집 화면은 실제로 CodeMirror 청크를 받는다(위 검사의 대조군)', async ({
  page,
  context,
  baseURL,
}) => {
  await signIn(context, baseURL!);
  await mockProjectApi(page);
  await mockTechStackApi(page, { PROJECT: FIXED_PROJECT_TECH_STACKS });
  const scripts = collectScripts(page);

  await page.goto(`/admin/projects/${FIXED_PROJECT_DETAIL.id}`);
  await expect(page.locator('.cm-content')).toBeVisible();
  await page.waitForLoadState('networkidle');

  const bodies = (await scripts()).map(({ body }) => body).join('\n');
  for (const marker of [...CODEMIRROR_MARKERS, '/api/admin/projects']) {
    expect(bodies, marker).toContain(marker);
  }
});
