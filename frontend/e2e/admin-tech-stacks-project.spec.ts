import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { signIn } from './helpers/admin';
import { clickMenu, groupButton, menuLink } from './helpers/admin-nav';
import {
  FIXED_PROJECT_TECH_STACKS,
  FIXED_TECH_STACKS,
  TECH_STACKS_API,
  conflictBody,
  errorBody,
  makeTechStack,
  mockTechStackApi,
  type MockTechStack,
} from './helpers/tech-stacks-mock';
import { freezeColorTransitions, pinTheme, THEMES } from './helpers/theme';

// M4-09c ① 선작성: 프로젝트 기술스택 화면 /admin/tech-stacks/project (지시서 동작 규약 7·8·10·11, prod 프로젝트, 픽스처 API).
// About 화면(admin-tech-stacks.spec.ts)과 같은 방식으로 page.route 흉내(helpers/tech-stacks-mock.ts)를 쓴다. 두 목록은 따로이고 id가 겹치지 않는다.
// 프로젝트 화면: "Home 노출" 열·스위치·체크박스가 없고 요청에도 showOnHome을 보내지 않는다. "프로젝트 수" 열과 삭제 확인의 프로젝트 문구가 있다.

const UI_PATH = '/admin/tech-stacks/project';
const ABOUT_PATH = '/admin/tech-stacks/about';
const BLOCKING_IMPACTS = ['serious', 'critical'];
const CSRF_VALUE = 'jblog';
const WIDTHS = [375, 768, 1024, 1440, 1920];
const GUIDE = '프로젝트에서 고르는 기술입니다. 카드·상세의 기술 표시와 목록 필터에 쓰입니다.';
const MENU_NOTICE = 'Home의 기술 로고 섹션은 메뉴 설정에서 켜야 보입니다.';

const TEXT = {
  created: '기술을 추가했습니다.',
  deleted: '기술을 삭제했습니다.',
  nameTaken: '같은 이름의 기술이 있습니다.',
  orderOutdated: '그사이 기술스택 목록이 바뀌어 최신 목록을 불러왔습니다. 다시 시도해 주세요.',
  deleteTitle: '기술을 삭제할까요?',
} as const;

/** Spring Boot(프로젝트 4) · PostgreSQL(6) · Docker(0) · Java(로고 없음, 2) · 긴 이름(12). id 101~. */
const project = (): MockTechStack[] => FIXED_PROJECT_TECH_STACKS.map((item) => ({ ...item }));
const about = (): MockTechStack[] => FIXED_TECH_STACKS.map((item) => ({ ...item }));

test.beforeEach(async ({ context, baseURL }) => {
  await signIn(context, baseURL!);
});

const table = (page: Page) => page.getByRole('table');
const rowOf = (page: Page, name: string) =>
  table(page)
    .getByRole('row')
    .filter({ has: page.getByText(name, { exact: true }) });
const rowNames = (page: Page): Promise<string[]> =>
  table(page)
    .getByRole('row')
    .evaluateAll((rows) =>
      rows.slice(1).map((row) => row.querySelectorAll('td, th')[2]?.textContent?.trim() ?? ''),
    );
const formDialog = (page: Page, title: string) => page.getByRole('dialog', { name: title });
const nameField = (dialog: Locator) => dialog.getByRole('textbox', { name: '이름' });
const iconField = (dialog: Locator) => dialog.getByLabel('아이콘 키');

async function openProject(page: Page) {
  await page.goto(UI_PATH);
  await expect(page.getByRole('heading', { level: 1, name: '프로젝트 기술스택' })).toBeVisible();
  await expect(table(page)).toBeVisible();
}

async function openCreate(page: Page) {
  await page.getByRole('button', { name: '새 기술' }).click();
  const dialog = formDialog(page, '새 기술');
  await expect(dialog).toBeVisible();
  return dialog;
}

test.describe('메뉴·표 (규약 7·10)', () => {
  test('프로젝트 그룹의 "기술스택"으로 /admin/tech-stacks/project에 가고, 그 그룹이 펼쳐지며 현재 위치가 표시된다', async ({
    page,
  }) => {
    await mockTechStackApi(page, { ABOUT: about(), PROJECT: project() });
    await page.goto('/admin/posts');
    await expect(groupButton(page, '프로젝트')).toHaveAttribute('aria-expanded', 'false');

    await clickMenu(page, '프로젝트', '기술스택');

    await page.waitForURL((url) => url.pathname === UI_PATH);
    await expect(page.getByRole('heading', { level: 1, name: '프로젝트 기술스택' })).toBeVisible();
    await expect(groupButton(page, '프로젝트')).toHaveAttribute('aria-expanded', 'true');
    await expect(menuLink(page, '프로젝트', '기술스택')).toHaveAttribute('aria-current', 'page');
    await expect(menuLink(page, 'About', '기술스택')).not.toHaveAttribute('aria-current', 'page');
  });

  test('표: 열 머리(Home 노출 없음)·서버 순서·slug·프로젝트 수와 프로젝트용 안내가 보이고 Home 스위치·메뉴 설정 안내는 없다', async ({
    page,
  }) => {
    await mockTechStackApi(page, { ABOUT: about(), PROJECT: project() });

    await openProject(page);

    await expect(table(page).getByRole('columnheader')).toHaveText([
      '순서',
      '로고',
      '이름',
      'slug',
      '프로젝트 수',
      '작업',
    ]);
    expect((await rowNames(page)).slice(0, 4)).toEqual([
      'Spring Boot',
      'PostgreSQL',
      'Docker',
      'Java',
    ]);
    await expect(rowOf(page, 'Spring Boot')).toContainText('spring-boot');
    await expect(rowOf(page, 'Spring Boot').getByRole('cell').nth(4)).toHaveText('4');
    await expect(rowOf(page, 'Docker').getByRole('cell').nth(4)).toHaveText('0');
    await expect(page.getByText(GUIDE)).toBeVisible();
    await expect(page.getByText(MENU_NOTICE)).toHaveCount(0);
    // 머리글의 테마 토글도 switch 역할이라 표 안으로 한정한다.
    await expect(table(page).getByRole('switch')).toHaveCount(0);
    await expect(page.getByText('Home 노출')).toHaveCount(0);
  });

  test('About 기술은 보이지 않고, 요청은 ?scope=PROJECT만 달아 한 번 나간다', async ({ page }) => {
    const api = await mockTechStackApi(page, { ABOUT: about(), PROJECT: project() });

    await openProject(page);

    const lists = api.calls.filter((call) => call.method === 'GET');
    expect(lists).toHaveLength(1);
    expect([...lists[0]!.query.entries()]).toEqual([['scope', 'PROJECT']]);
    await expect(page.getByText('TypeScript', { exact: true })).toHaveCount(0);
  });

  test('로그인하지 않으면 로그인 화면으로 간다', async ({ browser }) => {
    const anonymous = await browser.newContext();
    const page = await anonymous.newPage();

    await page.goto(UI_PATH);

    await page.waitForURL((url) => url.pathname === '/admin/login');
    await anonymous.close();
  });
});

test.describe('생성·편집·순서 (규약 8·10)', () => {
  test('새 기술: Home 노출 체크박스가 없고 본문은 { name, iconKey, scope: "PROJECT" }뿐이다(showOnHome 없음, CSRF 헤더 있음)', async ({
    page,
  }) => {
    const api = await mockTechStackApi(page, { ABOUT: about(), PROJECT: project() });
    await openProject(page);

    const dialog = await openCreate(page);
    await expect(dialog.getByRole('checkbox')).toHaveCount(0);
    await nameField(dialog).fill('  Kafka  ');
    await iconField(dialog).fill('apachekafka');
    await dialog.getByRole('button', { name: '저장' }).click();

    await expect(dialog).toBeHidden();
    await expect(
      page.locator('[aria-live="polite"]').filter({ hasText: TEXT.created }),
    ).toBeVisible();
    await expect(rowOf(page, 'Kafka')).toBeVisible();
    const [call] = api.changes();
    expect(call!.method).toBe('POST');
    expect(call!.scope).toBe('PROJECT');
    expect(call!.body).toEqual({ name: 'Kafka', iconKey: 'apachekafka', scope: 'PROJECT' });
    expect(call!.headers['x-requested-with']).toBe(CSRF_VALUE);
    expect(api.items('ABOUT')).toHaveLength(about().length);
  });

  test('편집: Home 노출 체크박스가 없고 이름만 바꾸면 { name }만 보낸다(showOnHome 없음)', async ({
    page,
  }) => {
    const api = await mockTechStackApi(page, { ABOUT: about(), PROJECT: project() });
    await openProject(page);

    await page.getByRole('button', { name: 'Docker 편집' }).click();
    const dialog = formDialog(page, '기술 편집');
    await expect(dialog.getByRole('checkbox')).toHaveCount(0);
    await nameField(dialog).fill('Docker Compose');
    await dialog.getByRole('button', { name: '저장' }).click();

    await expect(dialog).toBeHidden();
    await expect(rowOf(page, 'Docker Compose')).toBeVisible();
    expect(api.changes()[0]!.path).toBe(`${TECH_STACKS_API}/103`);
    expect(api.changes()[0]!.body).toEqual({ name: 'Docker Compose' });
  });

  test('순서 위·아래: ids 전체와 scope "PROJECT"를 보내고 표가 바뀐다', async ({ page }) => {
    const api = await mockTechStackApi(page, { ABOUT: about(), PROJECT: project() });
    await openProject(page);

    await page.getByRole('button', { name: 'PostgreSQL 위로 이동' }).click();

    await expect
      .poll(() => rowNames(page))
      .toEqual(['PostgreSQL', 'Spring Boot', 'Docker', 'Java', FIXED_PROJECT_TECH_STACKS[4]!.name]);
    expect(api.changes()[0]!.body).toEqual({ ids: [102, 101, 103, 104, 105], scope: 'PROJECT' });
    expect(api.items('ABOUT').map((item) => item.id)).toEqual(about().map((item) => item.id));
  });

  test('409 순서가 바뀌었으면 안내하고 본문 items로 목록을 바꾼다', async ({ page }) => {
    await mockTechStackApi(page, { ABOUT: about(), PROJECT: project() }, (call) =>
      call.method === 'PATCH' && call.path.endsWith('/order')
        ? {
            status: 409,
            body: conflictBody('TECH_STACK_ORDER_OUTDATED', {
              items: [makeTechStack(104, ['Java', 'java-project', 'java'], { sortOrder: 0 })],
            }),
          }
        : undefined,
    );
    await openProject(page);

    await page.getByRole('button', { name: 'PostgreSQL 위로 이동' }).click();

    await expect(page.getByRole('alert').filter({ hasText: TEXT.orderOutdated })).toBeVisible();
    await expect.poll(() => rowNames(page)).toEqual(['Java']);
  });

  test('409 이름 중복은 이름 필드 오류로 보이고 창은 그대로다', async ({ page }) => {
    await mockTechStackApi(page, { ABOUT: about(), PROJECT: project() }, (call) =>
      call.method === 'POST'
        ? { status: 409, body: errorBody(409, 'TECH_STACK_NAME_TAKEN') }
        : undefined,
    );
    await openProject(page);

    const dialog = await openCreate(page);
    await nameField(dialog).fill('Docker');
    await iconField(dialog).fill('docker');
    await dialog.getByRole('button', { name: '저장' }).click();

    await expect(dialog.getByText(TEXT.nameTaken)).toBeVisible();
    await expect(dialog).toBeVisible();
  });
});

test.describe('삭제 (규약 10)', () => {
  test('프로젝트가 연결된 기술은 확인창에 "프로젝트 <n>개에서 이 기술 표시가 빠집니다."가 적히고, 확인하면 지워진다', async ({
    page,
  }) => {
    const api = await mockTechStackApi(page, { ABOUT: about(), PROJECT: project() });
    await openProject(page);

    await page.getByRole('button', { name: 'PostgreSQL 삭제' }).click();
    const dialog = formDialog(page, TEXT.deleteTitle);
    await expect(dialog).toContainText(
      '프로젝트 6개에서 이 기술 표시가 빠집니다. "PostgreSQL" 기술을 삭제합니다. 되돌릴 수 없습니다.',
    );
    await dialog.getByRole('button', { name: '확인' }).click();

    await expect(rowOf(page, 'PostgreSQL')).toHaveCount(0);
    await expect(
      page.locator('[aria-live="polite"]').filter({ hasText: TEXT.deleted }),
    ).toBeVisible();
    expect(api.changes()[0]!.method).toBe('DELETE');
    expect(api.changes()[0]!.path).toBe(`${TECH_STACKS_API}/102`);
    expect(api.changes()[0]!.headers['x-requested-with']).toBe(CSRF_VALUE);
  });

  test('프로젝트가 없는 기술의 설명에는 프로젝트 문장이 없다', async ({ page }) => {
    await mockTechStackApi(page, { ABOUT: about(), PROJECT: project() });
    await openProject(page);

    await page.getByRole('button', { name: 'Docker 삭제' }).click();

    await expect(formDialog(page, TEXT.deleteTitle)).toContainText(
      '"Docker" 기술을 삭제합니다. 되돌릴 수 없습니다.',
    );
    await expect(formDialog(page, TEXT.deleteTitle)).not.toContainText('빠집니다');
  });
});

test.describe('두 화면은 서로 독립이다 (규약 8)', () => {
  test('메뉴로 두 화면을 오가면 각자 자기 목록만 보이고 각 화면의 요청은 자기 scope만 부른다', async ({
    page,
  }) => {
    const api = await mockTechStackApi(page, { ABOUT: about(), PROJECT: project() });
    await openProject(page);
    await expect(rowOf(page, 'Spring Boot')).toBeVisible();

    await clickMenu(page, 'About', '기술스택');
    await page.waitForURL((url) => url.pathname === ABOUT_PATH);
    await expect(page.getByRole('heading', { level: 1, name: 'About 기술스택' })).toBeVisible();
    await expect(rowOf(page, 'TypeScript')).toBeVisible();
    await expect(page.getByText('Spring Boot', { exact: true })).toHaveCount(0);

    await clickMenu(page, '프로젝트', '기술스택');
    await page.waitForURL((url) => url.pathname === UI_PATH);
    await expect(rowOf(page, 'Spring Boot')).toBeVisible();
    await expect(page.getByText('TypeScript', { exact: true })).toHaveCount(0);
    expect(new Set(api.calls.map((call) => call.scope))).toEqual(new Set(['ABOUT', 'PROJECT']));
  });

  test('About 화면의 늦은 목록 응답이 와도 그사이 열어 둔 프로젝트 화면은 바뀌지 않는다', async ({
    page,
  }) => {
    const api = await mockTechStackApi(page, { ABOUT: about(), PROJECT: project() });
    const releaseAbout = api.hold('ABOUT');
    await page.goto(ABOUT_PATH);
    await expect(page.getByRole('heading', { level: 1, name: 'About 기술스택' })).toBeVisible();
    await expect(table(page)).toHaveCount(0);

    await clickMenu(page, '프로젝트', '기술스택');
    await page.waitForURL((url) => url.pathname === UI_PATH);
    await expect(rowOf(page, 'Spring Boot')).toBeVisible();
    releaseAbout();
    await page.waitForLoadState('networkidle');

    expect((await rowNames(page)).slice(0, 2)).toEqual(['Spring Boot', 'PostgreSQL']);
    await expect(page.getByText('TypeScript', { exact: true })).toHaveCount(0);
  });

  test('프로젝트 화면에서 만든 기술은 About 화면에 나타나지 않는다', async ({ page }) => {
    await mockTechStackApi(page, { ABOUT: about(), PROJECT: project() });
    await openProject(page);
    const dialog = await openCreate(page);
    await nameField(dialog).fill('Kafka');
    await iconField(dialog).fill('apachekafka');
    await dialog.getByRole('button', { name: '저장' }).click();
    await expect(rowOf(page, 'Kafka')).toBeVisible();

    await clickMenu(page, 'About', '기술스택');

    await page.waitForURL((url) => url.pathname === ABOUT_PATH);
    await expect(rowOf(page, 'TypeScript')).toBeVisible();
    await expect(page.getByText('Kafka', { exact: true })).toHaveCount(0);
  });
});

test.describe('접근성·가로 넘침 (프로젝트 화면)', () => {
  for (const theme of THEMES) {
    test(`axe(${theme}): 목록·새 기술·삭제 확인창에 serious·critical 위반이 없다`, async ({
      page,
    }) => {
      await pinTheme(page, theme);
      await freezeColorTransitions(page);
      await page.setViewportSize({ width: 1440, height: 900 });
      await mockTechStackApi(page, { ABOUT: about(), PROJECT: project() });
      await openProject(page);
      await expect(table(page).locator('tbody td:nth-child(2) svg')).toHaveCount(4, {
        timeout: 15_000,
      });
      const list = await new AxeBuilder({ page }).analyze();

      const create = await openCreate(page);
      await nameField(create).fill('접근성 확인');
      await iconField(create).fill('react');
      const creating = await new AxeBuilder({ page }).analyze();
      await create.getByRole('button', { name: '취소' }).click();
      await expect(create).toBeHidden();

      await page.getByRole('button', { name: 'PostgreSQL 삭제' }).click();
      await expect(formDialog(page, TEXT.deleteTitle)).toBeVisible();
      const confirm = await new AxeBuilder({ page }).analyze();

      for (const { violations } of [list, creating, confirm]) {
        expect(violations.filter((v) => BLOCKING_IMPACTS.includes(v.impact ?? ''))).toEqual([]);
      }
    });
  }

  for (const width of WIDTHS) {
    test(`${width}px: 페이지가 가로로 넘치지 않는다(긴 이름 포함)`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await mockTechStackApi(page, { ABOUT: about(), PROJECT: project() });
      await openProject(page);

      const metrics = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));

      expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth);
    });
  }
});
