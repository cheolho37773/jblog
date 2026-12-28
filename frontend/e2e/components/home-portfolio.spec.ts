import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import {
  freezeColorTransitions,
  pinTheme,
  THEMES,
  waitForFonts,
  type Theme,
} from '../helpers/theme';
import { wordsBrokenDespiteFitting } from '../helpers/word-wrap';

// M4-05c ① 선작성: /dev/home-portfolio (HomePortfolio 예시 데이터) 간격·폭·열 수·앵커·접근성·넘침.
// 지시서 동작 규약 4·8~14·17. 기본은 전체(기술 5개·프로젝트 4개), ?case=minimal은 아바타·이력서 없음·모르는 아이콘 1개·프로젝트 0개.
// 측정은 "섹션 덩어리" 기준이다: 각 섹션(Hero·기술 로고·대표 프로젝트)의 가장 바깥 요소(이웃 섹션을 포함하지 않는 가장 큰 조상) 경계로 잰다.
// 페이지가 약속해야 하는 것: 예시를 감싸는 요소에 data-testid="home-portfolio-preview", 그 안에서 HomePortfolio만 그린다(h1은 헤드라인 하나).

const PAGE_PATH = '/dev/home-portfolio';
const MINIMAL_PATH = `${PAGE_PATH}?case=minimal`;
const PREVIEW = '[data-testid="home-portfolio-preview"]';
const TOLERANCE = 0.5;
const VIEWPORT_HEIGHT = 900;
const BLOCKING_IMPACTS = ['serious', 'critical'];

const SECTION_MAX_WIDTH = 810;
const INTRO_MAX_WIDTH = 680;
const HERO_TO_TECH_GAP = 88;
const BLOCK_GAP = 80;
const AVATAR_CIRCLE = 200;
const AVATAR_SIZE = 184;
const AVATAR_TO_HEADLINE = 40;
const HEADLINE_TO_INTRO = 40;
const INTRO_TO_CTA = 54;
const CTA_GAP = 16;
const CTA_HEIGHT = 64; // Hero CTA만 원본 높이(UI §6.1). 다른 화면의 pill 버튼은 52px다
const EYEBROW_TO_LOGOS = 48;
const LOGO_HEIGHT = 42;
const TITLE_TO_CARDS = 28;
const CARDS_TO_BUTTON = 32;
const THUMBNAIL_RATIO = 390 / 235;
const RATIO_TOLERANCE = 0.01;
const TOUCH_TARGET = 44;

// 폭별 기대값(규약 11·13): 로고 간격 60(768 이상)·24(미만), 카드 간격 1280 이상 30 · 1024 이상 24 · 768 이상 20 · 미만 16.
const WIDTHS = [
  { width: 1440, logoGap: 60, cardGap: 30, columns: 2 },
  { width: 1024, logoGap: 60, cardGap: 24, columns: 2 },
  { width: 768, logoGap: 60, cardGap: 20, columns: 2 },
  { width: 375, logoGap: 24, cardGap: 16, columns: 1 },
] as const;

type Box = {
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
  height: number;
};

async function openPreview(
  page: Page,
  options: { width: number; path?: string; theme?: Theme; reduceMotion?: boolean },
) {
  const { width, path = PAGE_PATH, theme = 'light', reduceMotion = true } = options;
  await pinTheme(page, theme);
  if (reduceMotion) await freezeColorTransitions(page);
  await page.setViewportSize({ width, height: VIEWPORT_HEIGHT });
  await page.goto(path);
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  await expect(page.locator(PREVIEW)).toBeVisible();
  await waitForFonts(page);
}

/** 브라우저 안에서 섹션 덩어리와 안쪽 요소의 경계를 잰다. */
async function measure(page: Page) {
  // eslint-disable-next-line complexity -- 페이지 안에서 한 번에 수치를 모으는 측정 함수라 분기가 많다
  return page.evaluate((previewSelector) => {
    const box = (element: Element | null | undefined): Box | null => {
      if (!element) return null;
      const r = element.getBoundingClientRect();
      return {
        left: r.left,
        right: r.right,
        top: r.top,
        bottom: r.bottom,
        width: r.width,
        height: r.height,
      };
    };
    const root = document.querySelector(previewSelector);
    if (!root) throw new Error('home-portfolio-preview가 없다');
    const h1 = root.querySelector('h1');
    const techSection =
      [...root.querySelectorAll('section')].find(
        (section) =>
          section.querySelector('h2')?.textContent?.trim().toLowerCase() === 'experience with',
      ) ?? null;
    const projectsSection = root.querySelector('section#projects');

    // 이웃 섹션을 포함하지 않는 가장 바깥 조상(root 안쪽)
    const blockOf = (start: Element | null, neighbor: Element | null): Element | null => {
      if (!start) return null;
      let current: Element = start;
      while (current.parentElement && current.parentElement !== root) {
        if (neighbor && current.parentElement.contains(neighbor)) break;
        current = current.parentElement;
      }
      return current;
    };
    const heroBlock = blockOf(h1, techSection ?? projectsSection);
    const techBlock = blockOf(techSection, h1 ?? projectsSection);
    const projectsBlock = blockOf(projectsSection, techSection ?? h1);

    // 아바타: Hero 안에서 처음 나오는 img 또는 role=img. 이미지면 span(184) 안의 img, 아니면 role=img span이 184 상자다.
    const avatarElement = heroBlock?.querySelector('img, [role="img"]') ?? null;
    const circle =
      avatarElement?.tagName === 'IMG'
        ? (avatarElement.parentElement?.parentElement ?? null)
        : (avatarElement?.parentElement ?? null);
    const intro = heroBlock?.querySelector('p') ?? null;
    const anchorByName = (scope: Element | null, name: string) =>
      [...(scope?.querySelectorAll('a') ?? [])].find((a) => a.textContent?.trim() === name) ?? null;

    const logos = techSection ? [...techSection.querySelectorAll('ul > li')] : [];
    const cards = projectsSection
      ? [...projectsSection.querySelectorAll('a[href^="/projects/"]')]
      : [];
    const circleStyle = circle ? getComputedStyle(circle) : null;

    return {
      viewportWidth: document.documentElement.clientWidth,
      hero: box(heroBlock),
      tech: box(techBlock),
      projects: box(projectsBlock),
      techSection: box(techSection),
      projectsSection: box(projectsSection),
      h1: box(h1),
      intro: box(intro),
      circle: box(circle),
      circleBackgroundImage: circleStyle?.backgroundImage ?? '',
      circleRadius: circleStyle?.borderTopLeftRadius ?? '',
      avatar: box(avatarElement?.tagName === 'IMG' ? avatarElement.parentElement : avatarElement),
      ctaPrimary: box(anchorByName(heroBlock, '프로젝트 보기')),
      ctaSecondary: box(anchorByName(heroBlock, '기술 글 읽기')),
      eyebrow: box(techSection?.querySelector('h2')),
      logoList: box(techSection?.querySelector('ul')),
      logoItems: logos.map((item) => box(item) as Box),
      logoGraphics: [...(techSection?.querySelectorAll('[role="img"]') ?? [])].map(
        (logo) => box(logo) as Box,
      ),
      projectsTitle: box(projectsSection?.querySelector('h2')),
      cards: cards.map((card) => box(card) as Box),
      thumbnails: cards.map((card) => box(card.querySelector('img')) as Box),
      viewAll: box(anchorByName(projectsSection, 'View All Projects')),
    };
  }, PREVIEW);
}

const near = (actual: number, expected: number) => Math.abs(actual - expected) <= TOLERANCE;
const centerOf = (box: Box) => (box.left + box.right) / 2;

/** CTA 두 버튼: 같은 줄이면 가로 간격, 좁아서 줄이 바뀌면 세로 간격이다. */
function gapBetween(previous: Box, next: Box): number {
  const sameRow = Math.abs(next.top - previous.top) < 2;
  return sameRow ? next.left - previous.right : next.top - previous.bottom;
}

test.describe('섹션 간격·폭 (규약 4·13·14)', () => {
  for (const { width } of WIDTHS) {
    test(`${width}px: Hero → 기술 로고 ${HERO_TO_TECH_GAP}px, 기술 로고 → 대표 프로젝트 ${BLOCK_GAP}px`, async ({
      page,
    }) => {
      await openPreview(page, { width });
      const m = await measure(page);

      expect(m.hero && m.tech && m.projects, '세 섹션이 모두 있다').toBeTruthy();
      expect(near(m.tech!.top - m.hero!.bottom, HERO_TO_TECH_GAP)).toBe(true);
      expect(
        near(m.projects!.top - m.tech!.bottom, BLOCK_GAP),
        `기술 → 프로젝트 ${m.projects!.top - m.tech!.bottom}px`,
      ).toBe(true);
    });

    test(`${width}px: 세 섹션은 최대 ${SECTION_MAX_WIDTH}px이고 가운데 정렬이다`, async ({
      page,
    }) => {
      await openPreview(page, { width });
      const m = await measure(page);

      for (const [name, section] of [
        ['기술 로고', m.techSection],
        ['대표 프로젝트', m.projectsSection],
      ] as const) {
        expect(section!.width, `${name} 폭`).toBeLessThanOrEqual(SECTION_MAX_WIDTH + TOLERANCE);
        expect(
          Math.abs(centerOf(section!) - m.viewportWidth / 2),
          `${name} 가운데`,
        ).toBeLessThanOrEqual(1);
      }
      expect(m.h1!.width, '헤드라인 폭').toBeLessThanOrEqual(SECTION_MAX_WIDTH + TOLERANCE);
      expect(m.intro!.width, '소개문 폭').toBeLessThanOrEqual(INTRO_MAX_WIDTH + TOLERANCE);
      for (const [name, box] of [
        ['헤드라인', m.h1],
        ['소개문', m.intro],
        ['CTA', m.ctaPrimary],
      ] as const) {
        expect(box, `${name}이 있다`).toBeTruthy();
      }
      expect(
        Math.abs(centerOf(m.h1!) - m.viewportWidth / 2),
        '헤드라인 가운데',
      ).toBeLessThanOrEqual(1);
      expect(
        Math.abs(centerOf(m.intro!) - m.viewportWidth / 2),
        '소개문 가운데',
      ).toBeLessThanOrEqual(1);
    });
  }

  test('1440px: 기술 로고·대표 프로젝트 섹션 폭은 810px이다', async ({ page }) => {
    await openPreview(page, { width: 1440 });
    const m = await measure(page);

    expect(near(m.techSection!.width, SECTION_MAX_WIDTH)).toBe(true);
    expect(near(m.projectsSection!.width, SECTION_MAX_WIDTH)).toBe(true);
  });
});

test.describe('Hero 구성 (규약 8·9)', () => {
  for (const { width } of WIDTHS) {
    test(`${width}px: 아바타 원 ${AVATAR_CIRCLE}px(그라디언트) 안에 ${AVATAR_SIZE}px 가운데, 아바타 ${AVATAR_TO_HEADLINE}px 헤드라인 ${HEADLINE_TO_INTRO}px 소개문 ${INTRO_TO_CTA}px CTA`, async ({
      page,
    }) => {
      await openPreview(page, { width });
      const m = await measure(page);

      expect(
        near(m.circle!.width, AVATAR_CIRCLE) && near(m.circle!.height, AVATAR_CIRCLE),
        `원 ${m.circle!.width}x${m.circle!.height}`,
      ).toBe(true);
      expect(
        near(m.avatar!.width, AVATAR_SIZE) && near(m.avatar!.height, AVATAR_SIZE),
        `아바타 ${m.avatar!.width}x${m.avatar!.height}`,
      ).toBe(true);
      expect(near(m.avatar!.left - m.circle!.left, (AVATAR_CIRCLE - AVATAR_SIZE) / 2)).toBe(true);
      expect(near(m.avatar!.top - m.circle!.top, (AVATAR_CIRCLE - AVATAR_SIZE) / 2)).toBe(true);
      expect(m.circleBackgroundImage).toContain('gradient');
      expect(m.circleRadius === '50%' || parseFloat(m.circleRadius) >= AVATAR_CIRCLE / 2).toBe(
        true,
      );
      expect(
        near(m.h1!.top - m.circle!.bottom, AVATAR_TO_HEADLINE),
        `아바타→헤드라인 ${m.h1!.top - m.circle!.bottom}`,
      ).toBe(true);
      expect(
        near(m.intro!.top - m.h1!.bottom, HEADLINE_TO_INTRO),
        `헤드라인→소개문 ${m.intro!.top - m.h1!.bottom}`,
      ).toBe(true);
      expect(
        near(m.ctaPrimary!.top - m.intro!.bottom, INTRO_TO_CTA),
        `소개문→CTA ${m.ctaPrimary!.top - m.intro!.bottom}`,
      ).toBe(true);
    });

    test(`${width}px: CTA 두 버튼 사이 간격은 ${CTA_GAP}px이다(좁아서 줄이 바뀌면 세로 간격)`, async ({
      page,
    }) => {
      await openPreview(page, { width });
      const m = await measure(page);

      const gap = gapBetween(m.ctaPrimary!, m.ctaSecondary!);
      expect(near(gap, CTA_GAP), `CTA 간격 ${gap}`).toBe(true);
    });
  }

  for (const { width } of WIDTHS) {
    test(`${width}px: CTA 두 버튼은 둘 다 높이 ${CTA_HEIGHT}px다`, async ({ page }) => {
      await openPreview(page, { width });
      const m = await measure(page);

      expect(near(m.ctaPrimary!.height, CTA_HEIGHT), `채움 ${m.ctaPrimary!.height}`).toBe(true);
      expect(near(m.ctaSecondary!.height, CTA_HEIGHT), `외곽선 ${m.ctaSecondary!.height}`).toBe(
        true,
      );
    });
  }

  test('버튼 묶음이 좁아 줄이 바뀌어도 두 버튼은 각각 64px이고 세로 간격은 16px다', async ({
    page,
  }) => {
    await openPreview(page, { width: 375 });
    // 현재 문구는 375px에서도 한 줄에 들어간다. 줄바꿈 상황을 만들려고 버튼 묶음 폭만 줄인다(화면 코드는 그대로).
    await page.evaluate(() => {
      const link = [...document.querySelectorAll('a')].find(
        (anchor) => anchor.textContent?.trim() === '프로젝트 보기',
      );
      (link?.parentElement as HTMLElement).style.maxWidth = '200px';
    });
    const m = await measure(page);

    expect(
      m.ctaSecondary!.top - m.ctaPrimary!.top,
      '줄이 바뀌어 아래로 내려가야 한다',
    ).toBeGreaterThan(CTA_HEIGHT - 2);
    expect(near(m.ctaPrimary!.height, CTA_HEIGHT), `채움 ${m.ctaPrimary!.height}`).toBe(true);
    expect(near(m.ctaSecondary!.height, CTA_HEIGHT), `외곽선 ${m.ctaSecondary!.height}`).toBe(true);
    expect(near(m.ctaSecondary!.top - m.ctaPrimary!.bottom, CTA_GAP)).toBe(true);
  });

  test('기본 예시는 이미지 아바타를 쓴다(img)', async ({ page }) => {
    await openPreview(page, { width: 1440 });

    await expect(page.locator(`${PREVIEW} h1`)).toHaveCount(1);
    await expect(page.locator(`${PREVIEW} img[width="184"]`).first()).toBeVisible();
  });

  test('CTA: "프로젝트 보기"는 #projects, "기술 글 읽기"는 /blog로 간다', async ({ page }) => {
    await openPreview(page, { width: 1440 });
    const scope = page.locator(PREVIEW);

    await expect(scope.getByRole('link', { name: '프로젝트 보기' })).toHaveAttribute(
      'href',
      '#projects',
    );
    await expect(scope.getByRole('link', { name: '기술 글 읽기' })).toHaveAttribute(
      'href',
      '/blog',
    );
  });

  test('보조 링크: 이력서 다운로드는 새 탭(noopener noreferrer), 연락하기는 /about#contact, 장식 · 구분자', async ({
    page,
  }) => {
    await openPreview(page, { width: 1440 });
    const scope = page.locator(PREVIEW);

    const resume = scope.getByRole('link', { name: '이력서 다운로드' });
    await expect(resume).toHaveAttribute('target', '_blank');
    await expect(resume).toHaveAttribute('rel', /noopener/);
    await expect(resume).toHaveAttribute('rel', /noreferrer/);
    await expect(scope.getByRole('link', { name: '연락하기' })).toHaveAttribute(
      'href',
      '/about#contact',
    );
    await expect(scope.locator('[aria-hidden="true"]', { hasText: '·' })).toHaveCount(1);
  });

  for (const name of ['이력서 다운로드', '연락하기']) {
    test(`보조 링크 "${name}"는 글자 가운데에서 위아래로 ${TOUCH_TARGET / 2}px 안쪽까지 눌린다(터치 높이 ${TOUCH_TARGET}px)`, async ({
      page,
    }) => {
      await openPreview(page, { width: 375 });
      const link = page.locator(PREVIEW).getByRole('link', { name });
      await link.evaluate((element) => element.scrollIntoView({ block: 'center' }));

      const hits = await link.evaluate((element, target) => {
        const r = element.getBoundingClientRect();
        const x = r.left + r.width / 2;
        const middle = r.top + r.height / 2;
        const inset = target / 2 - 1;
        return [middle - inset, middle + inset].map(
          (y) => document.elementFromPoint(x, y)?.closest('a') === element,
        );
      }, TOUCH_TARGET);

      expect(hits).toEqual([true, true]);
    });
  }
});

test.describe('기술 로고 (규약 11)', () => {
  for (const { width, logoGap } of WIDTHS) {
    test(`${width}px: 제목 → 로고 ${EYEBROW_TO_LOGOS}px, 로고 높이 ${LOGO_HEIGHT}px, 로고 간격 ${logoGap}px`, async ({
      page,
    }) => {
      await openPreview(page, { width });
      const m = await measure(page);

      expect(m.logoItems).toHaveLength(5);
      expect(
        near(m.logoList!.top - m.eyebrow!.bottom, EYEBROW_TO_LOGOS),
        `제목→로고 ${m.logoList!.top - m.eyebrow!.bottom}`,
      ).toBe(true);
      expect(m.logoGraphics.length).toBeGreaterThan(0);
      for (const logo of m.logoGraphics)
        expect(near(logo.height, LOGO_HEIGHT), `로고 높이 ${logo.height}`).toBe(true);

      // 로고를 줄별로 묶는다(top이 2px 안이면 같은 줄). 같은 줄은 가로 간격, 줄 사이는 세로 간격이 기대값이다.
      const rows: Box[][] = [];
      for (const item of m.logoItems) {
        const row = rows.find((candidate) => Math.abs(candidate[0]!.top - item.top) < 2);
        if (row) row.push(item);
        else rows.push([item]);
      }
      for (const row of rows) {
        for (let index = 1; index < row.length; index += 1) {
          const gap = row[index]!.left - row[index - 1]!.right;
          expect(near(gap, logoGap), `가로 로고 간격 ${gap}`).toBe(true);
        }
      }
      for (let index = 1; index < rows.length; index += 1) {
        const gap = rows[index]![0]!.top - Math.max(...rows[index - 1]!.map((item) => item.bottom));
        expect(near(gap, logoGap), `줄 사이 간격 ${gap}`).toBe(true);
      }
    });
  }

  test('로고는 가운데 정렬이고 모든 로고에 이름(role=img)이 있다', async ({ page }) => {
    await openPreview(page, { width: 1440 });
    const m = await measure(page);

    const first = m.logoItems[0]!;
    const last = m.logoItems.at(-1)!;
    expect(Math.abs((first.left + last.right) / 2 - m.viewportWidth / 2)).toBeLessThanOrEqual(1);
    const names = await page
      .locator(`${PREVIEW} section ul [role="img"]`)
      .evaluateAll((elements) =>
        elements.map((element) => element.getAttribute('aria-label') ?? ''),
      );
    expect(names).toHaveLength(5);
    expect(names.every((name) => name.length > 0)).toBe(true);
  });
});

test.describe('대표 프로젝트 (규약 13·15)', () => {
  for (const { width, cardGap, columns } of WIDTHS) {
    test(`${width}px: ${columns}열, 카드 간격 ${cardGap}px, 제목 → 카드 ${TITLE_TO_CARDS}px, 카드 → 버튼 ${CARDS_TO_BUTTON}px`, async ({
      page,
    }) => {
      await openPreview(page, { width });
      const m = await measure(page);

      expect(m.cards).toHaveLength(4);
      const lefts = new Set(m.cards.map((card) => Math.round(card.left)));
      expect(lefts.size, '열 수').toBe(columns);
      expect(
        near(m.cards[0]!.top - m.projectsTitle!.bottom, TITLE_TO_CARDS),
        `제목→카드 ${m.cards[0]!.top - m.projectsTitle!.bottom}`,
      ).toBe(true);

      if (columns === 2) {
        const horizontal = m.cards[1]!.left - m.cards[0]!.right;
        const vertical = m.cards[2]!.top - Math.max(m.cards[0]!.bottom, m.cards[1]!.bottom);
        expect(near(horizontal, cardGap), `열 간격 ${horizontal}`).toBe(true);
        expect(near(vertical, cardGap), `줄 간격 ${vertical}`).toBe(true);
      } else {
        for (let index = 1; index < m.cards.length; index += 1) {
          const vertical = m.cards[index]!.top - m.cards[index - 1]!.bottom;
          expect(near(vertical, cardGap), `카드 간격 ${vertical}`).toBe(true);
        }
      }

      const lastBottom = Math.max(...m.cards.map((card) => card.bottom));
      expect(
        near(m.viewAll!.top - lastBottom, CARDS_TO_BUTTON),
        `카드→버튼 ${m.viewAll!.top - lastBottom}`,
      ).toBe(true);
      expect(Math.abs(centerOf(m.viewAll!) - m.viewportWidth / 2)).toBeLessThanOrEqual(1);
    });

    test(`${width}px: 카드 썸네일은 390:235 비율이다`, async ({ page }) => {
      await openPreview(page, { width });
      const m = await measure(page);

      for (const thumbnail of m.thumbnails) {
        expect(
          Math.abs(thumbnail.width / thumbnail.height - THUMBNAIL_RATIO),
          `썸네일 ${thumbnail.width}x${thumbnail.height}`,
        ).toBeLessThanOrEqual(RATIO_TOLERANCE);
      }
    });
  }

  test('1440px: 카드 폭은 390px이다(810px 2열, 간격 30px)', async ({ page }) => {
    await openPreview(page, { width: 1440 });
    const m = await measure(page);

    for (const card of m.cards) expect(near(card.width, 390), `카드 폭 ${card.width}`).toBe(true);
  });

  test('카드는 링크 하나이고 제목 h3 · 장식 화살표를 가진다', async ({ page }) => {
    await openPreview(page, { width: 1440 });
    const cards = page.locator(`${PREVIEW} #projects a[href^="/projects/"]`);

    await expect(cards).toHaveCount(4);
    await expect(cards.first().getByRole('heading', { level: 3 })).toBeVisible();
    await expect(cards.first().locator('svg[aria-hidden="true"]')).toHaveCount(1);
    await expect(cards.first().locator('img')).toHaveAttribute('alt', '');
  });

  test('hover하면 카드에 그림자가 생기고 화살표가 (2px, -2px) 움직인다', async ({ page }) => {
    await openPreview(page, { width: 1440, reduceMotion: false });
    const card = page.locator(`${PREVIEW} #projects a[href^="/projects/"]`).first();
    const shadowOf = () =>
      card.evaluate((element) =>
        [element, ...element.querySelectorAll('*')]
          .map((node) => getComputedStyle(node).boxShadow)
          .filter((value) => value !== 'none')
          .join('|'),
      );
    const arrowTransforms = () =>
      card
        .locator('svg[aria-hidden="true"]')
        .evaluate((svg) => [
          getComputedStyle(svg).transform,
          svg.parentElement ? getComputedStyle(svg.parentElement).transform : 'none',
        ]);

    const before = await shadowOf();
    await card.hover();

    await expect.poll(shadowOf).not.toBe(before);
    await expect
      .poll(async () =>
        (await arrowTransforms()).some((value) => value === 'matrix(1, 0, 0, 1, 2, -2)'),
      )
      .toBe(true);
  });

  test('움직임 줄이기에서는 hover해도 화살표가 움직이지 않는다', async ({ page }) => {
    await openPreview(page, { width: 1440, reduceMotion: true });
    const card = page.locator(`${PREVIEW} #projects a[href^="/projects/"]`).first();

    await card.hover();
    await page.waitForTimeout(400);

    const transforms = await card
      .locator('svg[aria-hidden="true"]')
      .evaluate((svg) => [
        getComputedStyle(svg).transform,
        svg.parentElement ? getComputedStyle(svg.parentElement).transform : 'none',
      ]);
    expect(transforms.some((value) => value === 'matrix(1, 0, 0, 1, 2, -2)')).toBe(false);
  });
});

test.describe('#projects 이동 (규약 9)', () => {
  for (const width of [1440, 375]) {
    test(`${width}px: "프로젝트 보기"를 누르면 #projects로 이동하고 제목 Projects가 Navbar에 가리지 않고 보인다`, async ({
      page,
    }) => {
      await openPreview(page, { width, reduceMotion: true });

      await page.locator(PREVIEW).getByRole('link', { name: '프로젝트 보기' }).click();

      await expect(page).toHaveURL(/#projects$/);
      const title = page
        .locator(`${PREVIEW} #projects`)
        .getByRole('heading', { level: 2, name: 'Projects' });
      await expect(title).toBeInViewport({ ratio: 1 });
      // 고정 Navbar(header)가 있다면 그 아래에 있어야 한다. 개발용 페이지에 Navbar가 없으면 화면 맨 위(0) 아래이기만 하면 된다.
      await expect
        .poll(async () =>
          page.evaluate(() => {
            const heading = document.querySelector('#projects h2');
            const header = document.querySelector('header');
            const headerBottom =
              header && getComputedStyle(header).position !== 'static'
                ? header.getBoundingClientRect().bottom
                : 0;
            return (heading?.getBoundingClientRect().top ?? -1) - headerBottom;
          }),
        )
        .toBeGreaterThanOrEqual(0);
    });
  }
});

test.describe('넘침 없음 (규약 7)', () => {
  for (const [label, path] of [
    ['기본', PAGE_PATH],
    ['minimal', MINIMAL_PATH],
  ] as const) {
    for (const width of [375, 768]) {
      test(`${width}px ${label}: 가로로 넘치지 않는다`, async ({ page }) => {
        await openPreview(page, { width, path });

        const overflow = await page.evaluate(() => ({
          scroll: document.documentElement.scrollWidth,
          client: document.documentElement.clientWidth,
        }));
        expect(overflow.scroll).toBeLessThanOrEqual(overflow.client);
      });
    }
  }

  test('375px: 기본 예시 헤드라인의 한글 단어는 중간에서 꺾이지 않는다(한 줄보다 긴 단어 제외)', async ({
    page,
  }) => {
    await openPreview(page, { width: 375 });

    const broken = await wordsBrokenDespiteFitting(page.locator(`${PREVIEW} h1`));

    expect(broken).toEqual([]);
  });

  test('카드 라벨·프로젝트명의 글꼴은 Poppins 계열이다(font-display)', async ({ page }) => {
    await openPreview(page, { width: 1440 });
    const card = page.locator(`${PREVIEW} #projects a[href^="/projects/"]`).first();

    const families = await card.evaluate((element) => {
      const family = (selector: string) =>
        getComputedStyle(element.querySelector(selector) as Element).fontFamily;
      return { title: family('h3'), label: family('.text-project-label') };
    });

    expect(families.title).toMatch(/poppins/i);
    expect(families.label).toMatch(/poppins/i);
  });

  test('긴 단어로 된 헤드라인도 상자를 넘치지 않는다', async ({ page }) => {
    await openPreview(page, { width: 375 });
    await page.locator(`${PREVIEW} h1`).evaluate((heading) => {
      heading.textContent = 'Supercalifragilisticexpialidocious'.repeat(3);
    });

    const overflow = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      client: document.documentElement.clientWidth,
    }));
    expect(overflow.scroll).toBeLessThanOrEqual(overflow.client);
  });
});

test.describe('?case=minimal (규약 17)', () => {
  test('아바타 이미지 없이 이름 첫 글자, 이력서 링크 없음, 구분자 없음', async ({ page }) => {
    await openPreview(page, { width: 1440, path: MINIMAL_PATH });
    const scope = page.locator(PREVIEW);

    await expect(scope.locator('h1')).toHaveCount(1);
    await expect(scope.locator('img[width="184"]')).toHaveCount(0);
    await expect(scope.getByRole('link', { name: '이력서 다운로드' })).toHaveCount(0);
    await expect(scope.getByRole('link', { name: '연락하기' })).toBeVisible();
    await expect(scope.locator('[aria-hidden="true"]', { hasText: '·' })).toHaveCount(0);
    const m = await measure(page);
    expect(near(m.circle!.width, AVATAR_CIRCLE)).toBe(true);
    expect(near(m.avatar!.width, AVATAR_SIZE)).toBe(true);
  });

  test('프로젝트 0개: 대표 프로젝트 섹션이 없고 "프로젝트 보기"는 /projects로 간다', async ({
    page,
  }) => {
    await openPreview(page, { width: 1440, path: MINIMAL_PATH });
    const scope = page.locator(PREVIEW);

    await expect(scope.locator('#projects')).toHaveCount(0);
    await expect(scope.getByRole('heading', { level: 2, name: 'Projects' })).toHaveCount(0);
    await expect(scope.getByRole('link', { name: 'View All Projects' })).toHaveCount(0);
    await expect(scope.getByRole('link', { name: '프로젝트 보기' })).toHaveAttribute(
      'href',
      '/projects',
    );
  });

  test('모르는 아이콘 1개는 이름 글자로 보이고 나머지는 로고이다', async ({ page }) => {
    await openPreview(page, { width: 1440, path: MINIMAL_PATH });
    const items = page.locator(`${PREVIEW} section ul > li`);

    const count = await items.count();
    expect(count).toBeGreaterThanOrEqual(2);
    const withoutLogo = await items.evaluateAll((elements) =>
      elements
        .filter((element) => element.querySelector('[role="img"]') === null)
        .map((element) => element.textContent?.trim() ?? ''),
    );
    expect(withoutLogo).toHaveLength(1);
    expect(withoutLogo[0]!.length).toBeGreaterThan(0);
  });

  test('기술 로고는 있으므로 Hero → 기술 로고 간격은 88px이다', async ({ page }) => {
    await openPreview(page, { width: 1440, path: MINIMAL_PATH });
    const m = await measure(page);

    expect(near(m.tech!.top - m.hero!.bottom, HERO_TO_TECH_GAP)).toBe(true);
  });
});

test.describe('접근성 (axe)', () => {
  const CASES = [
    { label: '기본 1440', path: PAGE_PATH, width: 1440 },
    { label: '기본 375', path: PAGE_PATH, width: 375 },
    { label: 'minimal 1440', path: MINIMAL_PATH, width: 1440 },
    { label: 'minimal 375', path: MINIMAL_PATH, width: 375 },
  ];

  for (const theme of THEMES) {
    for (const { label, path, width } of CASES) {
      test(`axe: /dev/home-portfolio ${label}px ${theme} — serious·critical 위반 0`, async ({
        page,
      }) => {
        await openPreview(page, { width, path, theme });

        const { violations } = await new AxeBuilder({ page }).analyze();
        const blocking = violations
          .filter((violation) => BLOCKING_IMPACTS.includes(violation.impact ?? ''))
          .map((violation) => ({
            rule: violation.id,
            impact: violation.impact,
            targets: violation.nodes.map((node) => node.target.join(' ')),
          }));
        expect(blocking).toEqual([]);
      });
    }
  }
});
