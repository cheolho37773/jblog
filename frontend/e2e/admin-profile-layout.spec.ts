import AxeBuilder from '@axe-core/playwright';
import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test';
import {
  ACCESS_COOKIE,
  ADMIN_JWT_ACCESS_DUMMY_FIXTURE,
  accessClaims,
  signAccessJwt,
} from './fixtures/admin-auth';
import { color, rectOf, right, bottom, type Rect } from './helpers/admin-table-layout';
import {
  FIXED_AVATAR_URL,
  FIXED_PROFILE,
  makeProfile,
  mockProfileApi,
  type MockProfile,
} from './helpers/profile-mock';
import { freezeColorTransitions, pinTheme, THEMES, type Theme } from './helpers/theme';

// M4-U8b ① 선작성: 관리자 프로필 화면의 새 배치와 Home 소개 영역 미리보기 (지시서 규약 1~12). prod 프로젝트, 프로필 API는 page.route 흉내.
// 배치·크기는 폭 5개 × Light, 색은 1440 두 테마. 스크린샷 비교는 CI 기준 이미지(admin-profile 10장)가 맡는다.
// 저장·검사·올리기·포커스·이탈은 admin-profile.spec.ts가 본다. 공개 Home과의 일치는 풀스택 admin-profile.spec.ts ⑤가 본다.
// 가정: 카드는 1px 테두리·radius 12 상자이고(AdminCard) 제목 h2를 담는다. 오른쪽 열 34%는 두 열 전체 폭(왼쪽 + 간격 + 오른쪽)의 비율이다.
// 가정: 소셜 링크 줄의 "종류" 칸은 한 줄일 때 폭 150, 삭제 버튼은 44 이상이다.

const UI_PATH = '/admin/profile';
const WIDTHS = [375, 768, 1024, 1440, 1920];
const LAPTOP = 1024;
const SIDE_MIN_WIDTH = 288;
const SIDE_RATIO = 0.34;
const COLUMN_GAP = 24;
const AVATAR_SIZE = 88;
const PREVIEW_RING = 122;
const PREVIEW_AVATAR = 112;
const PREVIEW_HEADLINE_SIZE = '26px';
const ROW_MIN_INNER = 480;
const KIND_WIDTH = 150;
const CONTROL_SIZE = 44;
const KIND_GAP_MAX = 12;
const OLD_FORM_MAX_WIDTH = 672;
const TOLERANCE = 3;
const PX = 1.5;
const BLOCKING_IMPACTS = ['serious', 'critical'];
const LIGHT: Theme = 'light';

const base = (extra: Partial<MockProfile> = {}): MockProfile =>
  makeProfile({
    avatarUrl: FIXED_AVATAR_URL,
    resumeUrl: 'https://example.com/files/resume.pdf',
    socialLinks: [
      { type: 'github', url: 'https://github.com/example' },
      { type: 'linkedin', url: 'https://www.linkedin.com/in/example' },
    ],
    ...extra,
  });

async function signIn(context: BrowserContext, baseURL: string): Promise<void> {
  const token = signAccessJwt(accessClaims(), ADMIN_JWT_ACCESS_DUMMY_FIXTURE);
  await context.addCookies([
    { name: ACCESS_COOKIE, value: token, url: baseURL, httpOnly: true, sameSite: 'Lax' },
  ]);
}

test.beforeEach(async ({ context, baseURL }) => {
  await signIn(context, baseURL!);
});

const field = (page: Page, name: string) => page.getByRole('textbox', { name, exact: true });
const saveButton = (page: Page) => page.getByRole('button', { name: /^저장( 중…)?$/ });
const group = (page: Page, name: string) => page.getByRole('group', { name });
const preview = (page: Page) => page.getByTestId('profile-preview');
const previewSection = (page: Page) =>
  page.getByRole('region', { name: 'Home 소개 영역 미리보기' });
const aside = (page: Page) => page.getByRole('complementary', { name: '미리보기와 이력서' });
const cardHeading = (page: Page, name: string) =>
  page.getByRole('heading', { level: 2, name, exact: true });

/** 제목(h2)을 담은 1px 테두리·radius 12 상자. 구조에 기대지 않고 모양으로 찾는다. */
async function cardOf(page: Page, name: string): Promise<Locator> {
  const mark = await cardHeading(page, name).evaluate((element) => {
    for (let box = element.parentElement; box; box = box.parentElement) {
      const style = getComputedStyle(box);
      const bordered = ['top', 'right', 'bottom', 'left'].every(
        (side) => style.getPropertyValue(`border-${side}-width`) === '1px',
      );
      if (!bordered || style.borderTopLeftRadius !== '12px') continue;
      box.dataset.testBox ??= Math.random().toString(36).slice(2);
      return box.dataset.testBox;
    }
    return null;
  });
  expect(mark, `"${name}" 카드(1px 테두리·radius 12)`).not.toBeNull();
  return page.locator(`[data-test-box="${mark}"]`);
}

/** 카드 안쪽 폭(테두리·안쪽 여백을 뺀 값). 컨테이너 쿼리 기준이다. */
async function innerWidthOf(card: Locator): Promise<number> {
  return card.evaluate((element) => {
    const style = getComputedStyle(element);
    const edge = (name: string) => parseFloat(style.getPropertyValue(name)) || 0;
    return (
      element.getBoundingClientRect().width -
      edge('padding-left') -
      edge('padding-right') -
      edge('border-left-width') -
      edge('border-right-width')
    );
  });
}

async function open(page: Page, width: number, profile: MockProfile | null = base()) {
  await page.setViewportSize({ width, height: 900 });
  const api = await mockProfileApi(page, profile);
  await page.goto(UI_PATH);
  await expect(page.getByRole('heading', { level: 1, name: '프로필' })).toBeVisible();
  if (profile) await expect(field(page, '이름')).toBeVisible();
  return api;
}

async function expectNoHorizontalOverflow(page: Page, label: string) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(scrollWidth, `${label}: 가로로 넘치지 않는다`).toBeLessThanOrEqual(innerWidth);
}

const middleY = (rect: Rect) => rect.y + rect.height / 2;

test.describe('좁은 오른쪽 열의 다듬기', () => {
  test('1024px: 짧은 파일 이름은 이력서 상자에서 한 줄이다', async ({ page }) => {
    await open(page, LAPTOP);
    const { height, lineHeight } = await group(page, '이력서')
      .getByText('resume.pdf', { exact: true })
      .evaluate((element) => ({
        height: element.getBoundingClientRect().height,
        lineHeight: parseFloat(getComputedStyle(element).lineHeight),
      }));
    expect(height).toBeLessThan(lineHeight * 1.5);
  });

  test('미리보기의 두 버튼 모양은 높이와 글자 줄이 같다', async ({ page }) => {
    await open(page, 1440);
    const projects = await rectOf(preview(page).getByText('프로젝트 보기', { exact: true }));
    const posts = await rectOf(preview(page).getByText('기술 글 읽기', { exact: true }));
    expect(Math.abs(projects.height - posts.height)).toBeLessThanOrEqual(PX);
    expect(Math.abs(projects.y - posts.y)).toBeLessThanOrEqual(PX);
    await expect(preview(page).getByText('기술 글 읽기', { exact: true })).toHaveCSS(
      'border-top-width',
      '2px',
    );
  });

  test('미리보기 소개문은 적은 줄바꿈대로 줄을 나눈다', async ({ page }) => {
    await open(page, 1440, base({ intro: '첫 줄\n둘째 줄' }));
    const { height, lineHeight } = await preview(page)
      .getByText('첫 줄 둘째 줄', { exact: true })
      .evaluate((element) => ({
        height: element.getBoundingClientRect().height,
        lineHeight: parseFloat(getComputedStyle(element).lineHeight),
      }));
    expect(height).toBeGreaterThan(lineHeight * 1.5);
  });
});

test.describe('제목 줄 (규약 1)', () => {
  for (const width of WIDTHS) {
    test(`${width}px: h1 "프로필"·안내 문구가 왼쪽, "저장"(primary·Check·submit)은 같은 줄 오른쪽에 있고 줄을 바꾸지 않는다`, async ({
      page,
    }) => {
      await pinTheme(page, LIGHT);
      await open(page, width);
      const heading = page.getByRole('heading', { level: 1, name: '프로필' });
      const help = page.getByText('입력하는 동안 Home 소개 영역의 모습을 미리 볼 수 있습니다.');
      const save = saveButton(page);

      await expect(heading).toHaveClass(/text-admin-title/);
      await expect(help).toBeVisible();
      await expect(save).toHaveAttribute('type', 'submit');
      await expect(save.locator('svg')).toHaveCount(1);
      const [h, d, s] = [await rectOf(heading), await rectOf(help), await rectOf(save)];
      expect(s.x, '저장은 제목보다 오른쪽').toBeGreaterThan(right(h) - PX);
      expect(s.y, '제목 줄 안에서 시작').toBeLessThan(bottom(d));
      expect(bottom(s), '안내 문구 위로 올라가지 않는다').toBeGreaterThan(h.y);
      expect(s.height, '저장 높이').toBeGreaterThanOrEqual(CONTROL_SIZE - 0.5);
      await expectNoHorizontalOverflow(page, '제목 줄');
      const bg = await save.evaluate((element) => getComputedStyle(element).backgroundColor);
      expect(bg, '채운(primary) 버튼').not.toBe('rgba(0, 0, 0, 0)');
    });
  }

  test('결과 안내와 "아직 프로필이 없습니다…"는 제목 줄 바로 아래, 첫 카드 위에 있다', async ({
    page,
  }) => {
    await open(page, 1440, null);
    const save = await rectOf(saveButton(page));
    const notFound = await rectOf(
      page.getByText('아직 프로필이 없습니다. 저장하면 공개 화면에 표시됩니다.'),
    );
    const firstCard = await rectOf(await cardOf(page, '아바타'));

    expect(notFound.y).toBeGreaterThanOrEqual(bottom(save) - PX);
    expect(bottom(notFound)).toBeLessThanOrEqual(firstCard.y + PX);
  });

  test('저장 결과 안내(바뀐 내용 없음)도 제목 줄 아래, 카드 위에 나온다', async ({ page }) => {
    await open(page, 1440);

    await saveButton(page).click();

    const notice = page.locator('main p[aria-live="polite"]').filter({
      hasText: '바뀐 내용이 없습니다.',
    });
    await expect(notice).toBeVisible();
    const [n, s, c] = [
      await rectOf(notice),
      await rectOf(saveButton(page)),
      await rectOf(await cardOf(page, '아바타')),
    ];
    expect(n.y).toBeGreaterThanOrEqual(bottom(s) - PX);
    expect(bottom(n)).toBeLessThanOrEqual(c.y + PX);
  });

  test('불러오는 중·실패 화면에는 h1만 있고 "저장"이 없다', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockProfileApi(page, base(), (call) =>
      call.method === 'GET' ? { status: 500, body: { code: 'INTERNAL_ERROR' } } : undefined,
    );
    await page.goto(UI_PATH);

    await expect(page.getByRole('heading', { level: 1, name: '프로필' })).toBeVisible();
    await expect(page.getByRole('alert').filter({ hasText: '불러오지 못했습니다' })).toBeVisible();
    await expect(saveButton(page)).toHaveCount(0);
    await expect(preview(page)).toHaveCount(0);
  });
});

test.describe('두 열 배치 (규약 2·3)', () => {
  for (const width of WIDTHS) {
    const twoColumns = width >= LAPTOP;
    test(`${width}px: ${twoColumns ? '오른쪽 34%(최소 288)·간격 24, 왼쪽 카드 4장 세로 순서' : '한 열이고 왼쪽 열이 먼저'}이며 가로로 넘치지 않는다`, async ({
      page,
    }) => {
      await pinTheme(page, LIGHT);
      await open(page, width);
      const left = {
        avatar: await rectOf(await cardOf(page, '아바타')),
        basics: await rectOf(await cardOf(page, '기본 정보')),
        intro: await rectOf(await cardOf(page, '소개')),
        links: await rectOf(await cardOf(page, '소셜 링크')),
      };
      const previewCard = await rectOf(await cardOf(page, 'Home 소개 영역 미리보기'));
      const resumeCard = await rectOf(await cardOf(page, '이력서'));
      const column = await rectOf(aside(page));

      // 왼쪽 카드 순서: 아바타 → 기본 정보 → 소개 → 소셜 링크
      expect(left.avatar.y).toBeLessThan(left.basics.y);
      expect(left.basics.y).toBeLessThan(left.intro.y);
      expect(left.intro.y).toBeLessThan(left.links.y);
      for (const card of [left.basics, left.intro, left.links]) {
        expect(Math.abs(card.x - left.avatar.x), '왼쪽 카드 왼쪽 맞춤').toBeLessThanOrEqual(PX);
        expect(Math.abs(card.width - left.avatar.width), '왼쪽 카드 폭').toBeLessThanOrEqual(PX);
      }
      // 오른쪽: 미리보기 → 이력서
      expect(previewCard.y).toBeLessThan(resumeCard.y);
      expect(Math.abs(previewCard.x - resumeCard.x)).toBeLessThanOrEqual(PX);
      expect(Math.abs(previewCard.width - resumeCard.width)).toBeLessThanOrEqual(PX);

      if (twoColumns) {
        const row = right(column) - left.avatar.x;
        const expected = Math.max(SIDE_MIN_WIDTH, row * SIDE_RATIO);
        expect(Math.abs(column.width - expected), '오른쪽 열 폭').toBeLessThanOrEqual(TOLERANCE);
        expect(
          Math.abs(column.x - right(left.avatar) - COLUMN_GAP),
          '열 간격 24',
        ).toBeLessThanOrEqual(TOLERANCE);
        expect(column.y, '카드가 나란히').toBeLessThan(left.links.y);
        expect(Math.abs(previewCard.y - left.avatar.y), '첫 카드 높이 맞춤').toBeLessThanOrEqual(
          TOLERANCE,
        );
        // 지금의 폼 최대 폭(max-w-2xl, 672)은 없다.
        if (width >= 1440) expect(left.avatar.width).toBeGreaterThan(OLD_FORM_MAX_WIDTH);
      } else {
        expect(column.y, '한 열: 왼쪽 열 다음').toBeGreaterThanOrEqual(bottom(left.links) - PX);
        expect(Math.abs(column.x - left.avatar.x)).toBeLessThanOrEqual(PX);
        expect(Math.abs(column.width - left.avatar.width)).toBeLessThanOrEqual(PX);
      }
      await expectNoHorizontalOverflow(page, `${width}`);
    });
  }

  test('카드 제목 h2(아바타·기본 정보·소개·소셜 링크·이력서)와 영역 이름이 있고 범례는 보이지 않는다', async ({
    page,
  }) => {
    await open(page, 1440);

    for (const name of ['아바타', '기본 정보', '소개', '소셜 링크', '이력서']) {
      await expect(cardHeading(page, name)).toBeVisible();
    }
    await expect(
      page.getByRole('heading', { level: 2, name: 'Home 소개 영역 미리보기' }),
    ).toBeVisible();
    await expect(previewSection(page)).toHaveCount(1);
    await expect(aside(page)).toBeVisible();
    for (const name of ['아바타', '이력서', '소셜 링크']) {
      const legend = group(page, name).locator('legend');
      const box = await legend.boundingBox();
      expect(
        box === null || (box.width <= 1 && box.height <= 1),
        `${name} 범례는 시각적으로 숨김`,
      ).toBe(true);
    }
  });

  test('이력서 카드 안에 "PDF 올리기"(카드 폭 전체)가 있고 입력은 그 아래에 있다', async ({
    page,
  }) => {
    await open(page, 1440);
    const card = await rectOf(await cardOf(page, '이력서'));
    const upload = group(page, '이력서').getByRole('button', { name: 'PDF 올리기' });
    const [u, input] = [await rectOf(upload), await rectOf(field(page, '이력서 URL'))];

    expect(u.width, '카드 폭 전체').toBeGreaterThan(card.width - 2 * 21 - TOLERANCE);
    expect(input.y).toBeGreaterThanOrEqual(bottom(u) - PX);
    await expect(upload.locator('svg')).toHaveCount(1);
  });
});

test.describe('아바타 카드 (규약 4)', () => {
  test('왼쪽에 88 원형 미리보기, 오른쪽에 버튼과 "아바타 URL"', async ({ page }) => {
    await open(page, 1440);
    const avatar = group(page, '아바타');
    const image = avatar.getByRole('img', { name: '아바타 미리보기' });
    await expect
      .poll(() => image.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0))
      .toBe(true);
    const [img, pick, url] = [
      await rectOf(image),
      await rectOf(avatar.getByRole('button', { name: '이미지 선택' })),
      await rectOf(field(page, '아바타 URL')),
    ];

    expect(Math.abs(img.width - AVATAR_SIZE)).toBeLessThanOrEqual(PX);
    expect(Math.abs(img.height - AVATAR_SIZE)).toBeLessThanOrEqual(PX);
    expect(pick.x, '버튼은 그림 오른쪽').toBeGreaterThanOrEqual(right(img) - PX);
    expect(url.x, '입력은 그림 오른쪽').toBeGreaterThanOrEqual(right(img) - PX);
    expect(url.y, '입력은 버튼 아래').toBeGreaterThanOrEqual(bottom(pick) - PX);
    expect(pick.height).toBeGreaterThanOrEqual(CONTROL_SIZE - 0.5);
  });

  test('값이 없으면 같은 크기(88)의 점선 원이 왼쪽에 있고 안내가 보인다', async ({ page }) => {
    await open(page, 1440, base({ avatarUrl: null }));
    const avatar = group(page, '아바타');
    const dashed = avatar.locator('[class*="border-dashed"]');
    await expect(dashed).toHaveCount(1);
    const [circle, url] = [await rectOf(dashed), await rectOf(field(page, '아바타 URL'))];

    expect(Math.abs(circle.width - AVATAR_SIZE)).toBeLessThanOrEqual(PX);
    expect(Math.abs(circle.height - AVATAR_SIZE)).toBeLessThanOrEqual(PX);
    expect(url.x).toBeGreaterThanOrEqual(right(circle) - PX);
    expect(await dashed.evaluate((el) => getComputedStyle(el).borderTopLeftRadius)).toMatch(
      /50%|\d{2,}px/,
    );
    await expect(avatar.getByText('이미지를 넣지 않으면 이름 첫 글자가 보입니다.')).toBeVisible();
  });
});

test.describe('소셜 링크 줄 (규약 5)', () => {
  for (const width of WIDTHS) {
    test(`${width}px: 카드 안쪽 폭이 480 이상이면 한 줄(종류 150·주소·삭제), 아니면 종류·삭제가 윗줄이고 주소가 아랫줄`, async ({
      page,
    }) => {
      await open(page, width);
      const inner = await innerWidthOf(await cardOf(page, '소셜 링크'));
      test.skip(Math.abs(inner - ROW_MIN_INNER) <= TOLERANCE, '경계값은 판정하지 않는다');
      const links = group(page, '소셜 링크');
      const kind = await rectOf(links.getByRole('combobox', { name: '1번째 링크 종류' }));
      const url = await rectOf(links.getByRole('textbox', { name: '1번째 링크 주소' }));
      const remove = await rectOf(links.getByRole('button', { name: '1번째 링크 삭제' }));

      expect(remove.width, '삭제 버튼 폭').toBeGreaterThanOrEqual(CONTROL_SIZE - 0.5);
      expect(remove.height, '삭제 버튼 높이').toBeGreaterThanOrEqual(CONTROL_SIZE - 0.5);
      if (inner >= ROW_MIN_INNER) {
        expect(Math.abs(kind.width - KIND_WIDTH), '종류 폭 150').toBeLessThanOrEqual(PX);
        expect(url.x).toBeGreaterThanOrEqual(right(kind) - PX);
        expect(remove.x).toBeGreaterThanOrEqual(right(url) - PX);
        expect(Math.abs(middleY(url) - middleY(kind)), '한 줄').toBeLessThanOrEqual(TOLERANCE * 2);
        expect(Math.abs(middleY(remove) - middleY(kind)), '한 줄').toBeLessThanOrEqual(
          TOLERANCE * 2,
        );
      } else {
        expect(Math.abs(middleY(remove) - middleY(kind)), '윗줄: 종류·삭제').toBeLessThanOrEqual(
          TOLERANCE * 2,
        );
        expect(remove.x).toBeGreaterThanOrEqual(right(kind) - PX);
        expect(url.y, '아랫줄: 주소').toBeGreaterThanOrEqual(bottom(kind) - PX);
        expect(url.x + url.width, '주소는 카드 안').toBeLessThanOrEqual(width);
        expect(Math.abs(url.width - inner), '주소는 카드 폭 전체').toBeLessThanOrEqual(TOLERANCE);
        expect(Math.abs(right(remove) - right(url)), '삭제는 줄의 오른쪽 끝').toBeLessThanOrEqual(
          TOLERANCE,
        );
        expect(right(kind), '종류는 삭제 앞까지 채운다').toBeGreaterThanOrEqual(
          remove.x - KIND_GAP_MAX,
        );
      }
    });
  }

  test('보이는 라벨 "종류"·"주소"가 줄마다 있고 선택 상자는 입력칸 모양(§5.10)이다', async ({
    page,
  }) => {
    await open(page, 1440);
    const links = group(page, '소셜 링크');

    await expect(links.getByText('종류', { exact: true })).toHaveCount(2);
    await expect(links.getByText('주소', { exact: true })).toHaveCount(2);
    const kind = links.getByRole('combobox', { name: '1번째 링크 종류' });
    const input = field(page, '1번째 링크 주소');
    const styleOf = (locator: Locator) =>
      locator.evaluate((el) => {
        const style = getComputedStyle(el);
        return {
          radius: style.borderTopLeftRadius,
          border: style.borderTopWidth,
          bg: style.backgroundColor,
          height: Math.round(el.getBoundingClientRect().height),
        };
      });
    expect(await styleOf(kind)).toEqual(await styleOf(input));
  });

  test('삭제 버튼은 아이콘(Trash2)이고 "링크 추가"는 보조 버튼(Plus 아이콘)이다', async ({
    page,
  }) => {
    await open(page, 1440);
    const links = group(page, '소셜 링크');

    await expect(links.getByRole('button', { name: '1번째 링크 삭제' }).locator('svg')).toHaveCount(
      1,
    );
    await expect(links.getByRole('button', { name: '링크 추가' }).locator('svg')).toHaveCount(1);
  });
});

test.describe('이력서 카드 (규약 6)', () => {
  test('열 수 있는 주소면 1px admin-line 상자에 문서 아이콘·파일 이름·"외부 주소"·열기·지우기 아이콘 버튼(44)', async ({
    page,
  }) => {
    await pinTheme(page, LIGHT);
    await open(page, 1440);
    const resume = group(page, '이력서');
    const name = resume.getByText('resume.pdf', { exact: true });
    await expect(name).toBeVisible();
    await expect(resume.getByText('외부 주소', { exact: true })).toBeVisible();
    const box = await name.evaluate((element) => {
      for (let node = element.parentElement; node; node = node.parentElement) {
        const style = getComputedStyle(node);
        if (style.borderTopWidth === '1px' && style.borderTopStyle === 'solid') {
          return { color: style.borderTopColor, found: true };
        }
      }
      return { color: '', found: false };
    });
    expect(box.found, '파일 상자(1px 테두리)').toBe(true);
    expect(box.color).toBe(color('adminLine', LIGHT));
    const open_ = resume.getByRole('link', { name: /^이력서 열기/ });
    const clear = resume.getByRole('button', { name: '이력서 지우기' });
    for (const control of [open_, clear]) {
      const rect = await rectOf(control);
      expect(rect.width).toBeGreaterThanOrEqual(CONTROL_SIZE - 0.5);
      expect(rect.height).toBeGreaterThanOrEqual(CONTROL_SIZE - 0.5);
      await expect(control.locator('svg')).toHaveCount(1);
    }
  });

  test('/uploads/ 주소는 "올린 파일"이고 열 수 없는 값이면 상자가 없다', async ({ page }) => {
    await open(page, 1440, base({ resumeUrl: '/uploads/2026/12/My%20Resume.pdf' }));
    const resume = group(page, '이력서');
    await expect(resume.getByText('My Resume.pdf', { exact: true })).toBeVisible();
    await expect(resume.getByText('올린 파일', { exact: true })).toBeVisible();

    await field(page, '이력서 URL').fill('javascript:alert(1)');

    await expect(resume.getByText('My Resume.pdf')).toHaveCount(0);
    await expect(resume.getByRole('link', { name: /^이력서 열기/ })).toHaveCount(0);
    await expect(resume.getByRole('button', { name: '이력서 지우기' })).toHaveCount(0);
  });

  test('긴 파일 이름은 줄을 바꾸고 카드 밖으로 넘치지 않는다', async ({ page }) => {
    const longName = `${'가'.repeat(120)}.pdf`;
    await open(page, 375, base({ resumeUrl: `https://example.com/${longName}` }));
    const name = group(page, '이력서').getByText(longName, { exact: true });
    const card = await rectOf(await cardOf(page, '이력서'));
    const rect = await rectOf(name);

    expect(right(rect)).toBeLessThanOrEqual(right(card) + PX);
    expect(rect.height, '두 줄 이상').toBeGreaterThan(30);
    await expectNoHorizontalOverflow(page, '긴 파일 이름');
  });
});

test.describe('Home 소개 영역 미리보기 (규약 8~12)', () => {
  test('원 122 안에 아바타 112, 헤드라인(text-admin-title 26px·가운데) → 소개문 → 버튼 글자 → 보조 링크 순서다', async ({
    page,
  }) => {
    await pinTheme(page, LIGHT);
    await open(page, 1440);
    const picture = preview(page);
    await expect(previewSection(page)).toContainText('Home 소개 영역 미리보기');
    const sizes = await picture.evaluate(
      (root, [ring, inner]) => {
        const found = { ring: false, inner: false };
        for (const element of root.querySelectorAll<HTMLElement>('*')) {
          const { width, height } = element.getBoundingClientRect();
          const radius = getComputedStyle(element).borderTopLeftRadius;
          const round = radius === '50%' || parseFloat(radius) >= 50;
          if (round && Math.abs(width - ring!) <= 2 && Math.abs(height - ring!) <= 2) {
            found.ring = true;
          }
          if (round && Math.abs(width - inner!) <= 2 && Math.abs(height - inner!) <= 2) {
            found.inner = true;
          }
        }
        return found;
      },
      [PREVIEW_RING, PREVIEW_AVATAR],
    );
    expect(sizes, '그라디언트 원 122 안에 아바타 112').toEqual({ ring: true, inner: true });

    const headline = picture.locator('.text-admin-title');
    const style = await headline.evaluate((el) => {
      const computed = getComputedStyle(el);
      return { size: computed.fontSize, align: computed.textAlign };
    });
    expect(style).toEqual({ size: PREVIEW_HEADLINE_SIZE, align: 'center' });
    const order = [
      '안녕하세요',
      '소개문입니다',
      '프로젝트 보기',
      '기술 글 읽기',
      '이력서 다운로드',
      '연락하기',
    ];
    const positions: number[] = [];
    for (const text of order) {
      const target = picture.getByText(text).first();
      await expect(target, text).toBeVisible();
      positions.push((await rectOf(target)).y);
    }
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });

  for (const theme of THEMES) {
    test(`색은 관리자 테마를 따른다 (${theme}): 헤드라인 strong, 소개문 body`, async ({ page }) => {
      await pinTheme(page, theme);
      await freezeColorTransitions(page);
      await open(page, 1440);
      const picture = preview(page);

      const [headline, intro] = await Promise.all([
        picture.locator('.text-admin-title').evaluate((el) => getComputedStyle(el).color),
        picture
          .getByText('소개문입니다', { exact: false })
          .first()
          .evaluate((el) => getComputedStyle(el).color),
      ]);

      expect(headline).toBe(color('strong', theme));
      expect(intro).toBe(color('body', theme));
    });
  }

  test('입력하는 대로 바로 바뀌고 요청은 하나도 나가지 않는다', async ({ page }) => {
    const api = await open(page, 1440);
    const requests: string[] = [];
    page.on('request', (request) => {
      const { pathname } = new URL(request.url());
      if (pathname.startsWith('/api/admin/profile') || pathname.startsWith('/api/admin/media')) {
        requests.push(`${request.method()} ${pathname}`);
      }
    });
    const picture = preview(page);

    await field(page, 'Hero 헤드라인').fill('새 **강조** 헤드라인\n둘째 줄');
    await expect(picture.locator('.text-admin-title')).toContainText('새 강조 헤드라인');
    await expect(picture.locator('.text-gradient-primary')).toHaveText('강조');
    await field(page, '소개문').fill('새로 쓴 소개문');
    await expect(picture).toContainText('새로 쓴 소개문');
    await field(page, '이름').fill('박민준');
    await field(page, '아바타 URL').fill('');
    await expect(picture).toContainText('박');
    await field(page, '이력서 URL').fill('');
    await expect(picture).not.toContainText('이력서 다운로드');
    await field(page, '이력서 URL').fill('https://example.com/r.pdf');
    await expect(picture).toContainText('이력서 다운로드');
    await page.waitForTimeout(300);

    expect(requests).toEqual([]);
    expect(api.saves()).toEqual([]);
  });

  test('비어 있으면 안내 문구가 muted로 보이고 값을 넣으면 사라진다', async ({ page }) => {
    await pinTheme(page, LIGHT);
    await open(page, 1440, base({ headline: '', intro: '' }));
    const picture = preview(page);
    const hint = picture.getByText('헤드라인을 입력하면 여기에 보입니다.');
    const introHint = picture.getByText('소개문을 입력하면 여기에 보입니다.');

    await expect(hint).toBeVisible();
    await expect(introHint).toBeVisible();
    expect(await hint.evaluate((el) => getComputedStyle(el).color)).toBe(color('muted', LIGHT));
    expect(await introHint.evaluate((el) => getComputedStyle(el).color)).toBe(
      color('muted', LIGHT),
    );
    await field(page, 'Hero 헤드라인').fill('채웠다');
    await expect(hint).toHaveCount(0);
  });

  test('inert라 클릭·Tab이 닿지 않는다: "프로젝트 보기"를 눌러도 이동·포커스·새 탭이 없다', async ({
    page,
    context,
  }) => {
    await open(page, 1440);
    await expect(preview(page)).toHaveAttribute('inert', '');
    const target = await rectOf(preview(page).getByText('프로젝트 보기').first());
    const before = page.url();

    await page.mouse.click(target.x + target.width / 2, target.y + target.height / 2);
    await page.mouse.click(target.x + 4, target.y + 4);

    expect(page.url()).toBe(before);
    expect(context.pages()).toHaveLength(1);
    const inside = await page.evaluate(
      () => document.activeElement?.closest('[data-testid="profile-preview"]') !== null,
    );
    expect(inside).toBe(false);
    await expect(
      preview(page).locator('a, button, input, [tabindex], h1, h2, h3, h4, h5, h6'),
    ).toHaveCount(0);
    await expect(preview(page).getByRole('link')).toHaveCount(0);
  });

  test('"프로젝트 보기"·"기술 글 읽기" 등은 접근성 트리의 링크·버튼에 없다', async ({ page }) => {
    await open(page, 1440);

    for (const name of ['프로젝트 보기', '기술 글 읽기', '연락하기']) {
      await expect(page.getByRole('link', { name })).toHaveCount(0);
      await expect(page.getByRole('button', { name })).toHaveCount(0);
    }
  });

  test('저장하면 미리보기는 폼 값과 같고, 저장이 실패해도 입력값 그대로다', async ({ page }) => {
    let fail = true;
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockProfileApi(page, base(), (call) =>
      call.method === 'PUT' && fail ? { status: 500, body: { code: 'INTERNAL_ERROR' } } : undefined,
    );
    await page.goto(UI_PATH);
    await expect(field(page, '이름')).toBeVisible();
    await field(page, 'Hero 헤드라인').fill('**실패해도** 유지');

    await saveButton(page).click();

    await expect(page.getByRole('alert').filter({ hasText: '저장하지 못했습니다' })).toBeVisible();
    await expect(preview(page).locator('.text-gradient-primary')).toHaveText('실패해도');
    await expect(field(page, 'Hero 헤드라인')).toHaveValue('**실패해도** 유지');
    fail = false;
    await saveButton(page).click();
    await expect(page.locator('main p[aria-live="polite"]')).toHaveText('프로필을 저장했습니다.');
    await expect(preview(page).locator('.text-gradient-primary')).toHaveText('실패해도');
  });
});

test.describe('넘침 (규약 2·12): 긴 값', () => {
  for (const width of WIDTHS) {
    test(`${width}px: 긴 단어·긴 소개문·긴 이름·긴 주소도 카드·화면 밖으로 넘치지 않는다`, async ({
      page,
    }) => {
      const long = (ch: string) => ch.repeat(190);
      await open(
        page,
        width,
        base({
          name: long('N'),
          headline: long('H'),
          intro: `${long('I')}\n${'긴소개문 '.repeat(60)}`,
          resumeUrl: `https://example.com/${'r'.repeat(200)}.pdf`,
          avatarUrl: null,
        }),
      );

      await expectNoHorizontalOverflow(page, `${width} 긴 값`);
      const section = await rectOf(await cardOf(page, 'Home 소개 영역 미리보기'));
      const overflowing = await preview(page).evaluate((root, limit) => {
        return [...root.querySelectorAll<HTMLElement>('*')]
          .filter((element) => element.getBoundingClientRect().right > limit + 1)
          .map((element) => element.className);
      }, right(section));
      expect(overflowing, '미리보기 안의 요소가 카드 밖으로 나가지 않는다').toEqual([]);
      for (const card of ['기본 정보', '소개', '이력서']) {
        const rect = await rectOf(await cardOf(page, card));
        expect(right(rect), `${card} 카드가 화면 안`).toBeLessThanOrEqual(width + PX);
      }
    });
  }
});

test.describe('터치 크기 (규약, UI §4.2)', () => {
  test('1440: 조작 버튼·링크·입력은 높이 44 이상이다', async ({ page }) => {
    await open(page, 1440);
    const targets: Locator[] = [
      saveButton(page),
      group(page, '아바타').getByRole('button', { name: '이미지 선택' }),
      group(page, '아바타').getByRole('button', { name: '아바타 지우기' }),
      group(page, '이력서').getByRole('button', { name: 'PDF 올리기' }),
      group(page, '이력서').getByRole('button', { name: '이력서 지우기' }),
      group(page, '이력서').getByRole('link', { name: /^이력서 열기/ }),
      group(page, '소셜 링크').getByRole('button', { name: '링크 추가' }),
      group(page, '소셜 링크').getByRole('button', { name: '1번째 링크 삭제' }),
      group(page, '소셜 링크').getByRole('combobox', { name: '1번째 링크 종류' }),
      field(page, '이름'),
      field(page, '1번째 링크 주소'),
    ];
    for (const target of targets) {
      const rect = await rectOf(target);
      expect(rect.height, await target.innerText().catch(() => 'control')).toBeGreaterThanOrEqual(
        CONTROL_SIZE - 0.5,
      );
    }
  });
});

test.describe('접근성 (Light·Dark)', () => {
  for (const theme of THEMES) {
    test(`axe(${theme}): 값이 있는 화면·비어 있는 미리보기·이력서 상자·좁은 폭에 serious·critical 위반이 없다`, async ({
      page,
    }) => {
      await pinTheme(page, theme);
      await freezeColorTransitions(page);
      await open(page, 1440, { ...FIXED_PROFILE });
      const filled = await new AxeBuilder({ page }).analyze();

      await field(page, 'Hero 헤드라인').fill('');
      await field(page, '소개문').fill('');
      await field(page, '이름').fill('');
      await field(page, '아바타 URL').fill('');
      await expect(preview(page)).toContainText('헤드라인을 입력하면 여기에 보입니다.');
      const empty = await new AxeBuilder({ page }).analyze();

      await page.setViewportSize({ width: 375, height: 800 });
      await expect(preview(page)).toBeVisible();
      const narrow = await new AxeBuilder({ page }).analyze();

      for (const { violations } of [filled, empty, narrow]) {
        expect(violations.filter((v) => BLOCKING_IMPACTS.includes(v.impact ?? ''))).toEqual([]);
      }
    });
  }
});
