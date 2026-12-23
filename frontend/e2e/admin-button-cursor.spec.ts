import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test';
import {
  ACCESS_COOKIE,
  ADMIN_JWT_ACCESS_DUMMY_FIXTURE,
  accessClaims,
  signAccessJwt,
} from './fixtures/admin-auth';
import { ADMIN_SEED_PATH } from './fixtures/server';
import { FIXTURE_API_ORIGIN } from './helpers/post';

// FIX-222 ① 선작성: 버튼 손가락 커서 (지시서 규약 1). 비시각 prod 프로젝트(스크린샷 없음).
// Tailwind v4 preflight가 button의 cursor를 default로 두므로, 전역 규칙이 없으면 pointer가 아니다.

const MOBILE = { width: 390, height: 844 };

async function signIn(context: BrowserContext, baseURL: string): Promise<void> {
  const token = signAccessJwt(accessClaims(), ADMIN_JWT_ACCESS_DUMMY_FIXTURE);
  await context.addCookies([
    { name: ACCESS_COOKIE, value: token, url: baseURL, httpOnly: true, sameSite: 'Lax' },
  ]);
}

const cursorOf = (locator: Locator) =>
  locator.evaluate((element) => getComputedStyle(element).cursor);

/** 같은 전역 규칙이 비활성에 적용되지 않는지 보려고, 화면에 비활성 요소를 직접 붙여 읽는다. */
async function cursorOfInjected(page: Page, markup: string): Promise<string> {
  return page.evaluate((html) => {
    const holder = document.createElement('div');
    holder.innerHTML = html;
    document.body.appendChild(holder);
    const cursor = getComputedStyle(holder.firstElementChild as Element).cursor;
    holder.remove();
    return cursor;
  }, markup);
}

test.describe('버튼 손가락 커서', () => {
  test('관리자 글 편집 화면의 [임시저장]·[발행] 버튼 커서는 pointer다', async ({
    page,
    context,
    request,
    baseURL,
  }) => {
    await signIn(context, baseURL!);
    const seeded = await request.post(`${FIXTURE_API_ORIGIN}${ADMIN_SEED_PATH}`, {
      data: { state: 'DRAFT', withDraft: false },
    });
    expect(seeded.status(), '시험 글 만들기').toBe(201);
    const { post } = (await seeded.json()) as { post: { id: number } };

    await page.goto(`/admin/posts/${post.id}`);
    await expect(page.locator('.cm-content')).toBeVisible();

    expect(await cursorOf(page.getByRole('button', { name: '임시저장' }))).toBe('pointer');
    expect(await cursorOf(page.getByRole('button', { name: '발행', exact: true }))).toBe('pointer');
  });

  test('비활성 버튼(disabled, aria-disabled)은 pointer가 아니다', async ({ page }) => {
    await page.goto('/');

    expect(await cursorOfInjected(page, '<button disabled>x</button>')).not.toBe('pointer');
    expect(await cursorOfInjected(page, '<button aria-disabled="true">x</button>')).not.toBe(
      'pointer',
    );
    expect(
      await cursorOfInjected(page, '<div role="button" aria-disabled="true">x</div>'),
    ).not.toBe('pointer');
  });

  test('사용 가능한 button과 [role="button"]은 pointer다', async ({ page }) => {
    await page.goto('/');

    expect(await cursorOfInjected(page, '<button>x</button>')).toBe('pointer');
    expect(await cursorOfInjected(page, '<div role="button" tabindex="0">x</div>')).toBe('pointer');
  });

  test('공개 화면의 실제 버튼(검색 열기)도 pointer다', async ({ page }) => {
    await page.setViewportSize(MOBILE);
    await page.goto('/');

    const search = page.getByRole('banner').getByRole('button', { name: '검색 열기' });
    await expect(search).toBeVisible();
    expect(await cursorOf(search)).toBe('pointer');
  });
});
