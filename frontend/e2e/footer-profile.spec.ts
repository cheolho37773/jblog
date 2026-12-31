import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  FIXTURE_PROFILE,
  PROJECT_FULL_SLUG,
  PROFILE_EMAIL,
  PROFILE_INTRO,
  PROFILE_SOCIAL_LINKS,
} from './fixtures/server';
import { DESKTOP, MOBILE, openBlog } from './helpers/blog';
import { FULL_SLUG, TOLERANCE, boxOf, expectNoHorizontalScroll } from './helpers/post';
import {
  MOD,
  SENTINEL,
  dragAcross,
  grantClipboard,
  lastEvent,
  primeClipboard,
  readClipboard,
  recordEvents,
  selectionText,
  toast,
} from './helpers/protection';
import { THEMES, pinTheme, waitForFonts } from './helpers/theme';
import { wordsBrokenDespiteFitting } from './helpers/word-wrap';

// M4-07b ① 필수 검증(성공·거부·회귀): 공개 화면 Footer의 프로필 값(소개 · 이메일 · GitHub). 실제 빌드(prod) + 픽스처 서버 기준이다.
// 값은 UI §5.9, 지시서 동작 규약 3~5·9·10을 따른다. 픽스처 서버는 프로필을 항상 돌려주므로 모든 공개 화면의 Footer가 같은 값을 보인다.
// - 프로필 없음(404) → Footer 칸 생략은 풀스택 E2E(about.spec ①)와 Footer 단위 테스트가, 조회 실패(4xx·5xx·연결 실패)는 단위 테스트가 맡는다.
//   (공개 화면은 서버가 조회하고 성공 응답은 프론트 데이터 캐시에 남아, 이 환경에서는 실패를 만들 수 없다.)
// - Footer 배치·크기는 기존 그대로다(289 · 495 · 392, 칸 사이 20). 글꼴 폭은 CI(Linux)에서 달라지므로 줄 수·줄바꿈 여부에는 기대지 않고
//   계산값(좌표·스타일)으로 단언한다. 소셜 5종 가운데 Footer에는 GitHub만 나온다.

const GITHUB_URL = PROFILE_SOCIAL_LINKS.find((link) => link.type === 'github')!.url;
const OTHER_SOCIAL_NAMES = ['X', 'LinkedIn', 'YouTube', '웹사이트'];
const INFO_WIDTH = 289;
const LINKS_WIDTH = 495;
const CARD_WIDTH = 392;
const BLOCK_GAP = 20;
const ABOUT_TEXT_MAX_WIDTH = 280;
const MIN_TARGET = 44;
const HALF_TARGET = MIN_TARGET / 2;
const EDGE_INSET = 1;
const ALL_WIDTHS = [1920, 1440, 1280, 1024, 768, 375] as const;
const NOT_FOUND_STATUS = 404;

/** 공개 화면 8종(Home·목록·상세·검색·프로젝트 목록·프로젝트 상세·About·404). 404만 상태가 404다. */
const PUBLIC_PAGES = [
  { name: 'Home', path: '/', status: 200 },
  { name: '블로그 목록', path: '/blog', status: 200 },
  { name: '글 상세', path: `/blog/${FULL_SLUG}`, status: 200 },
  { name: '검색', path: `/search?q=${encodeURIComponent('캐시')}`, status: 200 },
  { name: '프로젝트 목록', path: '/projects', status: 200 },
  { name: '프로젝트 상세', path: `/projects/${PROJECT_FULL_SLUG}`, status: 200 },
  { name: 'About', path: '/about', status: 200 },
  { name: '404', path: '/nope', status: NOT_FOUND_STATUS },
] as const;

const footer = (page: Page) => page.getByRole('contentinfo');
const aboutHeading = (page: Page) =>
  footer(page).getByRole('heading', { name: 'About', exact: true });
const infoBlock = (page: Page) => aboutHeading(page).locator('xpath=..');
const aboutText = (page: Page) => infoBlock(page).locator('p');
const quickLinkHeading = (page: Page) => footer(page).getByRole('heading', { name: 'Quick Link' });
const linksBlock = (page: Page) => quickLinkHeading(page).locator('xpath=../..');
const card = (page: Page) => footer(page).locator('[class*="bg-footer-card"]');
const emailLink = (page: Page) => footer(page).locator('a[href^="mailto:"]');
const githubLink = (page: Page) => footer(page).getByRole('link', { name: 'GitHub', exact: true });
const copyButton = (page: Page) => footer(page).getByRole('button', { name: '주소 복사' });

const near = (actual: number, expected: number, label = '') =>
  expect(Math.abs(actual - expected), `${label} ${actual} vs ${expected}`).toBeLessThanOrEqual(
    TOLERANCE,
  );

/** 상태 코드를 확인하고 연다(404 화면은 200이 아니라서 openBlog를 쓰지 않는다). 상태 기본값은 200이다. */
async function openPublic(
  page: Page,
  path: string,
  view: { width: number; height: number; status?: number } = DESKTOP,
) {
  const { status = 200, ...size } = view;
  if (status === 200) return openBlog(page, path, { size });
  await page.setViewportSize(size);
  const response = await page.goto(path);
  expect(response?.status(), `${path} 응답 상태`).toBe(status);
  await waitForFonts(page);
}

/** Footer가 화면 아래에 있으므로 대상을 스크롤해 뷰포트 안에 둔 뒤 끈다. 화면 밖이면 선택이 비어 헛통과한다. */
async function dragInView(page: Page, target: Locator) {
  await target.scrollIntoViewIfNeeded();
  await expect(target).toBeInViewport();
  await dragAcross(page, target);
}

test.describe('값: 모든 공개 화면의 Footer에 소개·이메일·GitHub (규약 3)', () => {
  for (const { name, path, status } of PUBLIC_PAGES) {
    test(`${name}(${path}): About 소개 · Contact Me 카드(이메일·주소 복사·GitHub)가 있고 다른 소셜은 없다`, async ({
      page,
    }) => {
      await openPublic(page, path, { ...DESKTOP, status });

      await expect(aboutHeading(page)).toBeVisible();
      await expect(aboutText(page)).toHaveText(PROFILE_INTRO);
      await expect(footer(page).getByRole('heading', { name: 'Contact Me' })).toBeVisible();
      await expect(emailLink(page)).toHaveCount(1);
      await expect(emailLink(page)).toHaveAttribute('href', `mailto:${PROFILE_EMAIL}`);
      await expect(emailLink(page)).toHaveText(PROFILE_EMAIL);
      await expect(copyButton(page)).toBeVisible();
      await expect(githubLink(page)).toHaveAttribute('href', GITHUB_URL);
      await expect(githubLink(page)).toHaveAttribute('target', '_blank');
      await expect(githubLink(page)).toHaveAttribute('rel', /noopener/);
      await expect(githubLink(page)).toHaveAttribute('rel', /noreferrer/);
      // 다른 소셜(X·LinkedIn·YouTube·웹사이트)과 이력서는 Footer에 나오지 않는다.
      for (const social of OTHER_SOCIAL_NAMES) {
        await expect(
          footer(page).getByRole('link', { name: new RegExp(social) }),
          social,
        ).toHaveCount(0);
      }
      await expect(footer(page).locator('a[target="_blank"]')).toHaveCount(1);
      await expect(footer(page).getByRole('link', { name: /이력서/ })).toHaveCount(0);
    });
  }

  test('Footer 소개는 프로필 intro이고 약력(bio)·헤드라인은 아니다', async ({ page }) => {
    await openPublic(page, '/');

    await expect(aboutText(page)).toHaveText(FIXTURE_PROFILE.intro);
    await expect(footer(page)).not.toContainText(FIXTURE_PROFILE.bio.slice(0, 20));
    await expect(footer(page)).not.toContainText('헤드라인');
  });

  test('연락처 카드 안의 이메일·복사 버튼·GitHub는 카드 안에 있다', async ({ page }) => {
    await openPublic(page, '/');
    const cardBox = await boxOf(card(page));

    for (const target of [emailLink(page), copyButton(page), githubLink(page)]) {
      const box = await boxOf(target);
      expect(box.left).toBeGreaterThanOrEqual(cardBox.left - TOLERANCE);
      expect(box.right).toBeLessThanOrEqual(cardBox.right + TOLERANCE);
      expect(box.top).toBeGreaterThanOrEqual(cardBox.top - TOLERANCE);
      expect(box.bottom).toBeLessThanOrEqual(cardBox.bottom + TOLERANCE);
    }
  });

  test('자바스크립트를 꺼도 Footer 소개·이메일·GitHub가 보인다 (규약 10)', async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    try {
      const page = await context.newPage();
      await page.setViewportSize(DESKTOP);
      const response = await page.goto('/blog');
      expect(response?.status()).toBe(200);

      await expect(aboutText(page)).toHaveText(PROFILE_INTRO);
      await expect(emailLink(page)).toHaveAttribute('href', `mailto:${PROFILE_EMAIL}`);
      await expect(githubLink(page)).toHaveAttribute('href', GITHUB_URL);
    } finally {
      await context.close();
    }
  });
});

test.describe('칸 폭과 간격: 소개 289 · Links 495 · 카드 392, 칸 사이 20 (UI §5.9)', () => {
  for (const width of [1920, 1440, 1280]) {
    test(`${width}px: 세 칸의 폭·간격이 기획 값이고 소개 문단은 280을 넘지 않는다`, async ({
      page,
    }) => {
      await openPublic(page, '/', { width, height: 900 });
      const [info, links, cardBox, about] = await Promise.all([
        boxOf(infoBlock(page)),
        boxOf(linksBlock(page)),
        boxOf(card(page)),
        boxOf(aboutText(page)),
      ]);

      near(info.width, INFO_WIDTH, '소개 칸 폭');
      near(links.width, LINKS_WIDTH, 'Links 칸 폭');
      near(cardBox.width, CARD_WIDTH, '카드 폭');
      near(links.left - info.right, BLOCK_GAP, '소개 ↔ Links');
      near(cardBox.left - links.right, BLOCK_GAP, 'Links ↔ 카드');
      expect(about.width).toBeLessThanOrEqual(ABOUT_TEXT_MAX_WIDTH + TOLERANCE);
      near(about.left, info.left, '소개 문단은 칸 왼쪽에서 시작');
    });
  }

  test('1440: 세 칸이 같은 줄에서 시작하고 합쳐 콘텐츠 폭 1216이다', async ({ page }) => {
    await openPublic(page, '/', { width: 1440, height: 900 });
    const [info, links, cardBox] = await Promise.all([
      boxOf(infoBlock(page)),
      boxOf(linksBlock(page)),
      boxOf(card(page)),
    ]);

    near(info.top, links.top, '소개 ↔ Links 위쪽');
    near(info.top, cardBox.top, '소개 ↔ 카드 위쪽');
    near(cardBox.right - info.left, 1216, '왼쪽 끝 ↔ 오른쪽 끝');
  });

  test('1280: Category 칸 폭 207.5, Quick Link ─80─ Category 간격은 그대로다', async ({ page }) => {
    await openPublic(page, '/', { width: 1280, height: 900 });
    const category = await boxOf(
      footer(page).getByRole('heading', { name: 'Category' }).locator('xpath=..'),
    );
    const quick = await boxOf(quickLinkHeading(page).locator('xpath=..'));

    near(category.width, 207.5, 'Category 칸 폭');
    near(category.left - quick.right, 80, 'Quick Link ↔ Category');
  });

  test('소개 문단은 16/24 muted이고 Jakarta, 제목은 600 18/28이다 (기존 Info 글자 그대로)', async ({
    page,
  }) => {
    await pinTheme(page, 'light');
    await openPublic(page, '/');

    const style = (locator: Locator) =>
      locator.evaluate((element) => {
        const s = getComputedStyle(element);
        return {
          fontSize: s.fontSize,
          lineHeight: s.lineHeight,
          fontWeight: s.fontWeight,
          fontFamily: s.fontFamily,
          color: s.color,
          maxWidth: s.maxWidth,
        };
      });
    const text = await style(aboutText(page));
    const title = await style(aboutHeading(page));

    expect(text).toMatchObject({
      fontSize: '16px',
      lineHeight: '24px',
      color: 'rgb(105, 106, 117)',
      maxWidth: '280px',
    });
    expect(text.fontFamily).toMatch(/jakarta/i);
    expect(title).toMatchObject({ fontSize: '18px', lineHeight: '28px', fontWeight: '600' });
  });
});

test.describe('배치: 1024 · 768 · 375 (UI §5.9)', () => {
  test('1024: 소개 · Links · 카드가 한 줄에 왼쪽부터 차례로 놓인다', async ({ page }) => {
    await openPublic(page, '/', { width: 1024, height: 900 });
    const [info, links, cardBox] = await Promise.all([
      boxOf(infoBlock(page)),
      boxOf(linksBlock(page)),
      boxOf(card(page)),
    ]);

    near(info.top, links.top, '소개 ↔ Links 위쪽');
    near(info.top, cardBox.top, '소개 ↔ 카드 위쪽');
    expect(info.right).toBeLessThanOrEqual(links.left + TOLERANCE);
    expect(links.right).toBeLessThanOrEqual(cardBox.left + TOLERANCE);
    expect(cardBox.right).toBeLessThanOrEqual(1024 + TOLERANCE);
  });

  test('768: 소개와 Links가 윗줄에 나란히 있고 카드는 아랫줄에 두 칸 폭으로 놓인다', async ({
    page,
  }) => {
    await openPublic(page, '/', { width: 768, height: 900 });
    const [info, links, cardBox] = await Promise.all([
      boxOf(infoBlock(page)),
      boxOf(linksBlock(page)),
      boxOf(card(page)),
    ]);

    near(info.top, links.top, '소개 ↔ Links 위쪽');
    expect(info.right).toBeLessThanOrEqual(links.left + TOLERANCE);
    expect(cardBox.top).toBeGreaterThanOrEqual(Math.max(info.bottom, links.bottom) - TOLERANCE);
    near(cardBox.left, info.left, '카드 왼쪽 = 소개 왼쪽');
    near(cardBox.right, links.right, '카드 오른쪽 = Links 오른쪽(두 칸 폭)');
  });

  test('375: 소개 → Links → 카드가 위에서 아래로 쌓이고 왼쪽이 같다', async ({ page }) => {
    await openPublic(page, '/', MOBILE);
    const [info, links, cardBox] = await Promise.all([
      boxOf(infoBlock(page)),
      boxOf(linksBlock(page)),
      boxOf(card(page)),
    ]);

    expect(info.bottom).toBeLessThanOrEqual(links.top + TOLERANCE);
    expect(links.bottom).toBeLessThanOrEqual(cardBox.top + TOLERANCE);
    near(info.left, links.left, '소개 ↔ Links 왼쪽');
    near(info.left, cardBox.left, '소개 ↔ 카드 왼쪽');
    near(cardBox.width, 343, '카드 폭(화면 폭 − 좌우 gutter)');
  });
});

test.describe('넘침 없음 (규약 5)', () => {
  for (const width of ALL_WIDTHS) {
    for (const { name, path, status } of [PUBLIC_PAGES[0], PUBLIC_PAGES[2], PUBLIC_PAGES[7]]) {
      test(`${width}px ${name}: 가로 넘침이 없고 Footer 안 모든 요소가 화면 안에 있다`, async ({
        page,
      }) => {
        await openPublic(page, path, { width, height: 900, status });

        await expectNoHorizontalScroll(page);
        const outside = await footer(page).evaluate((root, viewport) => {
          return Array.from(root.querySelectorAll<HTMLElement>('*'))
            .filter((element) => {
              const rect = element.getBoundingClientRect();
              return rect.width > 0 && (rect.left < -0.5 || rect.right > viewport + 0.5);
            })
            .map((element) => element.tagName.toLowerCase());
        }, width);
        expect(outside).toEqual([]);
      });
    }
  }

  for (const width of [1440, 768, 375]) {
    test(`${width}px: 공백 없는 긴 소개 낱말도 칸(280)을 넘지 않고 이메일은 카드 안에서 꺾인다`, async ({
      page,
    }) => {
      await openPublic(page, '/', { width, height: 900 });
      // 값이 아주 긴 경우(공백 없는 한 낱말)를 소개 칸에 직접 넣어 본다. 같은 클래스가 줄바꿈을 정한다.
      await aboutText(page).evaluate((element) => {
        element.textContent = `Supercalifragilisticexpialidocious${'x'.repeat(80)}`;
      });

      const [about, cardBox] = await Promise.all([boxOf(aboutText(page)), boxOf(card(page))]);
      expect(about.width).toBeLessThanOrEqual(ABOUT_TEXT_MAX_WIDTH + TOLERANCE);
      const scrollGap = await aboutText(page).evaluate((el) => el.scrollWidth - el.clientWidth);
      expect(scrollGap).toBeLessThanOrEqual(0);
      await expectNoHorizontalScroll(page);
      const email = await boxOf(emailLink(page));
      expect(email.right).toBeLessThanOrEqual(cardBox.right + TOLERANCE);
    });
  }

  test('소개의 줄바꿈은 공백으로 이어 보이고(white-space 보존 없음) 한글 낱말은 중간에서 꺾이지 않는다', async ({
    page,
  }) => {
    for (const size of [DESKTOP, MOBILE]) {
      await openPublic(page, '/', size);
      const style = await aboutText(page).evaluate((element) => {
        const s = getComputedStyle(element);
        return { whiteSpace: s.whiteSpace, wordBreak: s.wordBreak, overflowWrap: s.overflowWrap };
      });

      expect(style.whiteSpace).not.toMatch(/pre/);
      expect(style.wordBreak).toBe('keep-all');
      expect(style.overflowWrap).toBe('anywhere');
      expect(await wordsBrokenDespiteFitting(aboutText(page))).toEqual([]);
      // 줄바꿈 문자는 DOM에 그대로 있어도 화면에서는 한 문단으로 이어진다(<br>·블록이 없다).
      await expect(aboutText(page).locator('br')).toHaveCount(0);
      await expect(infoBlock(page).locator('p')).toHaveCount(1);
    }
  });
});

test.describe('터치 영역 44 (UI §4.2)', () => {
  /**
   * 요소 중심에서 44x44 영역의 가장자리(부족한 축만)를 elementFromPoint로 찍어 같은 요소가 잡히는지 본다.
   * 대상이 없거나 화면 밖(스크롤 전)이면 아무것도 보지 못하므로, 스크롤한 뒤 문제를 돌려준다.
   */
  async function hitAreaProblems(page: Page, target: Locator): Promise<string[]> {
    await target.scrollIntoViewIfNeeded();
    await expect(target).toBeInViewport();
    return target.evaluate(
      (element, { half, inset }) => {
        const reach = half - inset;
        const box = element.getBoundingClientRect();
        const cx = box.left + box.width / 2;
        const cy = box.top + box.height / 2;
        const probes: [string, number, number][] = [];
        if (box.height < half * 2) probes.push(['위', cx, cy - reach], ['아래', cx, cy + reach]);
        if (box.width < half * 2) probes.push(['왼쪽', cx - reach, cy], ['오른쪽', cx + reach, cy]);
        return probes
          .filter(([, x, y]) => {
            const hit = document.elementFromPoint(x, y);
            return !hit || !element.contains(hit);
          })
          .map(([side]) => side);
      },
      { half: HALF_TARGET, inset: EDGE_INSET },
    );
  }

  for (const size of [MOBILE, DESKTOP]) {
    test(`${size.width}px: 이메일 링크·GitHub 링크의 눌리는 영역이 44x44 이상이다`, async ({
      page,
    }) => {
      await openPublic(page, '/', size);

      expect(await hitAreaProblems(page, emailLink(page)), '이메일').toEqual([]);
      expect(await hitAreaProblems(page, githubLink(page)), 'GitHub').toEqual([]);
    });
  }

  // 터치 기기 기준(375px, layout.spec의 "히트 영역 44x44"와 같다). 주소 복사 버튼은 공용 CopyTextButton이다.
  // 규약 12: 눌리는 영역 44는 공용 컴포넌트의 기본값(after:-inset-y-1.75)이 맞춘다. Footer·연락처·글 링크 복사가 모두 같다.
  test('375px: 주소 복사 버튼의 눌리는 영역이 44x44 이상이다', async ({ page }) => {
    await openPublic(page, '/', MOBILE);

    expect(await hitAreaProblems(page, copyButton(page))).toEqual([]);
  });

  test('375px: 글 상세의 "링크 복사" 버튼도 눌리는 영역이 44x44 이상이다(공용 기본값)', async ({
    page,
  }) => {
    await openPublic(page, `/blog/${FULL_SLUG}`, MOBILE);

    const button = page.locator('main article').getByRole('button', { name: '링크 복사' });
    expect(await hitAreaProblems(page, button)).toEqual([]);
  });
});

/** 규약 13: Contact Me 카드 안쪽 순서·정렬. 글꼴 폭에 기대지 않고 DOM 글자를 바꿔 짧은·긴 이메일을 모두 잰다. */
test.describe('Contact Me 카드 안쪽 배치 (규약 13)', () => {
  const SHORT_EMAIL = 'a@b.co';
  const boxes = (page: Page) =>
    Promise.all([boxOf(emailLink(page)), boxOf(copyButton(page)), boxOf(githubLink(page))]);

  test('긴 이메일: 복사 버튼이 이메일 바로 아래 줄에 있고 GitHub보다 위다', async ({ page }) => {
    await openPublic(page, '/', { width: 375, height: 900 });
    const [email, copy, github] = await boxes(page);

    expect(copy.top).toBeGreaterThanOrEqual(email.bottom - TOLERANCE);
    expect(copy.bottom).toBeLessThanOrEqual(github.top + TOLERANCE);
    near(copy.left, email.left, '복사 버튼 왼쪽 = 이메일 왼쪽');
  });

  for (const width of [1440, 375]) {
    test(`${width}px 짧은 이메일: 복사 버튼은 이메일과 같은 줄 오른쪽이고 GitHub보다 위다`, async ({
      page,
    }) => {
      await openPublic(page, '/', { width, height: 900 });
      await emailLink(page).evaluate((element, text) => (element.textContent = text), SHORT_EMAIL);
      const [email, copy, github] = await boxes(page);

      expect(copy.left).toBeGreaterThanOrEqual(email.right - TOLERANCE);
      near(copy.top + copy.height / 2, email.top + email.height / 2, '같은 줄(세로 가운데)');
      expect(github.top).toBeGreaterThanOrEqual(Math.max(email.bottom, copy.bottom) - TOLERANCE);
    });
  }

  for (const width of [1440, 375]) {
    test(`${width}px: GitHub 아이콘(svg) 왼쪽 끝 = 이메일 글자 왼쪽 끝이고 눌리는 영역은 44x44다`, async ({
      page,
    }) => {
      await openPublic(page, '/', { width, height: 900 });
      const [email, , github] = await boxes(page);
      const icon = await boxOf(githubLink(page).locator('svg'));

      near(icon.left, email.left, '아이콘 왼쪽 = 이메일 왼쪽');
      near(github.left, email.left, '링크 왼쪽 = 이메일 왼쪽');
      expect(github.width).toBeGreaterThanOrEqual(MIN_TARGET - TOLERANCE);
      expect(github.height).toBeGreaterThanOrEqual(MIN_TARGET - TOLERANCE);
    });
  }

  test('값이 하나만 있으면 빈 줄 없이 카드 안여백 32만 남는다(이메일만 / GitHub만)', async ({
    page,
  }) => {
    const bottomGap = async (hide: 'github' | 'email') => {
      await openPublic(page, '/');
      return card(page).evaluate((root, which) => {
        const rows = root.querySelectorAll<HTMLElement>('.allow-select');
        // 이메일 줄 = mailto를 가진 .allow-select의 한 단계 위(복사 버튼과 한 줄), GitHub 줄 = 그 밖의 .allow-select
        const emailRow = Array.from(rows).find((r) =>
          r.querySelector('a[href^="mailto:"]'),
        )!.parentElement!;
        const githubRow = Array.from(rows).find((r) => !r.querySelector('a[href^="mailto:"]'))!;
        (which === 'github' ? githubRow : emailRow).remove();
        const left = (which === 'github' ? emailRow : githubRow).getBoundingClientRect();
        const heading = root.querySelector('h2')!.getBoundingClientRect();
        return {
          below: root.getBoundingClientRect().bottom - left.bottom,
          above: left.top - heading.bottom,
        };
      }, hide);
    };

    for (const hide of ['github', 'email'] as const) {
      const gap = await bottomGap(hide);
      // 카드 아래 안쪽 여백 32(+ 테두리 1), 제목과 연락처 줄 사이 30 — 지운 줄의 간격이 남아 있지 않다
      expect(Math.abs(gap.below - 33), `${hide} 제거 뒤 아래`).toBeLessThanOrEqual(TOLERANCE + 1);
      near(gap.above, 30, `${hide} 제거 뒤 제목 아래`);
    }
  });
});

test.describe('복사 규칙: 이메일·GitHub만 선택할 수 있다 (규약 9)', () => {
  const PAGES_WITH_FOOTER = [PUBLIC_PAGES[0], PUBLIC_PAGES[2], PUBLIC_PAGES[4], PUBLIC_PAGES[6]];

  for (const { name, path } of PAGES_WITH_FOOTER) {
    test(`${name}: Footer 이메일은 드래그로 선택되고 소개 글은 선택되지 않는다`, async ({
      page,
    }) => {
      await grantClipboard(page);
      await openPublic(page, path);
      await recordEvents(page);

      // 긴 이메일은 카드 안에서 여러 줄로 꺾이므로 첫 줄을 끌면 앞부분만 선택된다. 비어 있지 않고 이메일의 앞부분이면 선택된 것이다.
      await dragInView(page, emailLink(page));
      const selected = await selectionText(page);
      expect(selected.length).toBeGreaterThan(8);
      expect(PROFILE_EMAIL.startsWith(selected.trim())).toBe(true);

      await page.evaluate(() => window.getSelection()?.removeAllRanges());
      await dragInView(page, aboutText(page));
      expect(await selectionText(page)).toBe('');
      await dragInView(page, aboutHeading(page));
      expect(await selectionText(page)).toBe('');
    });
  }

  test('user-select: 이메일·GitHub 링크는 text, 소개 글·제목·카드 제목은 none이다', async ({
    page,
  }) => {
    await openPublic(page, '/');
    const userSelect = (locator: Locator) =>
      locator.evaluate((element) => getComputedStyle(element).userSelect);

    expect(await userSelect(emailLink(page))).toBe('text');
    expect(await userSelect(githubLink(page))).toBe('text');
    expect(await userSelect(aboutText(page))).toBe('none');
    expect(await userSelect(aboutHeading(page))).toBe('none');
    expect(await userSelect(footer(page).getByRole('heading', { name: 'Contact Me' }))).toBe(
      'none',
    );
    expect(await userSelect(quickLinkHeading(page))).toBe('none');
  });

  test('소개 글을 Cmd/Ctrl+C로 복사하려 하면 막히고 안내 토스트가 뜬다, 이메일은 복사된다', async ({
    page,
  }) => {
    await grantClipboard(page);
    await openPublic(page, '/');
    await recordEvents(page);
    await primeClipboard(page);

    await aboutText(page).scrollIntoViewIfNeeded();
    await aboutText(page).evaluate((element) => window.getSelection()?.selectAllChildren(element));
    await page.keyboard.press(`${MOD}+c`);
    await expect(toast(page)).toHaveCount(1);
    expect(await readClipboard(page)).toBe(SENTINEL);

    await dragInView(page, emailLink(page));
    const selected = await selectionText(page);
    expect(selected.length).toBeGreaterThan(8);
    await page.keyboard.press(`${MOD}+c`);
    expect(await readClipboard(page)).toBe(selected);
    // 허용된 복사는 CopyGuard가 기본 동작을 막지 않는다.
    expect((await lastEvent(page, 'keydown'))?.prevented).toBe(false);
  });

  test('주소 복사 버튼: 클립보드에 이메일 주소만 들어가고 성공을 알린다 (글 상세·404에서도)', async ({
    page,
  }) => {
    await grantClipboard(page);
    for (const { path, status } of [PUBLIC_PAGES[2], PUBLIC_PAGES[7]]) {
      await openPublic(page, path, { ...DESKTOP, status });
      await primeClipboard(page);

      await copyButton(page).scrollIntoViewIfNeeded();
      await copyButton(page).click();

      expect(await readClipboard(page)).toBe(PROFILE_EMAIL);
      await expect(page.getByRole('status').filter({ hasText: '주소를 복사했습니다' })).toHaveCount(
        1,
      );
    }
  });
});

test.describe('접근성: axe serious·critical 0 (Light·Dark)', () => {
  const BLOCKING = ['serious', 'critical'];

  for (const theme of THEMES) {
    for (const { name, path, status } of [PUBLIC_PAGES[0], PUBLIC_PAGES[2], PUBLIC_PAGES[7]]) {
      for (const size of [DESKTOP, MOBILE]) {
        test(`${theme} ${size.width}px ${name}: Footer에 심각한 접근성 위반이 없다`, async ({
          page,
        }) => {
          await pinTheme(page, theme);
          await openPublic(page, path, { ...size, status });

          const { violations } = await new AxeBuilder({ page }).include('footer').analyze();
          const blocking = violations
            .filter((violation) => BLOCKING.includes(violation.impact ?? ''))
            .map((violation) => ({
              rule: violation.id,
              targets: violation.nodes.map((node) => node.target.join(' ')),
            }));
          expect(blocking).toEqual([]);
        });
      }
    }
  }

  test('Footer의 제목 단계: 소개·Quick Link·Category·Contact Me가 모두 h2이다', async ({
    page,
  }) => {
    await openPublic(page, '/');

    await expect(footer(page).getByRole('heading', { level: 2 })).toHaveText([
      'About',
      'Quick Link',
      'Category',
      'Contact Me',
    ]);
    await expect(footer(page).getByRole('heading', { level: 1 })).toHaveCount(0);
  });
});

test.describe('회귀: 관리자 화면·로그인에는 사이트 Footer가 없다', () => {
  test('/admin/login에는 Footer(contentinfo)와 프로필 연락처가 없다', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    const response = await page.goto('/admin/login');

    expect(response?.status()).toBe(200);
    await expect(footer(page)).toHaveCount(0);
    await expect(page.locator('a[href^="mailto:"]')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Contact Me' })).toHaveCount(0);
  });
});
