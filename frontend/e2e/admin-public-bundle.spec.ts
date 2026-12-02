import { expect, test, type Page } from '@playwright/test';
import { ADMIN_JWT_ACCESS_DUMMY_FIXTURE } from './fixtures/admin-auth';
import { EXCERPT_ONLY_QUERY, FEATURED_SLUG } from './fixtures/server';

// M3-10 ④ 독립 검증: 공개 화면이 실제로 받는 스크립트에 관리자 코드가 섞이지 않는다(지시서 규약 8, 개요 §6-b).
// 공개 Load More도 @/lib/api/client를 가져가므로, adminApi는 첫 호출 때만 관리자 청크를 불러와야 한다(인계 노트 ③).
// 표지 문자열은 압축해도 남는 문자열 상수다. 서명 값(더미)은 어떤 화면에도 없어야 한다.

const PUBLIC_PATHS = [
  '/',
  '/blog',
  `/blog/${FEATURED_SLUG}`,
  `/search?q=${encodeURIComponent(EXCERPT_ONLY_QUERY)}`,
  '/no-such-page-m310',
];

const ADMIN_ONLY_MARKERS = [
  // refresh 조정의 Web Locks 이름·BroadcastChannel 이름(규약 7)
  'jb-auth-refresh',
  // 관리자 전용 엔드포인트
  '/api/auth/refresh',
  '/api/admin/security',
  // TanStack Query가 Provider 없이 쓰일 때의 오류 문구(라이브러리 본문이 들어오면 남는다)
  'No QueryClient set',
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
