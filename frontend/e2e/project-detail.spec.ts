import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  CALLS_PATH,
  DEFAULT_FIXTURE_INTERNAL_KEY,
  PROJECT_CALL_PROBE_PREFIX,
  PROJECT_DATA_SLUG,
  PROJECT_DEMO_URL,
  PROJECT_ENDED_SLUG,
  PROJECT_FULL_BODY_TEXT,
  PROJECT_FULL_CODE_TEXT,
  PROJECT_FULL_HEADINGS,
  PROJECT_FULL_SLUG,
  PROJECT_GITHUB_URL,
  PROJECT_LONG_SLUG,
  PROJECT_LONG_TECH_NAME,
  PROJECT_MINIMAL_SLUG,
  PROJECT_MISSING_SLUG,
  PROJECT_OLD_SLUG,
  PROJECT_RAW_FRAGMENTS,
  PROJECT_SERVER_ERROR_SLUG,
  PROJECT_UNAUTHORIZED_SLUG,
  projectCallKey,
  projectDetailOf,
} from './fixtures/server';
import { DESKTOP, MOBILE, WIDTHS, openBlog } from './helpers/blog';
import {
  FIXTURE_API_ORIGIN,
  NOT_FOUND_TEXT,
  TOLERANCE,
  boxOf,
  expectNoHorizontalScroll,
  readMeta,
  tocNav,
  viewportBoxOf,
} from './helpers/post';
import {
  MOD,
  SENTINEL,
  dragAcross,
  grantClipboard,
  primeClipboard,
  readClipboard,
  recordEvents,
  selectionText,
  toast,
} from './helpers/protection';
import { wordsBrokenDespiteFitting } from './helpers/word-wrap';

// M4-06b ① 필수 검증(성공·거부·회귀): `/projects/[slug]` 프로젝트 상세. 실제 빌드(prod) + 픽스처 서버 기준이다.
// 간격은 요소 사각형(getBoundingClientRect) 기준 ±1px. 값은 UI §7.4(정보 패널·배치), 프론트 §6.4, 지시서 동작 규약을 따른다.
// 가정(지시서에 정확한 수치가 없는 곳): 정보 패널은 썸네일·본문과 같은 본문 열(폭 800, 좁으면 화면 폭 − gutter)을 쓰고,
// 좁은 화면에서도 "항목 이름 80 | 값" 두 열을 유지한다. 패널 padding은 mobile(375) 16, 그 위는 24다.
// axe(serious·critical 0)와 색·폰트 토큰 준수는 helpers/review-pages.ts의 상세 3곳으로 axe-pages·rule-compliance-pages가 검사한다.

const NOT_FOUND_STATUS = 404;
const OK_STATUS = 200;
const COMMON_ERROR_TEXT = '문제가 발생했습니다. 잠시 후 다시 시도해 주세요.';

const full = projectDetailOf(PROJECT_FULL_SLUG);
const minimal = projectDetailOf(PROJECT_MINIMAL_SLUG);
const long = projectDetailOf(PROJECT_LONG_SLUG);

const near = (actual: number, expected: number) =>
  expect(Math.abs(actual - expected), `${actual} vs ${expected}`).toBeLessThanOrEqual(TOLERANCE);

const pathOf = (slug: string) => `/projects/${slug}`;
const openProject = (
  page: Page,
  slug: string,
  view: Parameters<typeof openBlog>[2] = { size: DESKTOP },
) => openBlog(page, pathOf(slug), view);

const article = (page: Page) => page.locator('main article').first();
const title = (page: Page) => page.getByRole('heading', { level: 1 });
const info = (page: Page) => page.getByTestId('project-info');
const cover = (page: Page) => page.getByTestId('project-cover');
const body = (page: Page) => page.getByTestId('project-body');
const termOf = (page: Page, name: string) => info(page).locator('dt', { hasText: name });
const valueOf = (page: Page, name: string) =>
  termOf(page, name).locator('xpath=following-sibling::dd[1]');
const githubLink = (page: Page) => info(page).getByRole('link', { name: 'GitHub (새 탭)' });
const demoLink = (page: Page) => info(page).getByRole('link', { name: 'Demo (새 탭)' });

/** 시맨틱 색 토큰의 계산된 색(rgb)을 읽는다. */
const tokenColor = (page: Page, token: string): Promise<string> =>
  page.evaluate((name) => {
    // 없는 변수면 상속색이 조용히 나와 우연히 맞을 수 있으므로 정의되어 있는지부터 확인한다.
    if (getComputedStyle(document.documentElement).getPropertyValue(name).trim() === '') {
      throw new Error(`색 변수 ${name}가 정의되어 있지 않다`);
    }
    const probe = document.createElement('div');
    probe.style.color = `var(${name})`;
    document.body.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  }, token);

test.describe('구성: 순서와 값 (UI §7.4, 규약 4·6·7·8)', () => {
  test('모두 채운 프로젝트: 제목(h1 하나) → 정보 패널 → 썸네일 → 본문 순서이고 값이 같다', async ({
    page,
  }) => {
    await openProject(page, PROJECT_FULL_SLUG);

    await expect(page.locator('h1')).toHaveCount(1);
    await expect(title(page)).toHaveText(full.title);
    await expect(info(page)).toBeVisible();
    await expect(cover(page)).toBeVisible();
    await expect(body(page)).toBeVisible();
    const [h1, panel, thumb, text] = await Promise.all([
      boxOf(title(page)),
      boxOf(info(page)),
      boxOf(cover(page)),
      boxOf(body(page)),
    ]);
    expect([h1.top, panel.top, thumb.top, text.top]).toEqual(
      [h1.top, panel.top, thumb.top, text.top].sort((a, b) => a - b),
    );
    expect(h1.bottom).toBeLessThanOrEqual(panel.top + TOLERANCE);
    expect(panel.bottom).toBeLessThanOrEqual(thumb.top + TOLERANCE);
    expect(thumb.bottom).toBeLessThanOrEqual(text.top + TOLERANCE);
    await expect(article(page).locator('h1')).toHaveText(full.title);
  });

  test('정보 패널은 <dl>에 기간·역할·기술 스택 줄이 이 순서로 있다', async ({ page }) => {
    await openProject(page, PROJECT_FULL_SLUG);

    await expect(info(page).locator('dl')).toHaveCount(1);
    await expect(info(page).locator('dl dt')).toHaveText(['기간', '역할', '기술 스택']);
    await expect(valueOf(page, '기간')).toHaveText('2025.03 – 진행 중');
    await expect(valueOf(page, '역할')).toHaveText(full.role ?? '');
  });

  test('기술은 전부(목록 카드는 3개까지지만 상세는 4개) API 순서대로 soft 배지이고 링크가 아니다', async ({
    page,
  }) => {
    await openProject(page, PROJECT_FULL_SLUG);

    const names = full.techStacks.map((tech) => tech.name);
    expect(names.length).toBeGreaterThan(3);
    const badges = valueOf(page, '기술 스택').locator('span');
    await expect(badges).toHaveText(names);
    await expect(valueOf(page, '기술 스택').locator('a')).toHaveCount(0);
  });

  test('GitHub(채운 버튼)·Demo(테두리 버튼)는 정보 패널 맨 아래에 이 순서로 있다', async ({
    page,
  }) => {
    await openProject(page, PROJECT_FULL_SLUG);

    await expect(info(page).getByRole('link')).toHaveCount(2);
    await expect(githubLink(page)).toHaveAttribute('href', PROJECT_GITHUB_URL);
    await expect(demoLink(page)).toHaveAttribute('href', PROJECT_DEMO_URL);
    await expect(githubLink(page)).toContainText('GitHub');
    await expect(demoLink(page)).toContainText('Demo');
    const [dl, github, demo] = await Promise.all([
      boxOf(info(page).locator('dl')),
      boxOf(githubLink(page)),
      boxOf(demoLink(page)),
    ]);
    expect(github.top).toBeGreaterThanOrEqual(dl.bottom);
    expect(demo.left).toBeGreaterThan(github.left);
    const filled = await githubLink(page).evaluate((el) => getComputedStyle(el).backgroundColor);
    const outlined = await demoLink(page).evaluate((el) => {
      const style = getComputedStyle(el);
      return { background: style.backgroundColor, border: style.borderTopWidth };
    });
    expect(filled).not.toBe('rgba(0, 0, 0, 0)');
    expect(outlined.background).toBe('rgba(0, 0, 0, 0)');
    expect(outlined.border).toBe('2px');
  });

  test('썸네일은 장식 이미지(alt="")이고 먼저 받으며 실제로 그려진다', async ({ page }) => {
    await openProject(page, PROJECT_FULL_SLUG);

    await expect(cover(page)).toHaveJSProperty('tagName', 'IMG');
    await expect(cover(page)).toHaveAttribute('alt', '');
    await expect(cover(page)).toHaveAttribute('src', full.thumbnailUrl);
    await expect(cover(page)).toHaveAttribute('draggable', 'false');
    await expect(cover(page)).not.toHaveAttribute('loading', 'lazy');
    await expect(cover(page)).toHaveAttribute('fetchpriority', 'high');
    await expect
      .poll(() => cover(page).evaluate((el) => (el as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0);
  });

  test('본문은 서버가 렌더한 제목·목록·코드 블록·표다', async ({ page }) => {
    await openProject(page, PROJECT_FULL_SLUG);

    await expect(body(page)).toContainText(PROJECT_FULL_BODY_TEXT);
    // 헤딩에는 앵커 링크("#", 접근 가능한 이름 "섹션 링크")가 함께 있어 글자는 제목으로 시작하는지만 본다.
    const headings = body(page).locator('h2');
    await expect(headings).toHaveCount(PROJECT_FULL_HEADINGS.length);
    for (const [index, heading] of PROJECT_FULL_HEADINGS.entries()) {
      await expect(headings.nth(index)).toContainText(heading);
    }
    await expect(body(page).locator('h3')).toHaveCount(1);
    await expect(body(page).locator('ul li')).toHaveCount(2);
    await expect(body(page).locator('pre')).toHaveCount(1);
    await expect(body(page).locator('pre')).toContainText(PROJECT_FULL_CODE_TEXT);
    await expect(body(page).locator('table')).toHaveCount(1);
    await expect(body(page).locator('table th')).toHaveText(['항목', '선택', '이유']);
  });

  test('본문 h2·h3에는 id와 앵커 링크가 있다(글 상세와 같은 렌더)', async ({ page }) => {
    await openProject(page, PROJECT_FULL_SLUG);

    const ids = await body(page)
      .locator('h2, h3')
      .evaluateAll((els) => els.map((el) => el.id));
    expect(ids).toHaveLength(4);
    expect(ids.every((id) => id !== '')).toBe(true);
    for (const id of ids) await expect(body(page).locator(`a[href="#${id}"]`)).toHaveCount(1);
  });

  test('Navbar에서 Projects가 활성(aria-current)이다', async ({ page }) => {
    await openProject(page, PROJECT_FULL_SLUG);

    await expect(
      page.getByRole('banner').getByRole('link', { name: 'Projects', exact: true }),
    ).toHaveAttribute('aria-current', 'page');
  });
});

test.describe('기간 표시 (규약 8): 값별 한 줄', () => {
  const CASES = [
    [PROJECT_FULL_SLUG, '2025.03 – 진행 중'],
    [PROJECT_ENDED_SLUG, '2024.06 – 2024.12'],
    [PROJECT_DATA_SLUG, '2023.01 – 2023.09'],
    [PROJECT_LONG_SLUG, '2023.09 – 진행 중'],
  ] as const;

  for (const [slug, expected] of CASES) {
    test(`${slug}: ${expected}`, async ({ page }) => {
      await openProject(page, slug);

      await expect(valueOf(page, '기간')).toHaveText(expected);
    });
  }

  test('구분자는 앞뒤 공백이 있는 en dash다', async ({ page }) => {
    await openProject(page, PROJECT_ENDED_SLUG);

    const text = (await valueOf(page, '기간').textContent()) ?? '';
    expect(text).toContain(' \u2013 ');
    expect(text).not.toContain('-');
  });
});

test.describe('값이 없으면 생략 (규약 6·7·10)', () => {
  test('역할·날짜·링크·본문이 없는 프로젝트: 기술 줄만 있는 패널, 버튼·본문·목차 없음', async ({
    page,
  }) => {
    await openProject(page, PROJECT_MINIMAL_SLUG);

    await expect(title(page)).toHaveText(minimal.title);
    await expect(info(page).locator('dt')).toHaveText(['기술 스택']);
    await expect(termOf(page, '기간')).toHaveCount(0);
    await expect(termOf(page, '역할')).toHaveCount(0);
    await expect(info(page).getByRole('link')).toHaveCount(0);
    await expect(cover(page)).toBeVisible();
    await expect(body(page)).toHaveCount(0);
    await expect(tocNav(page)).toHaveCount(0);
    const text = (await info(page).textContent()) ?? '';
    expect(text).not.toContain('null');
    expect(text).not.toContain('undefined');
  });

  test('본문이 없으면 썸네일 아래 여백이 Footer 앞 64다(빈 본문 칸을 남기지 않는다)', async ({
    page,
  }) => {
    await openProject(page, PROJECT_MINIMAL_SLUG);

    const gap = await page.evaluate(() => {
      const image = document
        .querySelector('[data-testid="project-cover"]')!
        .getBoundingClientRect();
      const footer = document.querySelector('footer')!.getBoundingClientRect();
      return footer.top - image.bottom;
    });
    near(gap, 64);
  });

  test('링크가 GitHub뿐이면 GitHub 버튼만, Demo뿐이면 Demo 버튼만 있다', async ({ page }) => {
    await openProject(page, PROJECT_ENDED_SLUG);
    await expect(githubLink(page)).toBeVisible();
    await expect(info(page).getByRole('link', { name: /Demo/ })).toHaveCount(0);

    await openProject(page, PROJECT_LONG_SLUG);
    await expect(demoLink(page)).toBeVisible();
    await expect(info(page).getByRole('link', { name: /GitHub/ })).toHaveCount(0);
  });

  test('본문에 헤딩이 없으면 1440에서도 목차가 없다', async ({ page }) => {
    await openProject(page, PROJECT_ENDED_SLUG, { size: DESKTOP });

    await expect(body(page)).toBeVisible();
    await expect(tocNav(page)).toHaveCount(0);
  });
});

test.describe('목차 (규약 4)', () => {
  test('1440: 본문 오른쪽에 폭 200으로 있고 항목은 본문 h2·h3 순서다', async ({ page }) => {
    await openProject(page, PROJECT_FULL_SLUG, { size: DESKTOP });

    await expect(tocNav(page)).toBeVisible();
    const [toc, text] = await Promise.all([boxOf(tocNav(page)), boxOf(body(page))]);
    near(toc.width, 200);
    expect(toc.left).toBeGreaterThanOrEqual(text.right - TOLERANCE);
    near(text.left, (DESKTOP.width - 800) / 2);
    await expect(tocNav(page).getByRole('link')).toHaveText([
      '개요',
      '해결한 문제',
      '기술 선택 이유',
      '회고',
    ]);
  });

  for (const width of [1279, 1024, 768, 375]) {
    test(`${width}px에는 목차를 그리지 않는다`, async ({ page }) => {
      await openProject(page, PROJECT_FULL_SLUG, { size: { width, height: 900 } });

      await expect(body(page)).toBeVisible();
      await expect(tocNav(page)).toHaveCount(0);
    });
  }
});

test.describe('배치·간격·폭 (UI §4.2·§7.3·§7.4)', () => {
  const COLUMN_WIDTH: Record<number, number> = { 1440: 800, 1024: 800, 768: 720, 375: 343 };

  for (const width of WIDTHS) {
    test(`${width}px: Navbar→제목 32, 블록 간 32(제목→패널→썸네일→본문), 본문→Footer 64`, async ({
      page,
    }) => {
      await openProject(page, PROJECT_FULL_SLUG, { size: { width, height: 900 } });

      const [navbar, h1, panel, thumb, text] = await Promise.all([
        boxOf(page.locator('header').first()),
        boxOf(title(page)),
        boxOf(info(page)),
        boxOf(cover(page)),
        boxOf(body(page)),
      ]);
      const footerGap = await page.evaluate(() => {
        const content = document.querySelector('[data-testid="project-body"]')!;
        return (
          document.querySelector('footer')!.getBoundingClientRect().top -
          content.getBoundingClientRect().bottom
        );
      });
      near(h1.top - navbar.bottom, 32);
      near(panel.top - h1.bottom, 32);
      near(thumb.top - panel.bottom, 32);
      near(text.top - thumb.bottom, 32);
      near(footerGap, 64);
    });

    test(`${width}px: 제목·패널·썸네일·본문이 같은 본문 열(폭 ${COLUMN_WIDTH[width]})에 가운데 정렬이다`, async ({
      page,
    }) => {
      await openProject(page, PROJECT_FULL_SLUG, { size: { width, height: 900 } });

      const expected = COLUMN_WIDTH[width] ?? 0;
      const left = (width - expected) / 2;
      const [h1, panel, thumb, text] = await Promise.all([
        boxOf(title(page)),
        boxOf(info(page)),
        boxOf(cover(page)),
        boxOf(body(page)),
      ]);
      for (const box of [h1, panel, thumb, text]) {
        near(box.left, left);
        near(box.width, expected);
      }
      await expectNoHorizontalScroll(page);
    });
  }

  for (const [size, fontSize, lineHeight] of [
    [DESKTOP, '36px', '40px'],
    [MOBILE, '28px', '34px'],
  ] as const) {
    test(`${size.width}px: 제목 ${fontSize}/${lineHeight}`, async ({ page }) => {
      await openProject(page, PROJECT_FULL_SLUG, { size });

      const style = await title(page).evaluate((el) => {
        const s = getComputedStyle(el);
        return { fontSize: s.fontSize, lineHeight: s.lineHeight };
      });
      expect(style).toEqual({ fontSize, lineHeight });
    });
  }

  for (const size of [DESKTOP, MOBILE]) {
    test(`${size.width}px: 썸네일 비율 800/462, radius 12`, async ({ page }) => {
      await openProject(page, PROJECT_FULL_SLUG, { size });

      const box = await boxOf(cover(page));
      expect(Math.abs(box.width / box.height - 800 / 462)).toBeLessThan(0.01);
      expect(await cover(page).evaluate((el) => getComputedStyle(el).borderRadius)).toBe('12px');
    });
  }
});

test.describe('정보 패널 모양 (UI §7.4)', () => {
  for (const [size, padding] of [
    [DESKTOP, 24],
    [{ width: 1024, height: 900 }, 24],
    [{ width: 768, height: 900 }, 24],
    [MOBILE, 16],
  ] as const) {
    test(`${size.width}px: 테두리 1px·border 토큰, radius 12, padding ${padding}`, async ({
      page,
    }) => {
      await openProject(page, PROJECT_FULL_SLUG, { size });

      const style = await info(page).evaluate((el) => {
        const s = getComputedStyle(el);
        return {
          width: s.borderTopWidth,
          style: s.borderTopStyle,
          color: s.borderTopColor,
          radius: s.borderTopLeftRadius,
          padding: [s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft],
        };
      });
      expect(style.width).toBe('1px');
      expect(style.style).toBe('solid');
      expect(style.color).toBe(await tokenColor(page, '--color-border'));
      expect(style.radius).toBe('12px');
      expect(style.padding).toEqual(Array(4).fill(`${padding}px`));
    });
  }

  test('항목 이름은 폭 80·14/20·muted, 값은 16/24·body, 열 간격 16', async ({ page }) => {
    await openProject(page, PROJECT_FULL_SLUG, { size: DESKTOP });

    const first = await info(page).evaluate((panel) => {
      const dt = panel.querySelector('dt')!;
      const dd = panel.querySelector('dd')!;
      const term = getComputedStyle(dt);
      const value = getComputedStyle(dd);
      return {
        termWidth: dt.getBoundingClientRect().width,
        termFont: [term.fontSize, term.lineHeight],
        termColor: term.color,
        valueFont: [value.fontSize, value.lineHeight],
        valueColor: value.color,
        columnGap: dd.getBoundingClientRect().left - dt.getBoundingClientRect().right,
      };
    });
    near(first.termWidth, 80);
    expect(first.termFont).toEqual(['14px', '20px']);
    expect(first.termColor).toBe(await tokenColor(page, '--color-muted'));
    expect(first.valueFont).toEqual(['16px', '24px']);
    expect(first.valueColor).toBe(await tokenColor(page, '--color-body'));
    near(first.columnGap, 16);
  });

  test('줄 간격 16, 기술 배지 간격 8, 마지막 줄 아래 버튼까지 24, 버튼 간격 12', async ({
    page,
  }) => {
    await openProject(page, PROJECT_FULL_SLUG, { size: DESKTOP });

    const rects = await info(page).evaluate((panel) => {
      const rectOf = (el: Element) => {
        const { top, bottom, left, right, height } = el.getBoundingClientRect();
        return { top, bottom, left, right, height };
      };
      return {
        rows: [...panel.querySelectorAll('dt')].map((dt) => [
          rectOf(dt),
          rectOf(dt.nextElementSibling!),
        ]),
        badges: [...panel.querySelectorAll('dd span')].map(rectOf),
        links: [...panel.querySelectorAll('a')].map(rectOf),
      };
    });
    const rows = rects.rows.map(([term, value]) => ({
      top: Math.min(term!.top, value!.top),
      bottom: Math.max(term!.bottom, value!.bottom),
    }));
    const [firstBadge, secondBadge] = rects.badges;
    const [github, demo] = rects.links;

    expect(rows).toHaveLength(3);
    near(rows[1]!.top - rows[0]!.bottom, 16);
    near(rows[2]!.top - rows[1]!.bottom, 16);
    expect(Math.abs(secondBadge!.top - firstBadge!.top), '첫 두 배지는 한 줄').toBeLessThan(1);
    near(secondBadge!.left - firstBadge!.right, 8);
    near(github!.top - rows[2]!.bottom, 24);
    near(demo!.left - github!.right, 12);
    for (const link of rects.links) near(link.height, 52);
  });

  // 규약 6: 항목 이름(14/20)과 값(16/24, 배지 28)의 높이가 달라도 첫 줄의 글자 기준선이 같다.
  // 기준선은 폭 0 높이 0인 inline-block 탐침의 아래쪽이다(탐침은 줄의 기준선에 놓인다). 배지가 여러 줄이어도 첫 줄만 잰다.
  for (const [slug, size] of [
    [PROJECT_FULL_SLUG, DESKTOP],
    [PROJECT_FULL_SLUG, MOBILE],
    [PROJECT_LONG_SLUG, DESKTOP],
    [PROJECT_LONG_SLUG, MOBILE],
  ] as const) {
    test(`${size.width}px ${slug}: 항목 이름과 값의 첫 줄 기준선 차이가 1px 이하다`, async ({
      page,
    }) => {
      await openProject(page, slug, { size });

      const rows = await info(page).evaluate((panel) => {
        const baselineOf = (cell: Element) => {
          let leaf: Element = cell;
          while (leaf.firstElementChild) leaf = leaf.firstElementChild;
          const probe = document.createElement('span');
          probe.style.cssText = 'display:inline-block;width:0;height:0';
          leaf.prepend(probe);
          const bottom = probe.getBoundingClientRect().bottom;
          probe.remove();
          return bottom;
        };
        return [...panel.querySelectorAll('dt')].map((term) => ({
          label: term.textContent ?? '',
          termBaseline: baselineOf(term),
          valueBaseline: baselineOf(term.nextElementSibling!),
        }));
      });
      expect(rows.map((row) => row.label)).toContain('기술 스택');
      for (const row of rows) {
        expect(
          Math.abs(row.termBaseline - row.valueBaseline),
          `${row.label} ${row.termBaseline} vs ${row.valueBaseline}`,
        ).toBeLessThanOrEqual(TOLERANCE);
      }
    });
  }

  test('패널 안 내용은 패널 밖으로 나가지 않는다(375, 긴 기술 이름 포함)', async ({ page }) => {
    await openProject(page, PROJECT_LONG_SLUG, { size: MOBILE });

    const result = await info(page).evaluate((panel) => {
      const outer = panel.getBoundingClientRect();
      return [...panel.querySelectorAll('*')].map((el) => ({
        tag: el.tagName,
        right: el.getBoundingClientRect().right - outer.right,
      }));
    });
    for (const item of result) expect(item.right, item.tag).toBeLessThanOrEqual(TOLERANCE);
  });
});

test.describe('긴 제목·긴 기술 이름: 넘침 없음 (규약 5)', () => {
  for (const width of WIDTHS) {
    test(`${width}px: 가로 스크롤이 없고 제목·패널이 화면 안에 있다`, async ({ page }) => {
      await openProject(page, PROJECT_LONG_SLUG, { size: { width, height: 900 } });

      await expectNoHorizontalScroll(page);
      const viewport = await page.evaluate(() => document.documentElement.clientWidth);
      for (const locator of [title(page), info(page), cover(page), body(page)]) {
        const box = await viewportBoxOf(locator);
        expect(box.left).toBeGreaterThanOrEqual(-TOLERANCE);
        expect(box.right).toBeLessThanOrEqual(viewport + TOLERANCE);
      }
    });
  }

  test('375px: 긴 기술 이름 배지가 패널 안에서 줄을 바꾼다', async ({ page }) => {
    await openProject(page, PROJECT_LONG_SLUG, { size: MOBILE });

    const badge = valueOf(page, '기술 스택').getByText(PROJECT_LONG_TECH_NAME, { exact: true });
    await expect(badge).toBeVisible();
    const [badgeBox, panel] = await Promise.all([viewportBoxOf(badge), viewportBoxOf(info(page))]);
    expect(badgeBox.right).toBeLessThanOrEqual(panel.right + TOLERANCE);
  });

  for (const width of [375, 768]) {
    test(`${width}px: 제목의 단어는 중간에서 꺾이지 않는다(한 줄보다 긴 단어 제외)`, async ({
      page,
    }) => {
      await openProject(page, PROJECT_LONG_SLUG, { size: { width, height: 900 } });

      expect(await wordsBrokenDespiteFitting(title(page))).toEqual([]);
    });
  }

  test('제목은 break-keep과 wrap-anywhere로 줄바꿈한다', async ({ page }) => {
    await openProject(page, PROJECT_LONG_SLUG, { size: MOBILE });

    const style = await title(page).evaluate((el) => {
      const s = getComputedStyle(el);
      return { wordBreak: s.wordBreak, overflowWrap: s.overflowWrap };
    });
    expect(style.wordBreak).toBe('keep-all');
    expect(style.overflowWrap).toBe('anywhere');
  });
});

test.describe('외부 링크: 새 탭 (규약 7)', () => {
  test('GitHub·Demo는 target=_blank, rel에 noopener noreferrer', async ({ page }) => {
    await openProject(page, PROJECT_FULL_SLUG);

    for (const link of [githubLink(page), demoLink(page)]) {
      await expect(link).toHaveAttribute('target', '_blank');
      const rel = ((await link.getAttribute('rel')) ?? '').split(/\s+/);
      expect(rel).toEqual(expect.arrayContaining(['noopener', 'noreferrer']));
    }
  });

  test('GitHub를 누르면 새 탭이 열리고 현재 탭은 그대로 남는다', async ({ page, context }) => {
    await context.route('https://git.example.invalid/**', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<title>ok</title>' }),
    );
    await openProject(page, PROJECT_FULL_SLUG);
    const before = page.url();

    const [popup] = await Promise.all([page.waitForEvent('popup'), githubLink(page).click()]);

    await popup.waitForLoadState();
    expect(popup.url()).toBe(PROJECT_GITHUB_URL);
    expect(page.url()).toBe(before);
    await expect(title(page)).toHaveText(full.title);
  });

  test('접근 가능한 이름은 "GitHub (새 탭)"·"Demo (새 탭)"이고 보이는 글자는 GitHub·Demo다', async ({
    page,
  }) => {
    await openProject(page, PROJECT_FULL_SLUG);

    await expect(githubLink(page)).toBeVisible();
    await expect(demoLink(page)).toBeVisible();
    const visible = await info(page).evaluate((panel) =>
      [...panel.querySelectorAll('a')].map((a) => (a.innerText ?? '').trim()),
    );
    expect(visible).toEqual(['GitHub', 'Demo']);
  });
});

test.describe('메타데이터 (규약 3)', () => {
  const originOf = (page: Page) => new URL(page.url()).origin;
  const sameInstant = (actual: string | undefined, expected: string) =>
    expect(new Date(actual ?? '').getTime()).toBe(new Date(expected).getTime());

  test('title은 프로젝트명에 템플릿 "| jblog"가 붙고 description은 summary다', async ({ page }) => {
    await openProject(page, PROJECT_FULL_SLUG);

    const meta = await readMeta(page);
    expect(meta.title).toBe(`${full.title} | jblog`);
    expect(meta.description).toBe(full.summary);
  });

  test('canonical은 /projects/<slug>의 절대 주소다', async ({ page }) => {
    await openProject(page, PROJECT_FULL_SLUG);

    const meta = await readMeta(page);
    expect(meta.canonical).toBe(`${originOf(page)}${pathOf(PROJECT_FULL_SLUG)}`);
  });

  test('Open Graph는 article이고 제목(템플릿 없음)·설명·수정 시각·썸네일을 담는다', async ({
    page,
  }) => {
    await openProject(page, PROJECT_FULL_SLUG);

    const { property } = await readMeta(page);
    expect(property['og:type']).toEqual(['article']);
    expect(property['og:title']).toEqual([full.title]);
    expect(property['og:description']).toEqual([full.summary]);
    expect(property['og:url']).toEqual([`${originOf(page)}${pathOf(PROJECT_FULL_SLUG)}`]);
    sameInstant(property['article:modified_time']?.[0], full.updatedAt);
    expect(property['og:image']?.[0]).toBe(`${originOf(page)}${full.thumbnailUrl}`);
  });

  test('Twitter 카드는 summary_large_image이고 썸네일을 쓴다', async ({ page }) => {
    await openProject(page, PROJECT_FULL_SLUG);

    const { name } = await readMeta(page);
    expect(name['twitter:card']).toEqual(['summary_large_image']);
    expect(name['twitter:title']).toEqual([full.title]);
    expect(name['twitter:image']?.[0]).toBe(`${originOf(page)}${full.thumbnailUrl}`);
  });

  test('프로젝트마다 자기 값이다(긴 제목 프로젝트)', async ({ page }) => {
    await openProject(page, PROJECT_LONG_SLUG);

    const meta = await readMeta(page);
    expect(meta.title).toBe(`${long.title} | jblog`);
    expect(meta.description).toBe(long.summary);
    expect(meta.canonical).toBe(`${originOf(page)}${pathOf(PROJECT_LONG_SLUG)}`);
  });
});

test.describe('자바스크립트가 꺼져도 보인다 (규약 14)', () => {
  test('제목·정보 패널·썸네일·본문이 서버 HTML에 있다', async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false, viewport: DESKTOP });
    const page = await context.newPage();
    try {
      const response = await page.goto(pathOf(PROJECT_FULL_SLUG));

      expect(response?.status()).toBe(OK_STATUS);
      await expect(title(page)).toHaveText(full.title);
      await expect(valueOf(page, '기간')).toHaveText('2025.03 – 진행 중');
      await expect(valueOf(page, '기술 스택').locator('span')).toHaveCount(full.techStacks.length);
      await expect(githubLink(page)).toHaveAttribute('href', PROJECT_GITHUB_URL);
      await expect(cover(page)).toHaveAttribute('src', full.thumbnailUrl);
      await expect(body(page)).toContainText(PROJECT_FULL_BODY_TEXT);
      await expect(body(page).locator('table')).toBeVisible();
    } finally {
      await context.close();
    }
  });

  // 상태 코드만 본다. generateMetadata가 notFound()를 던지면 Next가 본문 없는 셸을 내보내 JS를 끄면 화면이 비어 있다.
  // 글 상세(/blog/<없는 slug>)도 같은 동작임을 직접 확인했다(M4-06b ③). 404 화면 자체는 JS를 켠 테스트가 본다.
  test('없는 프로젝트는 자바스크립트가 꺼져도 상태 코드가 404다', async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    try {
      const response = await page.goto(pathOf(PROJECT_MISSING_SLUG));

      expect(response?.status()).toBe(NOT_FOUND_STATUS);
    } finally {
      await context.close();
    }
  });
});

test.describe('거부: 없는·비공개·이전 slug는 404 (규약 2)', () => {
  const MISSING = [PROJECT_MISSING_SLUG, PROJECT_OLD_SLUG];

  for (const slug of MISSING) {
    test(`${pathOf(slug)} → 상태 404와 사이트 404 화면, 다른 주소로 보내지 않는다`, async ({
      page,
      request,
    }) => {
      // 대조: 있는 프로젝트는 200이어야 한다(라우트가 없어서 나오는 404와 구분).
      expect((await request.get(pathOf(PROJECT_FULL_SLUG))).status()).toBe(OK_STATUS);
      expect((await request.get(pathOf(slug), { maxRedirects: 0 })).status()).toBe(
        NOT_FOUND_STATUS,
      );

      const response = await page.goto(pathOf(slug));
      expect(response?.status()).toBe(NOT_FOUND_STATUS);
      expect(new URL(page.url()).pathname).toBe(pathOf(slug));
      const main = page.locator('main');
      await expect(main.getByText('404', { exact: true })).toBeVisible();
      await expect(main.getByText(`${NOT_FOUND_TEXT}.`)).toBeVisible();
      await expect(main.getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/');
      await expect(page.locator('header').first()).toBeVisible();
      await expect(page.locator('footer')).toBeVisible();
      await expect(page.locator('h1')).toHaveCount(0);
      expect(await page.title()).toContain(NOT_FOUND_TEXT);
    });
  }

  test('하위 경로(/projects/<slug>/deeper)도 404다', async ({ request }) => {
    expect((await request.get(`${pathOf(PROJECT_FULL_SLUG)}/deeper`)).status()).toBe(
      NOT_FOUND_STATUS,
    );
  });

  test('404 화면은 접근성·가로 스크롤 문제가 없다', async ({ page }) => {
    await page.setViewportSize(MOBILE);
    await page.goto(pathOf(PROJECT_MISSING_SLUG));

    await expectNoHorizontalScroll(page);
  });
});

test.describe('거부: 내부 API 401·5xx는 404가 아니라 오류 (규약 2)', () => {
  for (const slug of [PROJECT_SERVER_ERROR_SLUG, PROJECT_UNAUTHORIZED_SLUG]) {
    test(`${pathOf(slug)}는 404가 아니고 사이트 공통 오류 화면이다`, async ({ page, request }) => {
      expect((await request.get(pathOf(slug))).status()).not.toBe(NOT_FOUND_STATUS);

      const response = await page.goto(pathOf(slug));
      expect(response?.status() ?? 0).not.toBe(NOT_FOUND_STATUS);
      await expect(page.getByText(`${NOT_FOUND_TEXT}.`)).toHaveCount(0);
      const alert = page.getByRole('alert').filter({ hasText: COMMON_ERROR_TEXT });
      await expect(alert).toBeVisible();
      await expect(alert.getByRole('button', { name: '다시 시도' })).toBeVisible();
      await expect(alert.getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/');
      await expect(page.locator('article h1')).toHaveCount(0);
    });
  }
});

test.describe('내부 API 호출은 한 번의 페이지 요청에 1번 (규약 1)', () => {
  test('generateMetadata와 페이지가 합쳐 내부 API를 1번만 부른다', async ({
    page,
    request,
  }, testInfo) => {
    // 서버 fetch 캐시가 같은 주소를 재사용하므로 재시도·반복마다 새 slug를 쓴다(픽스처가 접두사로 연다).
    const slug = `${PROJECT_CALL_PROBE_PREFIX}${testInfo.workerIndex}-${testInfo.retry}-${Date.now()}`;
    const callsOf = async () =>
      (
        (await (
          await request.get(
            `${FIXTURE_API_ORIGIN}${CALLS_PATH}?slug=${encodeURIComponent(projectCallKey(slug))}`,
          )
        ).json()) as { count: number }
      ).count;

    expect(await callsOf()).toBe(0);
    const response = await page.goto(pathOf(slug));
    expect(response?.status()).toBe(OK_STATUS);
    await expect(title(page)).toBeVisible();
    expect(await callsOf()).toBe(1);
  });
});

test.describe('원문·내부 API 비노출 (규약 10, 04 §2)', () => {
  test('원문(마크다운 문법·contentMd)이 HTML·RSC 응답에 그대로 실리지 않는다', async ({
    request,
  }) => {
    const html = await (await request.get(pathOf(PROJECT_FULL_SLUG))).text();

    expect(html).toContain('self.__next_f');
    expect(html, '상세가 그려진 응답').toContain(full.title);
    expect(html).toContain('<h1');
    expect(html).toContain(PROJECT_FULL_BODY_TEXT);
    for (const raw of [...PROJECT_RAW_FRAGMENTS, 'contentMd']) {
      expect(html, `원문 조각: ${raw}`).not.toContain(raw);
    }
  });

  test('RSC 요청(RSC: 1) 응답에도 원문·contentMd·내부 키가 없다', async ({ request }) => {
    const response = await request.get(pathOf(PROJECT_FULL_SLUG), { headers: { RSC: '1' } });

    expect(response.status()).toBe(OK_STATUS);
    expect(response.headers()['content-type']).toContain('text/x-component');
    const text = await response.text();
    expect(text, '상세가 담긴 RSC 응답').toContain(full.title);
    expect(text).not.toContain('<html');
    for (const raw of [...PROJECT_RAW_FRAGMENTS, 'contentMd', DEFAULT_FIXTURE_INTERNAL_KEY]) {
      expect(text, `원문 조각: ${raw}`).not.toContain(raw);
    }
  });

  test('HTML에 내부 키가 없다', async ({ request }) => {
    const html = await (await request.get(pathOf(PROJECT_FULL_SLUG))).text();

    expect(html).not.toContain(DEFAULT_FIXTURE_INTERNAL_KEY);
    expect(html.toLowerCase()).not.toContain('x-internal-key');
  });

  test('브라우저는 /internal/*·픽스처 API·내부 키 헤더를 부르지 않고 번들에 원문·키가 없다', async ({
    page,
  }) => {
    const urls: string[] = [];
    const keyed: string[] = [];
    const bundles: string[] = [];
    page.on('request', (request) => {
      urls.push(request.url());
      if ('x-internal-key' in request.headers()) keyed.push(request.url());
    });
    page.on('response', async (response) => {
      if (response.request().resourceType() !== 'script') return;
      bundles.push(await response.text().catch(() => ''));
    });

    await openProject(page, PROJECT_FULL_SLUG, { size: DESKTOP });
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForLoadState('networkidle');

    const paths = urls.map((url) => new URL(url).pathname);
    expect(paths.filter((p) => p.startsWith('/internal'))).toEqual([]);
    expect(paths.filter((p) => p.startsWith('/api/projects'))).toEqual([]);
    expect(urls.filter((url) => url.includes(':4100'))).toEqual([]);
    expect(keyed).toEqual([]);
    expect(bundles.length).toBeGreaterThan(0);
    for (const code of bundles) {
      expect(code).not.toContain(DEFAULT_FIXTURE_INTERNAL_KEY);
      expect(code).not.toContain('/internal/projects');
      expect(code).not.toContain(PROJECT_FULL_BODY_TEXT);
      for (const raw of PROJECT_RAW_FRAGMENTS) expect(code).not.toContain(raw);
    }
  });

  test('프록시를 거친 /internal/projects/{slug}는 브라우저 경로로 열리지 않는다(404, 키를 붙여도)', async ({
    request,
  }) => {
    expect((await request.get(`/internal/projects/${PROJECT_FULL_SLUG}`)).status()).toBe(
      NOT_FOUND_STATUS,
    );
    const withKey = await request.get(`/internal/projects/${PROJECT_FULL_SLUG}`, {
      headers: { 'X-Internal-Key': DEFAULT_FIXTURE_INTERNAL_KEY },
    });
    expect(withKey.status()).toBe(NOT_FOUND_STATUS);
    expect(await withKey.text()).not.toContain(full.title);
  });
});

test.describe('복사 방지: 기존 보호가 그대로 적용된다 (규약 11, 04 §2.5)', () => {
  async function openProtected(page: Page) {
    await grantClipboard(page);
    await openProject(page, PROJECT_FULL_SLUG, { size: DESKTOP });
    await recordEvents(page);
  }
  const targets = (page: Page): [string, Locator][] => [
    ['제목', title(page)],
    ['정보 패널', info(page).locator('dl')],
    ['본문 문단', body(page).locator('p').first()],
    ['코드 블록', body(page).locator('pre').first()],
  ];

  test('제목·정보 패널·본문·코드 블록은 user-select:none이다', async ({ page }) => {
    await openProtected(page);

    for (const [label, locator] of targets(page)) {
      const value = await locator.evaluate((el) => getComputedStyle(el).userSelect);
      expect(value, label).toBe('none');
    }
  });

  test('제목·정보 패널·본문을 드래그해도 선택 문자열이 비어 있다', async ({ page }) => {
    await openProtected(page);

    for (const [label, locator] of targets(page)) {
      await dragAcross(page, locator);
      expect(await selectionText(page), label).toBe('');
    }
  });

  test('본문에서 Cmd/Ctrl+C: 클립보드에 본문이 들어가지 않고 안내 토스트가 뜬다', async ({
    page,
  }) => {
    await openProtected(page);
    await primeClipboard(page);

    await body(page).locator('p').first().click({ clickCount: 3 });
    await page.keyboard.press(`${MOD}+c`);

    await expect(toast(page)).toHaveCount(1);
    expect(await readClipboard(page)).toBe(SENTINEL);
  });

  test('코드 블록 복사 버튼은 글 상세처럼 동작한다(클립보드 = 코드 원문, 안내 토스트 없음)', async ({
    page,
  }) => {
    await openProtected(page);
    const button = page.getByRole('button', { name: '코드 복사' }).first();
    const rendered = await body(page)
      .locator('pre')
      .first()
      .evaluate((el) => el.textContent ?? '');

    await button.click();

    expect(await readClipboard(page)).toBe(rendered);
    expect(rendered).toContain(PROJECT_FULL_CODE_TEXT);
    await expect(toast(page)).toHaveCount(0);
  });

  test('이미지(썸네일)는 끌어갈 수 없다', async ({ page }) => {
    await openProtected(page);

    await expect(cover(page)).toHaveAttribute('draggable', 'false');
  });
});
