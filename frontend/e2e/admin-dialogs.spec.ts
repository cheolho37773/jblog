import AxeBuilder from '@axe-core/playwright';
import {
  expect,
  test,
  type APIRequestContext,
  type BrowserContext,
  type Locator,
  type Page,
} from '@playwright/test';
import { randomUUID } from 'node:crypto';
import {
  ACCESS_COOKIE,
  ADMIN_JWT_ACCESS_DUMMY_FIXTURE,
  accessClaims,
  signAccessJwt,
} from './fixtures/admin-auth';
import { ADMIN_REVALIDATE_SEED_PATH, ADMIN_SEED_PATH } from './fixtures/server';
import { signIn } from './helpers/admin';
import {
  expectButtonLook,
  expectDialogLook,
  type DialogLookSpec,
} from './helpers/admin-dialog-look';
import { rectOf } from './helpers/admin-table-layout';
import { FIXED_CATEGORIES, mockCategoryApi } from './helpers/categories-mock';
import { FIXED_EXPERIENCES, mockExperienceApi } from './helpers/experiences-mock';
import { makeMediaItems, mockMediaApi } from './helpers/admin-focus';
import { mockMediaList } from './helpers/media-library';
import { FIXTURE_API_ORIGIN } from './helpers/post';
import { FIXED_TECH_STACKS, mockTechStackApi } from './helpers/tech-stacks-mock';
import { freezeColorTransitions, pinTheme, THEMES, type Theme } from './helpers/theme';

// M4-U9b ① 선작성: 관리자 대화상자의 새 모양 (지시서 규약 1~7). prod 프로젝트.
// 창을 하나씩 열어 버튼(AdminButton: 높이 44 이상·radius 8, 확정 primary·취소 text·그 밖 secondary), 입력칸(ADMIN_INPUT_CLASS 모양),
// 이미지 선택 창의 닫기 아이콘 버튼, 캐시 갱신 실패 배너의 재시도, 미디어 상세 창의 이전·다음 세로 가운데, 375 넘침, axe(두 테마)를 본다.
// 가정(지시서에 숫자가 없어 정한 것)은 지시서 "① 테스트 선작성" 기록의 번호를 따른다.
// 가정 A1: 확정 버튼이 둘 이상인 충돌 확인창은 "서버 버전 불러오기"를 primary, "내 버전 적용"·"나중에"를 secondary로 본다.
// 가정 A2: 미디어 상세 창의 "이미지 칸"은 이전 버튼 바로 다음 형제(DOM 순서: 이전 → 이미지 칸 → 다음)다.

const BLOCKING_IMPACTS = ['serious', 'critical'];
const NARROW = { width: 375, height: 800 };
/** 좁은 화면에서 창 양옆에 남는 여백. */
const NARROW_GAP = 16;
const WIDE = { width: 1440, height: 900 };
const CENTER_TOLERANCE = 1;
const CSRF = { 'X-Requested-With': 'jblog' } as const;

interface Ctx {
  page: Page;
  context: BrowserContext;
  request: APIRequestContext;
  baseURL: string;
}

interface DialogCase {
  name: string;
  look: DialogLookSpec;
  /** 창을 열어 돌려준다. */
  open: (ctx: Ctx) => Promise<Locator>;
}

const dialogNamed = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true });

async function seedPost(
  request: APIRequestContext,
  state: 'DRAFT' | 'PUBLISHED',
  options: { withDraft?: boolean } = {},
) {
  const response = await request.post(`${FIXTURE_API_ORIGIN}${ADMIN_SEED_PATH}`, {
    data: { state, withDraft: options.withDraft ?? false },
  });
  expect(response.status(), '시험 글 만들기').toBe(201);
  return (await response.json()) as {
    post: { id: number; slug: string; title: string; version: number };
  };
}

async function openEditor(page: Page, id: number) {
  await page.goto(`/admin/posts/${id}`);
  await expect(page.locator('.cm-content')).toBeVisible();
}

// ---------- 창 열기 ----------

async function openCategoryForm({ page }: Ctx) {
  await mockCategoryApi(page, FIXED_CATEGORIES);
  await page.goto('/admin/categories');
  await page.getByRole('button', { name: '새 카테고리' }).click();
  return dialogNamed(page, '새 카테고리');
}

async function openCategoryDelete(page: Page, choice: '다른 카테고리로 이동' | '글까지 삭제') {
  await mockCategoryApi(page, FIXED_CATEGORIES);
  await page.goto('/admin/categories');
  await page.getByRole('button', { name: `${FIXED_CATEGORIES[0]!.name} 삭제` }).click();
  const dialog = dialogNamed(page, '카테고리 삭제');
  await dialog.getByRole('radio', { name: choice }).check();
  return dialog;
}

async function openCategoryConfirm({ page }: Ctx) {
  await mockCategoryApi(page, FIXED_CATEGORIES);
  await page.goto('/admin/categories');
  await page.getByRole('button', { name: '빈 분류 삭제' }).click();
  return dialogNamed(page, '카테고리를 삭제할까요?');
}

async function openExperienceForm({ page }: Ctx) {
  await mockExperienceApi(page, FIXED_EXPERIENCES);
  await page.goto('/admin/experiences');
  await page.getByRole('button', { name: '새 경력' }).click();
  return dialogNamed(page, '새 경력');
}

async function openTechStackForm({ page }: Ctx) {
  await mockTechStackApi(page, { ABOUT: FIXED_TECH_STACKS });
  await page.goto('/admin/tech-stacks/about');
  await page.getByRole('button', { name: '새 기술' }).click();
  return dialogNamed(page, '새 기술');
}

async function openImagePicker({ page }: Ctx) {
  await mockExperienceApi(page, FIXED_EXPERIENCES);
  await mockMediaApi(page, makeMediaItems(30));
  await page.goto('/admin/experiences');
  await page.getByRole('button', { name: '새 경력' }).click();
  await page
    .getByRole('group', { name: '로고' })
    .getByRole('button', { name: '이미지 선택', exact: true })
    .click();
  return dialogNamed(page, '이미지 선택');
}

async function openImagePickerUploaded(ctx: Ctx) {
  const dialog = await openImagePicker(ctx);
  await dialog.getByRole('tab', { name: '업로드한 이미지' }).click();
  await expect(dialog.getByRole('button', { name: '이전', exact: true })).toBeVisible();
  await expect(dialog.getByText('1 / 2')).toBeVisible();
  return dialog;
}

async function openSlugDialog({ page, request }: Ctx) {
  const seeded = await seedPost(request, 'PUBLISHED');
  await openEditor(page, seeded.post.id);
  await page.getByRole('button', { name: '주소 변경' }).click();
  return dialogNamed(page, '주소 변경');
}

/** 이미 쓰인 주소로 바꾸려다 거부당해 "추천 주소" 버튼이 보이는 상태. */
async function openSlugDialogWithSuggestions(ctx: Ctx) {
  const other = await seedPost(ctx.request, 'PUBLISHED');
  const dialog = await openSlugDialog(ctx);
  await dialog.getByRole('textbox', { name: '새 주소' }).fill(other.post.slug);
  await dialog.getByRole('button', { name: '변경', exact: true }).click();
  await expect(
    dialog.getByRole('button', { name: `${other.post.slug}-2`, exact: true }),
  ).toBeVisible();
  return dialog;
}

async function openPublishDialog({ page, request }: Ctx) {
  const seeded = await seedPost(request, 'DRAFT');
  await openEditor(page, seeded.post.id);
  await page.getByRole('button', { name: '발행', exact: true }).click();
  const dialog = dialogNamed(page, '글을 발행할까요?');
  await dialog.getByRole('radio', { name: '예약' }).check();
  await expect(dialog.getByLabel('예약 시각')).toBeVisible();
  return dialog;
}

/** 다른 탭이 먼저 저장해 저장 충돌 확인창이 열린 상태(실제 흐름). */
async function openConflictDialog({ page, context, request }: Ctx) {
  const seeded = await seedPost(request, 'DRAFT');
  const id = seeded.post.id;
  await openEditor(page, id);
  const other = await context.newPage();
  await openEditor(other, id);
  await other.getByRole('textbox', { name: '제목', exact: true }).fill('탭 B가 먼저 저장한 제목');
  const saved = other.waitForResponse(
    (response) =>
      ['PATCH', 'PUT'].includes(response.request().method()) &&
      new URL(response.url()).pathname.startsWith(`/api/admin/posts/${id}`) &&
      response.status() === 200,
  );
  await other.getByRole('button', { name: '임시저장' }).click();
  await saved;
  await other.close();
  await page.getByRole('textbox', { name: '제목', exact: true }).fill('탭 A의 제목');
  await page.getByRole('button', { name: '임시저장' }).click();
  return dialogNamed(page, '다른 곳에서 먼저 저장했습니다');
}

/** 작업본이 있는 발행 글의 공개본이 바뀐 뒤 "수정사항 발행"을 눌러 강제 발행 확인창이 열린 상태. */
async function openForcePublishDialog({ page, context, request, baseURL }: Ctx) {
  const seeded = await seedPost(request, 'PUBLISHED', { withDraft: true });
  const id = seeded.post.id;
  await openEditor(page, id);
  const changed = await context.request.patch(`${baseURL}/api/admin/posts/${id}/featured`, {
    headers: CSRF,
    data: { expectedVersion: seeded.post.version, isFeatured: true },
  });
  expect(changed.status(), '공개본 변경(featured)').toBe(200);
  await page.getByRole('button', { name: '수정사항 발행' }).click();
  const confirm = page.getByRole('dialog').getByRole('button', { name: '확인', exact: true });
  await confirm.click({ timeout: 1_500 }).catch(() => undefined);
  return dialogNamed(page, '공개본이 바뀌었습니다');
}

const CONFIRM_LOOK: DialogLookSpec = { buttons: { 취소: 'text', 확인: 'primary' } };

const CASES: DialogCase[] = [
  {
    name: '새 카테고리 창(CategoryFormDialog)',
    look: { buttons: { 취소: 'text', 저장: 'primary' }, expectsFields: true },
    open: openCategoryForm,
  },
  {
    name: '카테고리 삭제 창: 다른 카테고리로 이동(CategoryDeleteDialog, 선택 칸)',
    look: { buttons: { 취소: 'text', 삭제: 'primary' }, expectsFields: true },
    open: ({ page }) => openCategoryDelete(page, '다른 카테고리로 이동'),
  },
  {
    name: '카테고리 삭제 창: 글까지 삭제(CategoryDeleteDialog, 이름 입력칸)',
    look: { buttons: { 취소: 'text', 삭제: 'primary' }, expectsFields: true },
    open: ({ page }) => openCategoryDelete(page, '글까지 삭제'),
  },
  { name: '카테고리 삭제 확인창(ConfirmDialog)', look: CONFIRM_LOOK, open: openCategoryConfirm },
  {
    name: '새 경력 창(ExperienceFormDialog)',
    look: {
      buttons: { 취소: 'text', 저장: 'primary', '이미지 선택': 'secondary' },
      expectsFields: true,
    },
    open: openExperienceForm,
  },
  {
    name: '새 기술 창(TechStackFormDialog·LogoSearchField)',
    look: { buttons: { 취소: 'text', 저장: 'primary' }, expectsFields: true },
    open: openTechStackForm,
  },
  {
    name: '이미지 선택 창: 내 컴퓨터에서(ImagePickerDialog)',
    look: { buttons: { '파일 선택': 'secondary', 닫기: 'icon' } },
    open: openImagePicker,
  },
  {
    name: '이미지 선택 창: 업로드한 이미지(쪽 이동)',
    look: { buttons: { 이전: 'secondary', 다음: 'secondary', 닫기: 'icon' } },
    open: openImagePickerUploaded,
  },
  {
    name: '주소 변경 창(FormDialog·SlugChangeDialog)',
    look: { buttons: { 취소: 'text', 변경: 'primary' }, expectsFields: true },
    open: openSlugDialog,
  },
  {
    name: '주소 변경 창: 추천 주소',
    look: { buttons: { 취소: 'text', 변경: 'primary' }, expectsFields: true },
    open: openSlugDialogWithSuggestions,
  },
  {
    name: '발행 창: 예약 시각(PublishDialog)',
    look: { buttons: { 취소: 'text', 확인: 'primary' }, expectsFields: true },
    open: openPublishDialog,
  },
  {
    name: '저장 충돌 확인창(ConflictDialog)',
    look: {
      buttons: {
        '서버 버전 불러오기': 'primary',
        '내 버전 적용': 'secondary',
        나중에: 'secondary',
      },
    },
    open: openConflictDialog,
  },
  {
    name: '강제 발행 확인창(ForcePublishDialog)',
    look: { buttons: { '그래도 발행': 'primary', 취소: 'text' } },
    open: openForcePublishDialog,
  },
];

test.beforeEach(async ({ context, baseURL }) => {
  await signIn(context, baseURL!);
});

async function prepare(page: Page, theme: Theme, size: { width: number; height: number }) {
  await pinTheme(page, theme);
  await freezeColorTransitions(page);
  await page.setViewportSize(size);
}

async function blockingViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  return violations
    .filter((violation) => BLOCKING_IMPACTS.includes(violation.impact ?? ''))
    .map((violation) => ({
      rule: violation.id,
      targets: violation.nodes.map((node) => node.target.join(' ')),
    }));
}

for (const theme of THEMES) {
  test.describe(`대화상자 모양과 접근성 (규약 1~4, ${theme})`, () => {
    for (const dialogCase of CASES) {
      test(`${dialogCase.name}: 버튼·입력칸이 관리자 모양이고 axe serious·critical 위반이 없다`, async ({
        page,
        context,
        request,
        baseURL,
      }) => {
        await prepare(page, theme, WIDE);
        const dialog = await dialogCase.open({ page, context, request, baseURL: baseURL! });
        await expect(dialog).toBeVisible();

        await expectDialogLook(dialog, theme, dialogCase.look);

        expect(await blockingViolations(page)).toEqual([]);
      });
    }
  });
}

test.describe('대화상자 375 넘침 (규약 7)', () => {
  for (const dialogCase of CASES) {
    test(`${dialogCase.name}: 375px에서 창이 화면 안에 있고 가로로 넘치지 않는다`, async ({
      page,
      context,
      request,
      baseURL,
    }) => {
      await prepare(page, 'light', NARROW);
      const dialog = await dialogCase.open({ page, context, request, baseURL: baseURL! });
      await expect(dialog).toBeVisible();

      const overflow = await page.evaluate(() => ({
        page: document.documentElement.scrollWidth - window.innerWidth,
      }));
      expect(overflow.page, '페이지가 가로로 넘치지 않는다').toBeLessThanOrEqual(0);
      const box = await rectOf(dialog);
      expect(box.x, '창 왼쪽 여백 16').toBeGreaterThanOrEqual(NARROW_GAP - 0.5);
      expect(box.x + box.width, '창 오른쪽 여백 16').toBeLessThanOrEqual(
        NARROW.width - NARROW_GAP + 0.5,
      );
      const inner = await dialog.evaluate((element) => element.scrollWidth - element.clientWidth);
      expect(inner, '창 안에서도 가로 스크롤이 없다').toBeLessThanOrEqual(0);
    });
  }
});

test.describe('취소는 글자 버튼, 확정은 primary이며 취소가 먼저다 (규약 2)', () => {
  test('확인창: 취소가 먼저이고 첫 포커스를 받으며 확정 버튼은 위험색이 아니다', async ({
    page,
    context,
    request,
    baseURL,
  }) => {
    await prepare(page, 'light', WIDE);
    const dialog = await openCategoryConfirm({ page, context, request, baseURL: baseURL! });

    const names = await dialog
      .getByRole('button')
      .evaluateAll((buttons) => buttons.map((button) => button.textContent?.trim()));
    expect(names).toEqual(['취소', '확인']);
    await expect(dialog.getByRole('button', { name: '취소', exact: true })).toBeFocused();
    await expectButtonLook(dialog.getByRole('button', { name: '확인', exact: true }), 'primary', {
      theme: 'light',
      label: '확인',
    });
  });
});

// ---------- 이미지 선택 창 (규약 4) ----------

test.describe('이미지 선택 창 (규약 4)', () => {
  test('"닫기"는 오른쪽 위의 44 아이콘 버튼(X)이고 글자가 없다', async ({
    page,
    context,
    request,
    baseURL,
  }) => {
    await prepare(page, 'light', WIDE);
    const dialog = await openImagePicker({ page, context, request, baseURL: baseURL! });

    const close = dialog.getByRole('button', { name: '닫기', exact: true });
    await expect(close.locator('svg')).toHaveCount(1);
    expect(((await close.textContent()) ?? '').trim(), '아이콘만 있다').toBe('');
    const [box, button] = [await rectOf(dialog), await rectOf(close)];
    expect(box.x + box.width - (button.x + button.width), '오른쪽 끝').toBeLessThanOrEqual(40);
    expect(button.y - box.y, '위쪽').toBeLessThanOrEqual(40);
    await expectButtonLook(close, 'icon', { theme: 'light', label: '닫기' });
  });

  test('탭은 높이 44 이상이다', async ({ page, context, request, baseURL }) => {
    await prepare(page, 'light', WIDE);
    const dialog = await openImagePicker({ page, context, request, baseURL: baseURL! });

    for (const tab of await dialog.getByRole('tab').all()) {
      expect((await rectOf(tab)).height).toBeGreaterThanOrEqual(43.5);
    }
  });

  test('Esc로 닫으면 창을 연 "이미지 선택" 버튼으로 돌아온다(규약 15)', async ({
    page,
    context,
    request,
    baseURL,
  }) => {
    await prepare(page, 'light', WIDE);
    const dialog = await openImagePicker({ page, context, request, baseURL: baseURL! });

    await page.keyboard.press('Escape');

    await expect(dialog).toBeHidden();
    await expect(
      page
        .getByRole('group', { name: '로고' })
        .getByRole('button', { name: '이미지 선택', exact: true }),
    ).toBeFocused();
  });
});

// ---------- 캐시 갱신 실패 배너 (규약 5) ----------

test.describe('캐시 갱신 실패 배너 (규약 5)', () => {
  test('"재시도"만 secondary AdminButton이다(흰 바탕·1px border-strong·44·radius 8)', async ({
    page,
    request,
    context,
    baseURL,
  }) => {
    await prepare(page, 'light', WIDE);
    await seedFailedEventsFor(context, request, baseURL!);
    await page.goto('/admin/posts');

    const retry = page.getByRole('button', { name: '재시도', exact: true });
    await expect(retry).toBeVisible();
    await expectButtonLook(retry, 'secondary', { theme: 'light', label: '재시도' });
  });
});

/** 이 테스트만의 로그인 sid로 실패 이벤트 1건을 만든다(다른 시험의 화면에 배너가 뜨지 않게). */
async function seedFailedEventsFor(
  context: BrowserContext,
  request: APIRequestContext,
  baseURL: string,
) {
  const sid = randomUUID();
  const token = signAccessJwt(accessClaims({ sid }), ADMIN_JWT_ACCESS_DUMMY_FIXTURE);
  await context.addCookies([
    { name: ACCESS_COOKIE, value: token, url: baseURL, httpOnly: true, sameSite: 'Lax' },
  ]);
  const response = await request.post(`${FIXTURE_API_ORIGIN}${ADMIN_REVALIDATE_SEED_PATH}`, {
    data: { sid, count: 1, retry: [] },
  });
  expect(response.status(), '시험 실패 이벤트 만들기').toBe(201);
}

// ---------- 미디어 상세 창 (규약 6) ----------

test.describe('미디어 상세 창: 이전·다음 위치 (규약 6)', () => {
  const ITEMS = [
    { originalName: 'alpha.png' },
    { originalName: 'beta.png' },
    { originalName: 'gamma.png' },
  ];

  async function openPreview(page: Page, size: { width: number; height: number }) {
    await page.setViewportSize(size);
    await mockMediaList(page, ITEMS);
    await page.goto('/admin/media');
    await page.getByRole('button', { name: 'beta.png 크게 보기', exact: true }).click();
    const dialog = dialogNamed(page, 'beta.png');
    await expect(dialog).toBeVisible();
    return dialog;
  }

  for (const width of [768, 1024, 1440]) {
    test(`${width}px: 이전·다음 버튼이 이미지 칸의 세로 가운데에 있다(중심 차이 1px 이하)`, async ({
      page,
    }) => {
      const dialog = await openPreview(page, { width, height: 900 });
      const previous = dialog.getByRole('button', { name: '이전 이미지', exact: true });
      const next = dialog.getByRole('button', { name: '다음 이미지', exact: true });
      const imageCell = previous.locator('xpath=following-sibling::*[1]');
      await expect(imageCell.locator('img')).toBeVisible();

      const cell = await rectOf(imageCell);
      for (const [label, button] of [
        ['이전', previous],
        ['다음', next],
      ] as const) {
        const box = await rectOf(button);
        const difference = Math.abs(box.y + box.height / 2 - (cell.y + cell.height / 2));
        expect(difference, `${label} 버튼과 이미지 칸의 세로 중심 차이`).toBeLessThanOrEqual(
          CENTER_TOLERANCE,
        );
      }
    });
  }

  test('375px: 이전·다음은 이미지 아래 한 줄 배치 그대로다(768 미만)', async ({ page }) => {
    const dialog = await openPreview(page, NARROW);
    const previous = dialog.getByRole('button', { name: '이전 이미지', exact: true });
    const next = dialog.getByRole('button', { name: '다음 이미지', exact: true });
    const image = dialog.locator('img').first();

    const [p, n, i] = [await rectOf(previous), await rectOf(next), await rectOf(image)];
    expect(p.y, '이전은 이미지 아래').toBeGreaterThanOrEqual(i.y + i.height - 1);
    expect(Math.abs(p.y - n.y), '이전·다음은 같은 줄').toBeLessThanOrEqual(1);
  });

  test('375px: 순번은 파일 정보 아랫줄에 있고 구분점이 줄 끝에 남지 않는다', async ({ page }) => {
    const dialog = await openPreview(page, NARROW);
    const count = dialog.getByText(/^\d+ \/ \d+$/);
    const info = count.locator('..');

    const [c, i] = [await rectOf(count), await rectOf(info)];
    expect(c.y, '순번은 첫 줄이 아니다').toBeGreaterThan(i.y + 1);
    expect(Math.abs(c.x - i.x), '순번은 줄 맨 앞에서 시작한다').toBeLessThanOrEqual(1);
    await expect(info).not.toHaveText(/·\s*\d+ \/ \d+$/, { useInnerText: true });
  });

  for (const theme of THEMES) {
    test(`미디어 상세 창(${theme}): 이전·다음·닫기가 44이고 axe serious·critical 위반이 없다`, async ({
      page,
    }) => {
      await pinTheme(page, theme);
      await freezeColorTransitions(page);
      const dialog = await openPreview(page, WIDE);

      for (const name of ['이전 이미지', '다음 이미지', '닫기']) {
        await expectButtonLook(dialog.getByRole('button', { name, exact: true }), 'icon', {
          theme: theme,
          label: name,
        });
      }
      expect(await blockingViolations(page)).toEqual([]);
    });
  }
});

// 규약 7의 "한 번만 둔다"는 소스 검사로 본다: src/components/admin/admin-dialog-shared.spec.ts

// M4-U9b ③ 독립 검증: 필수 검증 "375·768·1440에서 창이 가로로 넘치지 않음" 중 375 밖의 폭.
test.describe('대화상자 768·1440 넘침 (필수 검증)', () => {
  for (const size of [
    { width: 768, height: 1024 },
    { width: 1440, height: 900 },
  ]) {
    for (const dialogCase of CASES) {
      test(`${dialogCase.name}: ${size.width}px에서 창이 화면 안에 있고 가로로 넘치지 않는다`, async ({
        page,
        context,
        request,
        baseURL,
      }) => {
        await prepare(page, 'light', size);
        const dialog = await dialogCase.open({ page, context, request, baseURL: baseURL! });
        await expect(dialog).toBeVisible();

        const pageOverflow = await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        );
        expect(pageOverflow, '페이지가 가로로 넘치지 않는다').toBeLessThanOrEqual(0);
        const box = await rectOf(dialog);
        expect(box.x, '창 왼쪽이 화면 안').toBeGreaterThanOrEqual(0);
        expect(box.x + box.width, '창 오른쪽이 화면 안').toBeLessThanOrEqual(size.width + 0.5);
        const inner = await dialog.evaluate((element) => element.scrollWidth - element.clientWidth);
        expect(inner, '창 안에서도 가로 스크롤이 없다').toBeLessThanOrEqual(0);
      });
    }
  }
});
