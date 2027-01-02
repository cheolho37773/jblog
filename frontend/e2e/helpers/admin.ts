import { expect, type APIRequestContext, type BrowserContext, type Page } from '@playwright/test';
import {
  ACCESS_COOKIE,
  ADMIN_JWT_ACCESS_DUMMY_FIXTURE,
  accessClaims,
  signAccessJwt,
} from '../fixtures/admin-auth';
import {
  ADMIN_LIST_ROWS,
  ADMIN_MEDIA_PATH,
  ADMIN_MEDIA_SEED_PATH,
  ADMIN_SEED_PATH,
} from '../fixtures/server';
import { FIXED_CATEGORIES, mockCategoryApi } from './categories-mock';
import { mockDashboardApi } from './dashboard-mock';
import { FIXED_EXPERIENCES, mockExperienceApi } from './experiences-mock';
import { FIXED_PROJECTS, FIXED_PROJECT_DETAIL, mockProjectApi } from './projects-mock';
import { FIXED_PROFILE, mockProfileApi } from './profile-mock';
import { FIXED_PROJECT_TECH_STACKS, FIXED_TECH_STACKS, mockTechStackApi } from './tech-stacks-mock';
import { mockSiteSettingsApi } from './site-settings-mock';
import { FIXED_SITE_MENUS, mockSiteMenuApi } from './site-menus-mock';
import { FIXTURE_API_ORIGIN } from './post';
import { editLinks } from './post-list-menu';
import { waitForFonts, waitForTransitions } from './theme';

// M3-13b: 관리자 화면 검수(B 규칙·axe·시각 회귀)가 같이 쓰는 화면 목록과 준비 도구.
// 화면 15개: 로그인·대시보드(M5-04)·글 목록·에디터·카테고리(M3-18)·프로젝트 목록·프로젝트 편집(M4-10b)·경력(M4-09)·기술스택(M4-08a, M4-09c부터 About용)·프로젝트 기술스택(M4-09c)·프로필(M4-08b)·미디어·메뉴 설정(M3-20)·보안 설정. M5-08에서 미리보기 페이지를 더했고, 규칙 검사에만 새 글·새 프로젝트를 더했다(배치는 편집 화면과 같다). 로그인 이외는 admin-posts.spec.ts의 signIn과 같은 방식으로 jb_at 쿠키를 넣는다.

export type AdminScreenKey =
  | 'login'
  | 'dashboard'
  | 'posts'
  | 'editor'
  | 'editor-preview'
  | 'post-new'
  | 'post-preview'
  | 'categories'
  | 'projects'
  | 'project-editor'
  | 'project-new'
  | 'experiences'
  | 'tech-stacks'
  | 'project-tech-stacks'
  | 'profile'
  | 'media'
  | 'menus'
  | 'security';

export interface AdminScreenContext {
  page: Page;
  context: BrowserContext;
  request: APIRequestContext;
  baseURL: string;
}

export interface AdminScreen {
  /** 시각 회귀 파일 이름(admin-<key>-<폭>-<테마>.png)과 테스트 이름에 쓴다. */
  key: AdminScreenKey;
  name: string;
  /** 화면을 열고 "다 그려졌다"는 신호까지 기다린다. */
  open: (screen: AdminScreenContext) => Promise<void>;
  /** 캡처에서 가릴 요소(실행마다 값이 달라지는 글자). 없으면 비어 있다. */
  masks?: (page: Page) => ReturnType<Page['locator']>[];
}

/** 로그인 전이 아닌 화면은 모두 로그인한 쿠키로 연다. */
export async function signIn(context: BrowserContext, baseURL: string): Promise<void> {
  const token = signAccessJwt(accessClaims(), ADMIN_JWT_ACCESS_DUMMY_FIXTURE);
  await context.addCookies([
    { name: ACCESS_COOKIE, value: token, url: baseURL, httpOnly: true, sameSite: 'Lax' },
  ]);
}

// 에디터 시험 글. 제목·본문을 고정해 실행마다 같은 화면이 나오게 한다(픽스처 기본값은 글 번호가 제목에 들어간다).
const EDITOR_TITLE = '관리자 디자인 검수용 글';
const EDITOR_BODY_PLAIN = [
  `## ${EDITOR_TITLE}`,
  '',
  '첫 문단입니다. **굵게**와 `인라인 코드`, [링크](https://example.com)를 담았습니다.',
  '',
  '- 첫째 항목',
  '- 둘째 항목',
].join('\n');
// 미리보기 탭 검사용: 코드 블록(shiki 색·복사 버튼)까지 그리도록 본문 끝에 코드 블록을 더한다. 시각 회귀 에디터(편집 모드)는 쓰지 않는다.
const EDITOR_BODY_WITH_CODE = `${EDITOR_BODY_PLAIN}\n\n\`\`\`ts\nconst answer = 42;\n\`\`\``;

/** 에디터용 발행 글(작업본 없음)을 픽스처 서버에 만들고 id를 돌려준다. */
async function seedPublishedPost(request: APIRequestContext, contentMd: string): Promise<number> {
  const response = await request.post(`${FIXTURE_API_ORIGIN}${ADMIN_SEED_PATH}`, {
    data: {
      state: 'PUBLISHED',
      withDraft: false,
      title: EDITOR_TITLE,
      contentMd,
    },
  });
  expect(response.status(), '시험 글 만들기').toBe(201);
  return ((await response.json()) as { post: { id: number } }).post.id;
}

/** 그 이미지들이 모두 받아져 그려졌는지 기다린다(그림이 비기 전에 찍지 않는다). */
async function expectImagesLoaded(images: ReturnType<Page['locator']>): Promise<void> {
  await expect
    .poll(() =>
      images.evaluateAll((elements) =>
        elements.every(
          (element) =>
            (element as HTMLImageElement).complete &&
            (element as HTMLImageElement).naturalWidth > 0,
        ),
      ),
    )
    .toBe(true);
}

async function settle(page: Page): Promise<void> {
  await waitForFonts(page);
  // 하이드레이션 뒤 요청(목록·세션·재검증 배너)이 모두 끝난 상태를 기다린다.
  await page.waitForLoadState('networkidle');
  await waitForTransitions(page);
}

async function openEditor(
  { page, request, baseURL, context }: AdminScreenContext,
  preview = false,
) {
  await signIn(context, baseURL);
  const id = await seedPublishedPost(request, preview ? EDITOR_BODY_WITH_CODE : EDITOR_BODY_PLAIN);
  await page.goto(`/admin/posts/${id}`);
  await expect(page.locator('.cm-content')).toContainText('첫 문단입니다');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByRole('textbox', { name: '제목', exact: true })).toHaveValue(EDITOR_TITLE);
  if (preview) {
    // 미리보기 탭의 본문은 서버 액션으로 늦게 붙으므로 마지막 줄까지 기다린다.
    await page.getByRole('tab', { name: '미리보기', exact: true }).click();
    const prose = page.locator('.prose-jblog');
    await expect(prose.getByText('둘째 항목')).toBeVisible();
    await expect(prose.locator('pre')).toBeVisible();
    await expect(prose.getByRole('button', { name: '코드 복사' })).toBeVisible();
  }
  // 저장·작업본 문구는 시계에 따라 달라지므로, 처음 상태에서는 없어야 한다(고정 근거).
  await expect(page.getByText(/저장됨 · \d{2}:\d{2}/)).toHaveCount(0);
  await expect(page.getByText(/마지막 저장/)).toHaveCount(0);
  await settle(page);
}

/** 새 글·새 프로젝트처럼 빈 본문 편집기로 시작하는 화면을 연다. */
async function openBlankEditor(
  { page, context, baseURL }: AdminScreenContext,
  path: string,
): Promise<void> {
  await signIn(context, baseURL);
  await page.goto(path);
  await expect(page.locator('.cm-content')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByRole('textbox', { name: '제목', exact: true })).toHaveValue('');
  await settle(page);
}

/** 미리보기 페이지. 본문은 서버 액션으로 늦게 붙으므로 코드 블록까지 기다린다. */
async function openPostPreview({ page, context, request, baseURL }: AdminScreenContext) {
  await signIn(context, baseURL);
  const id = await seedPublishedPost(request, EDITOR_BODY_WITH_CODE);
  await page.goto(`/admin/preview/${id}`);
  await expect(page.getByRole('heading', { level: 1, name: EDITOR_TITLE })).toBeVisible();
  const prose = page.locator('.prose-jblog');
  await expect(prose.getByText('둘째 항목')).toBeVisible();
  await expect(prose.getByRole('button', { name: '코드 복사' })).toBeVisible();
  await settle(page);
}

const MEDIA_SEED_PREFIX = 'visual-media';
const MEDIA_SEED_IMAGES = 3;
// 목록에 보이는 업로드 날짜를 고정한다(픽스처 기본값은 현재 시각이라 실행마다 달라진다).
const MEDIA_SEED_CREATED_AT = '2026-11-30T16:30:00.000Z';

/** 미디어 목록이 비어 있을 때만 고정 이름으로 한 번 채운다(재시도·재실행에도 같은 목록). */
export async function seedMediaOnce(
  context: BrowserContext,
  request: APIRequestContext,
): Promise<void> {
  const current = await context.request.get(ADMIN_MEDIA_PATH);
  expect(current.status(), '관리자 미디어 목록').toBe(200);
  if (((await current.json()) as { totalItems: number }).totalItems > 0) return;
  for (const seedBody of [
    { prefix: MEDIA_SEED_PREFIX, count: MEDIA_SEED_IMAGES, createdAt: MEDIA_SEED_CREATED_AT },
    {
      prefix: `${MEDIA_SEED_PREFIX}-doc`,
      count: 1,
      kind: 'document',
      createdAt: MEDIA_SEED_CREATED_AT,
    },
  ]) {
    const response = await request.post(`${FIXTURE_API_ORIGIN}${ADMIN_MEDIA_SEED_PATH}`, {
      data: seedBody,
    });
    expect(response.status(), '시험 파일 만들기').toBe(201);
  }
}

async function openMedia({ page, context, request, baseURL }: AdminScreenContext, unique: boolean) {
  await signIn(context, baseURL);
  if (unique) await seedUniqueMedia(request);
  else await seedMediaOnce(context, request);
  await page.goto('/admin/media');
  await expect(page.getByRole('heading', { level: 1, name: '미디어' })).toBeVisible();
  // M4-U8a: 표가 카드 목록으로 바뀌었다.
  await expect(page.getByRole('list', { name: '미디어 목록', exact: true })).toBeVisible();
  await loadAllImages(page);
  await repaintAll(page);
  await settle(page);
}

/**
 * 이미지가 도착할 때마다 그 부분만 덧그리면 둥근 모서리의 가장자리 색이 도착 순서에 따라 1~2단계 달라진다(1440·1920에서 최대 약 100픽셀).
 * 다 불러온 뒤 한 번 숨겼다 보여 화면 전체를 새로 그리면 캡처가 매번 같다.
 */
async function repaintAll(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const painted = () =>
      new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    document.body.style.visibility = 'hidden';
    await painted();
    document.body.style.visibility = '';
    await painted();
  });
}

/**
 * 카드 이미지는 loading="lazy"라 화면 밖(한 열로 길게 늘어선 폭)의 그림은 가까이 가기 전에는 불러오지 않는다.
 * 시각 회귀는 전체 페이지를 찍으므로 하나씩 화면 가운데로 가져와 실제로 불러온 뒤 맨 위로 돌아온다(decode만 기다리면 끝나지 않는다).
 */
async function loadAllImages(page: Page): Promise<void> {
  await page.evaluate(async () => {
    for (const image of document.images) {
      image.scrollIntoView({ block: 'center' });
      await image.decode().catch(() => undefined);
    }
    // 안쪽 스크롤 영역이 있어도 모두 맨 위로 되돌린다.
    for (const element of document.querySelectorAll('*'))
      if (element.scrollTop > 0) element.scrollTop = 0;
    window.scrollTo(0, 0);
  });
  await expect
    .poll(() => page.evaluate(() => [...document.images].filter((image) => !image.complete).length))
    .toBe(0);
}

let uniqueSeq = 0;
/** B 규칙·axe용: 다른 테스트와 겹치지 않는 이름으로 파일을 더한다(내용 고정이 필요 없다). */
async function seedUniqueMedia(request: APIRequestContext): Promise<void> {
  uniqueSeq += 1;
  const prefix = `review-${Date.now().toString(36)}-${uniqueSeq}-${Math.random().toString(36).slice(2, 6)}`;
  const response = await request.post(`${FIXTURE_API_ORIGIN}${ADMIN_MEDIA_SEED_PATH}`, {
    data: { prefix, count: 2 },
  });
  expect(response.status(), '시험 파일 만들기').toBe(201);
}

/**
 * 검사 종류별 화면 목록.
 * - rules(B 규칙·axe): 공유 서버 상태를 가리지 않는다. 에디터는 미리보기 탭도 열고, 미디어는 고유 이름으로 파일을 더한다.
 * - visual: 캡처가 실행마다 같아야 하므로 에디터는 고정 제목·본문, 미디어는 고정 이름으로 한 번만 채운다.
 */
export function adminScreens(purpose: 'rules' | 'visual'): readonly AdminScreen[] {
  const rules = purpose === 'rules';
  return [
    {
      key: 'login',
      name: '로그인',
      open: async ({ page }) => {
        await page.goto('/admin/login');
        await expect(page.getByRole('heading', { level: 1, name: '관리자 로그인' })).toBeVisible();
        await expect(page.getByRole('link', { name: 'GitHub로 로그인' })).toBeVisible();
        await settle(page);
      },
    },
    {
      key: 'dashboard',
      name: '대시보드',
      // M5-04: 글·반영 상태와 시계를 고정한다("3일 뒤"가 시험을 돌린 날짜에 따라 달라지지 않게).
      open: async ({ page, context, baseURL }) => {
        await signIn(context, baseURL);
        await mockDashboardApi(page);
        await page.goto('/admin');
        await expect(page.getByRole('heading', { level: 1, name: '대시보드' })).toBeVisible();
        await expect(page.getByRole('link', { name: '편집 중 1', exact: true })).toBeVisible();
        await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(12);
        await expect(page.getByText('모두 반영됨')).toBeVisible();
        await settle(page);
      },
    },
    {
      key: 'posts',
      name: '글 목록',
      open: async ({ page, context, baseURL }) => {
        await signIn(context, baseURL);
        await page.goto('/admin/posts');
        await expect(
          page.getByRole('link', { name: ADMIN_LIST_ROWS[0]!.title, exact: true }),
        ).toBeVisible();
        await expect(editLinks(page)).toHaveCount(20);
        await settle(page);
      },
    },
    {
      key: 'editor',
      name: '에디터',
      open: (screen) => openEditor(screen),
      // 시험 글 주소(slug)에 글 번호가 들어가 실행마다 달라진다. 값만 가린다(위치·배치는 그대로 비교된다).
      masks: (page) => [page.getByText(/\/blog\/fixture-editor-\d+/)],
    },
    ...(rules
      ? [
          {
            key: 'editor-preview' as const,
            name: '에디터 미리보기 탭',
            open: (screen: AdminScreenContext) => openEditor(screen, true),
          },
          {
            key: 'post-new' as const,
            name: '새 글',
            open: (screen: AdminScreenContext) => openBlankEditor(screen, '/admin/posts/new'),
          },
        ]
      : []),
    {
      key: 'post-preview',
      name: '미리보기 페이지',
      open: openPostPreview,
    },
    {
      key: 'categories',
      name: '카테고리',
      // 픽스처 서버의 카테고리 목록은 에디터가 쓰므로 건드리지 않고, 이 화면만 page.route로 고정 목록(비활성·작업본만·긴 이름 포함)을 준다.
      open: async ({ page, context, baseURL }) => {
        await signIn(context, baseURL);
        await mockCategoryApi(page, FIXED_CATEGORIES);
        await page.goto('/admin/categories');
        await expect(page.getByRole('heading', { level: 1, name: '카테고리' })).toBeVisible();
        await expect(page.getByRole('table')).toBeVisible();
        await expect(page.getByText(FIXED_CATEGORIES[0]!.name, { exact: true })).toBeVisible();
        await settle(page);
      },
    },
    {
      key: 'projects',
      name: '프로젝트',
      // M4-10b: 이 화면만 page.route로 고정 목록(공개·비공개·Featured, 썸네일 있음 2개·없음 2개, 긴 제목)을 준다. M4-U7: 카드 목록.
      open: async ({ page, context, baseURL }) => {
        await signIn(context, baseURL);
        await mockProjectApi(page, FIXED_PROJECTS);
        await page.goto('/admin/projects');
        await expect(page.getByRole('heading', { level: 1, name: '프로젝트' })).toBeVisible();
        // M4-U7: 표가 아니라 카드 목록(ol "프로젝트 목록")이다.
        const list = page.getByRole('list', { name: '프로젝트 목록' });
        await expect(
          list.getByRole('link', { name: FIXED_PROJECT_DETAIL.title, exact: true }),
        ).toBeVisible();
        const thumbnails = list.locator('img');
        await expect(thumbnails).toHaveCount(2);
        await expect(list.getByText('썸네일 없음')).toHaveCount(2);
        await expectImagesLoaded(thumbnails);
        await settle(page);
      },
    },
    {
      key: 'project-editor',
      name: '프로젝트 편집',
      // M4-10b: 고정 상세(모든 필드 채움, 고른 기술 4개)와 고정 기술스택 목록을 준다. 썸네일 미리보기까지 그려진 뒤에 찍는다.
      open: async ({ page, context, baseURL }) => {
        await signIn(context, baseURL);
        await mockProjectApi(page, FIXED_PROJECTS);
        await mockTechStackApi(page, { PROJECT: FIXED_PROJECT_TECH_STACKS });
        await page.goto(`/admin/projects/${FIXED_PROJECT_DETAIL.id}`);
        await expect(page.getByRole('heading', { level: 1, name: '프로젝트 편집' })).toBeVisible();
        await expect(page.locator('.cm-content')).toContainText('첫 문단입니다');
        await expect(page.getByRole('textbox', { name: '제목', exact: true })).toHaveValue(
          FIXED_PROJECT_DETAIL.title,
        );
        const techStacks = page.getByRole('group', { name: '기술스택' });
        // M4-U7: 체크박스는 "기술 추가"를 누를 때만 보인다. 처음 상태(접힘)로 찍는다.
        await expect(
          techStacks.getByRole('button', { name: '기술 추가', exact: true }),
        ).toHaveAttribute('aria-expanded', 'false');
        await expect(
          techStacks.getByRole('list', { name: '고른 기술' }).getByRole('listitem'),
        ).toHaveCount(FIXED_PROJECT_DETAIL.techStacks.length);
        // 고른 기술 줄의 로고(서버 액션 조회)까지 그려진 뒤에 찍는다: 줄마다 버튼 밖 그림이 하나 있다.
        await expect
          .poll(() =>
            techStacks
              .getByRole('list', { name: '고른 기술' })
              .getByRole('listitem')
              .evaluateAll(
                (items) =>
                  items.filter((item) =>
                    [...item.querySelectorAll('svg')].some((svg) => !svg.closest('button')),
                  ).length,
              ),
          )
          .toBe(FIXED_PROJECT_DETAIL.techStacks.length);
        const preview = page.getByRole('img', { name: '썸네일 미리보기' });
        await expect(preview).toBeVisible();
        await expectImagesLoaded(preview);
        await settle(page);
      },
    },
    ...(rules
      ? [
          {
            key: 'project-new' as const,
            name: '새 프로젝트',
            open: async (screen: AdminScreenContext) => {
              await mockProjectApi(screen.page, FIXED_PROJECTS);
              await mockTechStackApi(screen.page, { PROJECT: FIXED_PROJECT_TECH_STACKS });
              await openBlankEditor(screen, '/admin/projects/new');
            },
          },
        ]
      : []),
    {
      key: 'experiences',
      name: '경력',
      // M4-09: 이 화면만 page.route로 고정 목록(로고 있음·없음, 진행 중·끝남, 긴 회사 이름, 같은 회사 두 개)을 준다.
      // 로고는 같은 출처 고정 이미지이고, 모두 다 그려진 뒤(이미지 2개 + "로고 없음" 2개)에 찍는다.
      open: async ({ page, context, baseURL }) => {
        await signIn(context, baseURL);
        await mockExperienceApi(page, FIXED_EXPERIENCES);
        await page.goto('/admin/experiences');
        await expect(page.getByRole('heading', { level: 1, name: '경력' })).toBeVisible();
        await expect(page.getByRole('table')).toBeVisible();
        await expect(
          page.getByRole('table').getByText('Alpha Labs', { exact: true }),
        ).toBeVisible();
        await expect(page.getByRole('table').locator('tbody td:nth-child(2) img')).toHaveCount(2);
        await expect(page.getByRole('table').getByText('로고 없음')).toHaveCount(2);
        await expect
          .poll(() =>
            page
              .getByRole('table')
              .locator('tbody td:nth-child(2) img')
              .evaluateAll((images) =>
                images.every(
                  (image) =>
                    (image as HTMLImageElement).complete &&
                    (image as HTMLImageElement).naturalWidth > 0,
                ),
              ),
          )
          .toBe(true);
        await settle(page);
      },
    },
    {
      key: 'tech-stacks',
      name: '기술스택',
      // M4-08a: 이 화면만 page.route로 고정 목록(로고 있음·없음, Home 숨김, 긴 이름, 프로젝트 0개·여러 개)을 준다.
      // M4-09c: 이 화면은 About 기술스택(/admin/tech-stacks/about, h1 "About 기술스택")이다. "프로젝트 수" 열은 없다.
      // 로고는 서버 액션이 늦게 채우므로 로고 상자가 다 그려진 뒤(로고 4개 + 로고 없음의 Box 아이콘 1개 = svg 5개, M4-U5)에 찍는다.
      open: async ({ page, context, baseURL }) => {
        await signIn(context, baseURL);
        await mockTechStackApi(page, {
          ABOUT: FIXED_TECH_STACKS,
          PROJECT: FIXED_PROJECT_TECH_STACKS,
        });
        await page.goto('/admin/tech-stacks/about');
        await expect(page.getByRole('heading', { level: 1, name: 'About 기술스택' })).toBeVisible();
        await expect(page.getByRole('table')).toBeVisible();
        await expect(page.getByText(FIXED_TECH_STACKS[0]!.name, { exact: true })).toBeVisible();
        await expect(page.getByRole('table').locator('tbody td:nth-child(2) svg')).toHaveCount(5);
        await expect(page.getByRole('table').getByText('로고 없음')).toHaveCount(1);
        await settle(page);
      },
    },
    {
      key: 'project-tech-stacks',
      name: '프로젝트 기술스택',
      // M4-09c: 프로젝트용 기술스택(/admin/tech-stacks/project). "Home 노출" 열이 없고 "프로젝트 수" 열이 있다.
      // 고정 목록(로고 있음·없음, 긴 이름, 프로젝트 0개·여러 개). 로고 4개 + "로고 없음" 1개가 다 그려진 뒤에 찍는다.
      open: async ({ page, context, baseURL }) => {
        await signIn(context, baseURL);
        await mockTechStackApi(page, {
          ABOUT: FIXED_TECH_STACKS,
          PROJECT: FIXED_PROJECT_TECH_STACKS,
        });
        await page.goto('/admin/tech-stacks/project');
        await expect(
          page.getByRole('heading', { level: 1, name: '프로젝트 기술스택' }),
        ).toBeVisible();
        await expect(page.getByRole('table')).toBeVisible();
        await expect(
          page.getByText(FIXED_PROJECT_TECH_STACKS[0]!.name, { exact: true }),
        ).toBeVisible();
        await expect(page.getByRole('table').locator('tbody td:nth-child(2) svg')).toHaveCount(5);
        await expect(page.getByRole('table').getByText('로고 없음')).toHaveCount(1);
        await settle(page);
      },
    },
    {
      key: 'profile',
      name: '프로필',
      // M4-08b: 이 화면만 page.route로 고정 프로필(아바타·이력서 있음, 소셜 링크 3개, 여러 줄 헤드라인)을 준다.
      // 아바타는 외부로 요청하지 않는 같은 출처 고정 이미지다. 이미지가 다 그려진 뒤에 찍는다.
      open: async ({ page, context, baseURL }) => {
        await signIn(context, baseURL);
        await mockProfileApi(page, FIXED_PROFILE);
        await page.goto('/admin/profile');
        await expect(page.getByRole('heading', { level: 1, name: '프로필' })).toBeVisible();
        await expect(page.getByRole('textbox', { name: '이름' })).toHaveValue(FIXED_PROFILE.name);
        await expect(
          page.getByRole('group', { name: '소셜 링크' }).getByRole('combobox'),
        ).toHaveCount(FIXED_PROFILE.socialLinks.length);
        // M4-U8b: Home 소개 영역 미리보기에도 아바타 그림이 있으므로 아바타 카드 안의 것만 본다.
        const avatar = page
          .getByRole('group', { name: '아바타' })
          .getByRole('img', { name: '아바타 미리보기' });
        await expect(avatar).toBeVisible();
        await expect
          .poll(() =>
            avatar.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0),
          )
          .toBe(true);
        await settle(page);
      },
    },
    {
      key: 'media',
      name: '미디어',
      open: (screen) => openMedia(screen, rules),
    },
    {
      key: 'menus',
      name: '메뉴 설정',
      // 공개·관리자 메뉴 상태는 백엔드 전역이므로 이 화면만 page.route로 고정 응답(Home·Blog·About 켜짐, Projects·Contact 꺼짐)을 준다.
      open: async ({ page, context, baseURL }) => {
        await signIn(context, baseURL);
        await mockSiteMenuApi(page, FIXED_SITE_MENUS);
        // M4-T3: 같은 화면 아래 칸의 공개 화면 테마도 고정 응답(SYSTEM)으로 맞춘다.
        await mockSiteSettingsApi(page, 'SYSTEM');
        await page.goto('/admin/settings/menus');
        await expect(page.getByRole('heading', { level: 1, name: '메뉴 설정' })).toBeVisible();
        await expect(page.getByRole('main').getByRole('list').getByRole('switch')).toHaveCount(5);
        // M4-05b: 새 칸(Home 포트폴리오 섹션 스위치 3개)이 다 그려진 뒤에 찍는다.
        await expect(
          page.getByRole('group', { name: 'Home 포트폴리오 섹션' }).getByRole('switch'),
        ).toHaveCount(3);
        await expect(page.getByRole('radiogroup', { name: '공개 화면 테마' })).toBeVisible();
        await expect(page.getByRole('radio', { name: '기기 설정' })).toBeChecked();
        await expect(page.getByRole('switch', { name: 'Home 표시' })).toHaveAttribute(
          'aria-checked',
          'true',
        );
        await expect(page.getByRole('switch', { name: 'Projects 표시' })).toHaveAttribute(
          'aria-checked',
          'false',
        );
        await settle(page);
      },
    },
    {
      key: 'security',
      name: '보안 설정',
      open: async ({ page, context, baseURL }) => {
        await signIn(context, baseURL);
        await page.goto('/admin/settings/security');
        await expect(page.getByRole('heading', { level: 1, name: '보안 설정' })).toBeVisible();
        await expect(page.getByRole('table')).toBeVisible();
        await settle(page);
      },
    },
  ];
}
