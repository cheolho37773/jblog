import AxeBuilder from '@axe-core/playwright';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import {
  collectFindings,
  collectFocusRingColors,
  fontTokenDeclarations,
  paletteOf,
} from '../helpers/rules';
import {
  freezeColorTransitions,
  pinTheme,
  THEMES,
  waitForFonts,
  waitForTransitions,
  type Theme,
} from '../helpers/theme';
import { CSRF_HEADERS, loginAsTestAdmin, resetFullstackData, runBackendJobs } from './helpers';

// M4-11 규약 6(대응표 빈 칸 채우기): 실제 Home('/')에서 포트폴리오 섹션 3개를 켠 상태의 규칙 준수(B)와 접근성(axe).
// 이유: 픽스처 서버는 Home 스위치가 항상 꺼져 있어(fixtures/server.ts) prod 프로젝트의 Home 검사(rule-compliance-pages·axe)는 섹션을 켠 Home을 보지 못한다.
// /dev/home-portfolio의 검사(components/rule-compliance·home-portfolio)는 HomePortfolio 컴포넌트만 감싼 개발용 페이지라
// 실제 Home에서 달라지는 부분(숨긴 h1 대신 헤드라인 h1, Navbar·Footer·Latest Post 같은 이웃 블록과의 제목 순서, #projects 앵커, 고정 Navbar)을 덮지 못한다.
// 방법: 진짜 백엔드(NODE_ENV=test)와 PostgreSQL에 관리자 API로 더미 데이터를 넣고 스위치를 켠 뒤, 같은 검사 함수(helpers/rules.ts, AxeBuilder)를 쓴다.
// 규칙을 끄거나 대상에서 빼지 않는다. 값은 모두 명백한 더미(접두어 Fs)이고, 어떤 결과로 끝나든 afterEach에서 만든 것을 지우고 스위치를 끈다.

test.describe.configure({ mode: 'serial' });

const API_ADMIN_SITE_SETTINGS = '/api/admin/site-settings';
const API_ADMIN_PROFILE = '/api/admin/profile';
const API_ADMIN_TECH_STACKS = '/api/admin/tech-stacks';
const API_ADMIN_PROJECTS = '/api/admin/projects';
const OK = 200;
const REFLECT_TIMEOUT_MS = 20_000;
const POLL_INTERVALS_MS = [250, 500, 1_000];
const BLOCKING_IMPACTS = ['serious', 'critical'];
const ALL_OFF = { showHomeProfile: false, showHomeTechStacks: false, showHomeProjects: false };
const ALL_ON = { showHomeProfile: true, showHomeTechStacks: true, showHomeProjects: true };
const SIZES = [
  ['1440', { width: 1440, height: 900 }],
  ['375', { width: 375, height: 800 }],
] as const;

const PROFILE = {
  name: 'Fs Kim',
  title: 'Fs Backend Developer',
  headline: 'Fs **headline**\nFs second line',
  intro: 'Fs 소개문 첫 줄\nFs 소개문 둘째 줄',
  bio: 'fs bio',
  email: 'fs-rules@example.com',
  avatarUrl: null,
  resumeUrl: 'https://example.com/fs-resume.pdf',
  socialLinks: [],
};

test.beforeEach(async ({ request, context }) => {
  await resetFullstackData(request);
  await loginAsTestAdmin(context.request);
});

interface Named {
  id: number;
  name?: string;
  title?: string;
}

test.afterEach(async ({ request, context }) => {
  const api = context.request;
  for (const [listPath, deletePath] of [
    [API_ADMIN_PROJECTS, API_ADMIN_PROJECTS],
    [`${API_ADMIN_TECH_STACKS}?scope=PROJECT`, API_ADMIN_TECH_STACKS],
    [`${API_ADMIN_TECH_STACKS}?scope=ABOUT`, API_ADMIN_TECH_STACKS],
  ] as const) {
    const listed = await api.get(listPath);
    if (!listed.ok()) continue;
    for (const item of (await listed.json()) as Named[]) {
      if (!(item.name ?? item.title ?? '').startsWith('Fs ')) continue;
      await api.delete(`${deletePath}/${item.id}`, { headers: CSRF_HEADERS });
    }
  }
  const response = await api.patch(API_ADMIN_SITE_SETTINGS, {
    headers: CSRF_HEADERS,
    data: ALL_OFF,
  });
  expect(response.status(), 'Home 섹션 되돌리기').toBe(OK);
  await runBackendJobs(request);
});

async function create(api: APIRequestContext, url: string, body: object): Promise<{ id: number }> {
  const response = await api.post(url, { headers: CSRF_HEADERS, data: body });
  expect(response.ok(), `${url} 생성 응답 ${response.status()}`).toBe(true);
  return (await response.json()) as { id: number };
}

/** 프로필·About 기술(로고 있음·없음)·프로젝트 기술·공개 Featured 프로젝트를 넣고 스위치 3개를 켠다. */
async function seedAndTurnOn(api: APIRequestContext, request: APIRequestContext) {
  const profile = await api.put(API_ADMIN_PROFILE, { headers: CSRF_HEADERS, data: PROFILE });
  expect(profile.ok(), `프로필 저장 ${profile.status()}`).toBe(true);
  for (const tech of [
    { name: 'Fs TypeScript', iconKey: 'typescript' },
    { name: 'Fs Unknown Tool', iconKey: 'fsunknownicon' },
  ]) {
    await create(api, API_ADMIN_TECH_STACKS, { ...tech, scope: 'ABOUT', showOnHome: true });
  }
  const linked = await create(api, API_ADMIN_TECH_STACKS, {
    name: 'Fs Linked Tech',
    iconKey: 'typescript',
    scope: 'PROJECT',
    showOnHome: false,
  });
  await create(api, API_ADMIN_PROJECTS, {
    title: 'Fs Rules Project',
    slug: 'fs-rules-project',
    summary: 'Fs 한 줄 요약',
    role: 'Backend',
    startedOn: '2025-03-01',
    thumbnailUrl: '/uploads/dummy-thumbnail.png',
    isPublished: true,
    isFeatured: true,
    techStackIds: [linked.id],
  });
  const settings = await api.patch(API_ADMIN_SITE_SETTINGS, {
    headers: CSRF_HEADERS,
    data: ALL_ON,
  });
  expect(settings.status(), 'Home 섹션 켜기').toBe(OK);
  await runBackendJobs(request);
}

async function openHome(
  page: Page,
  view: { theme: Theme; size: { width: number; height: number } },
) {
  await pinTheme(page, view.theme);
  await freezeColorTransitions(page);
  await page.setViewportSize(view.size);
  // 캐시 갱신이 늦을 수 있어 세 섹션이 모두 나올 때까지 다시 연다.
  await expect
    .poll(
      async () => {
        await page.goto('/');
        return (
          (await page.getByRole('heading', { level: 1, name: /headline/ }).count()) > 0 &&
          (await page.getByRole('heading', { level: 2, name: 'Experience with' }).count()) > 0 &&
          (await page.getByRole('heading', { level: 2, name: 'Projects' }).count()) > 0
        );
      },
      { timeout: REFLECT_TIMEOUT_MS, intervals: POLL_INTERVALS_MS, message: '섹션을 켠 Home' },
    )
    .toBe(true);
  await expect(page.locator('html')).toHaveAttribute('data-theme', view.theme);
  await waitForFonts(page);
  await waitForTransitions(page);
}

async function blockingViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  return violations
    .filter((violation) => BLOCKING_IMPACTS.includes(violation.impact ?? ''))
    .map((violation) => ({
      rule: violation.id,
      impact: violation.impact,
      targets: violation.nodes.map((node) => node.target.join(' ')),
    }));
}

test('섹션을 켠 실제 Home(/): 색·폰트는 토큰뿐이고 포커스 링은 토큰 색이며 axe serious·critical 위반이 0이다 (1440·375 × Light·Dark)', async ({
  page,
  request,
  context,
}) => {
  await seedAndTurnOn(context.request, request);

  for (const theme of THEMES) {
    const palette = paletteOf(theme);
    for (const [label, size] of SIZES) {
      await openHome(page, { theme, size });
      expect(
        await collectFindings(page, [...palette], fontTokenDeclarations()),
        `Home(켬) ${label}px ${theme}: 색·폰트는 토큰·투명·폰트 토큰뿐`,
      ).toEqual([]);
      expect(await blockingViolations(page), `Home(켬) ${label}px ${theme}: axe`).toEqual([]);
      if (label === '1440') {
        expect(
          await collectFocusRingColors(page, palette),
          `Home(켬) ${label}px ${theme}: 포커스 링은 토큰 색`,
        ).toEqual([]);
      }
    }
  }
});
