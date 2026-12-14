import { expect, test } from '@playwright/test';
import { loginAsTestAdmin, ME_PATH, resetFullstackData, runBackendJobs, SEED } from './helpers';

// 풀스택 환경 스모크 (M3-E 규약 6). 완료 기준 시나리오(편집·발행·캐시)는 M3-13이 쓴다.
// 프론트 빌드 때 DB가 비어 있었을 수 있으므로, 시드가 요청 시점에 보이는지를 확인한다.

// 모든 테스트가 DB 하나를 공유하고 reset 이 세션까지 지운다. 병렬로 돌면 서로의 데이터를 지우므로 파일 안에서 직렬로 돌린다.
// 파일이 여럿이 되면 워커 수도 1이어야 한다(설정은 DevOps 소유 — 인계 노트 참고).
test.describe.configure({ mode: 'serial' });

const OK = 200;
const UNAUTHORIZED = 401;

test.beforeEach(async ({ request }) => {
  await resetFullstackData(request);
});

test.describe('reset 후 공개 화면', () => {
  test('/blog 에 시드 발행 글 제목이 보이고 초안은 보이지 않는다', async ({ page }) => {
    await page.goto('/blog');

    await expect(page.getByText(SEED.publishedFirst.title).first()).toBeVisible();
    await expect(page.getByText(SEED.publishedSecond.title).first()).toBeVisible();
    await expect(page.getByText(SEED.draft.title)).toHaveCount(0);
  });
});

test.describe('테스트 로그인', () => {
  test('test-auth 세션 쿠키로 프록시 경유 GET /api/auth/me 는 200 이다', async ({ request }) => {
    await loginAsTestAdmin(request);

    const response = await request.get(ME_PATH);

    expect(response.status()).toBe(OK);
  });

  test('세션 없이 GET /api/auth/me 는 401 이다', async ({ request }) => {
    const response = await request.get(ME_PATH);

    expect(response.status()).toBe(UNAUTHORIZED);
  });

  test('reset 은 이전 세션을 무효로 만든다', async ({ request }) => {
    await loginAsTestAdmin(request);
    expect((await request.get(ME_PATH)).status()).toBe(OK);

    await resetFullstackData(request);

    expect((await request.get(ME_PATH)).status()).toBe(UNAUTHORIZED);
  });
});

test.describe('jobs/run', () => {
  test('{ scheduled, processed } 숫자 두 필드를 돌려준다', async ({ request }) => {
    const result = await runBackendJobs(request);

    expect(Object.keys(result).sort()).toEqual(['processed', 'scheduled']);
    expect(typeof result.scheduled).toBe('number');
    expect(typeof result.processed).toBe('number');
  });
});
