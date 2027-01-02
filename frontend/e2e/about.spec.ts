import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  EXPERIENCE_LONG_COMPANY,
  EXPERIENCE_NO_LOGO_COMPANY,
  FIXTURE_EXPERIENCES,
  FIXTURE_PROFILE,
  FIXTURE_TECH_STACKS,
  PROFILE_BIO,
  PROFILE_EMAIL,
  PROFILE_RESUME_URL,
} from './fixtures/server';
import { DESKTOP, MOBILE, WIDTHS, openBlog } from './helpers/blog';
import {
  TOLERANCE,
  boxOf,
  expectNoHorizontalScroll,
  jsonLdOfType,
  readJsonLd,
  readMeta,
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

// M4-07a ① 필수 검증(성공·거부·회귀): `/about`. 실제 빌드(prod) + 픽스처 서버 기준이다.
// 간격은 요소 사각형 기준 ±1px. 값은 UI §6.4~6.6·§7.5, 지시서 동작 규약 5~16을 따른다.
// 연락처 안내 문단은 없다(개발자 결정 2026-12-26): 제목 "Contact" 바로 아래에 이메일 줄이 온다.
// axe(serious·critical 0)와 색·폰트 토큰 준수는 helpers/review-pages.ts의 `/about`으로 axe-pages·rule-compliance-pages가 검사한다.
// 글꼴 폭은 CI에서 달라지므로 줄바꿈 여부에는 기대지 않고 계산값(좌표·스타일)으로 단언한다.

const OK_STATUS = 200;
const profile = FIXTURE_PROFILE;
const CONTAINER_WIDTH: Record<number, number> = { 1440: 1216, 1024: 960, 768: 720, 375: 343 };
const SOCIAL_NAMES = ['GitHub', 'X', 'LinkedIn', 'YouTube', '웹사이트'].map(
  (name) => `${name} (새 탭)`,
);
const PERIODS = ['2024.03 – 진행 중', '2021.09 – 2024.02', '2019.01', '2017.05 – 2018.12'];

/** 대상을 화면 안으로 스크롤하고(dragAcross는 스크롤하지 않는다) 뷰포트 안에 있음을 확인한 뒤 끈다. 화면 밖이면 선택이 비어 헛통과한다. */
async function dragInView(page: Page, target: Locator) {
  await target.scrollIntoViewIfNeeded();
  await expect(target).toBeInViewport();
  await dragAcross(page, target);
}

const near = (actual: number, expected: number) =>
  expect(Math.abs(actual - expected), `${actual} vs ${expected}`).toBeLessThanOrEqual(TOLERANCE);

const openAbout = (page: Page, view: Parameters<typeof openBlog>[2] = { size: DESKTOP }) =>
  openBlog(page, '/about', view);

const author = (page: Page) => page.getByTestId('author-info');
const h1 = (page: Page) => page.getByRole('heading', { level: 1 });
const sectionWith = (page: Page, name: string) =>
  page.locator('main section').filter({
    has: page.getByRole('heading', { level: 2, name, exact: true }),
  });
const techSection = (page: Page) => sectionWith(page, 'Experience with');
const experienceSection = (page: Page) => sectionWith(page, 'Experience');
const experienceList = (page: Page) => page.getByRole('list', { name: '경력' });
const experienceItems = (page: Page) => experienceList(page).getByRole('listitem');
const contact = (page: Page) => page.locator('section#contact');
const footer = (page: Page) => page.locator('footer');
const bio = (page: Page) => author(page).locator('p');
const authorSocial = (page: Page) => author(page).getByRole('list', { name: '소셜 링크' });
const contactSocial = (page: Page) => contact(page).getByRole('list', { name: '소셜 링크' });
const emailLink = (page: Page) => contact(page).getByRole('link', { name: PROFILE_EMAIL });

/** 없는 변수면 상속색이 조용히 나와 우연히 맞을 수 있으므로 정의되어 있는지부터 확인한다. */
const tokenColor = (page: Page, token: string): Promise<string> =>
  page.evaluate((name) => {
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

const styleOf = (locator: Locator) =>
  locator.evaluate((el) => {
    const s = getComputedStyle(el);
    return {
      fontSize: s.fontSize,
      lineHeight: s.lineHeight,
      fontWeight: s.fontWeight,
      fontFamily: s.fontFamily,
      color: s.color,
      textAlign: s.textAlign,
      whiteSpace: s.whiteSpace,
      userSelect: s.userSelect,
      textTransform: s.textTransform,
    };
  });

test('구조화 데이터 Person: 이름·직함·주소·소셜이 있고 이메일은 없다 (M5-05)', async ({ page }) => {
  await openAbout(page);

  const person = jsonLdOfType(await readJsonLd(page), 'Person');
  expect(person).toMatchObject({
    name: profile.name,
    jobTitle: profile.title,
    url: `${new URL(page.url()).origin}/about`,
    sameAs: profile.socialLinks.map((link) => link.url),
  });
  expect(JSON.stringify(person)).not.toContain(profile.email);
});

test.describe('구성: 순서·값·제목 단계 (UI §7.5, 규약 5·7)', () => {
  test('작성자 소개 → 기술 로고 → 경력 → 연락처 → Footer 순서로 이어진다', async ({ page }) => {
    await openAbout(page);

    const boxes = await Promise.all(
      [author(page), techSection(page), experienceSection(page), contact(page), footer(page)].map(
        boxOf,
      ),
    );
    const tops = boxes.map((box) => box.top);
    expect(tops).toEqual([...tops].sort((a, b) => a - b));
    for (let index = 0; index < boxes.length - 1; index += 1) {
      expect(boxes[index]!.bottom).toBeLessThanOrEqual(boxes[index + 1]!.top + TOLERANCE);
    }
  });

  test('h1은 작성자 소개의 이름 하나이고, 섹션 제목은 h2, 경력 항목은 h3이다', async ({ page }) => {
    await openAbout(page);

    await expect(page.locator('h1')).toHaveCount(1);
    await expect(h1(page)).toHaveText(profile.name);
    await expect(author(page).getByRole('heading', { level: 1 })).toHaveCount(1);
    await expect(page.locator('main h2')).toHaveText(['Experience with', 'Experience', 'Contact']);
    await expect(page.locator('main h3')).toHaveCount(FIXTURE_EXPERIENCES.length);
    await expect(experienceList(page).locator('h3')).toHaveCount(FIXTURE_EXPERIENCES.length);
  });

  test('Navbar에서 About만 활성(aria-current)이고 Contact는 활성 표시가 없다', async ({ page }) => {
    await openAbout(page);

    const banner = page.getByRole('banner');
    await expect(banner.getByRole('link', { name: 'About', exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(banner.getByRole('link', { name: 'Contact', exact: true })).not.toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  test('작성자 소개: 직함·소개문(여러 줄 그대로)·아바타 첫 글자', async ({ page }) => {
    await openAbout(page);

    await expect(author(page).getByText(profile.title, { exact: true })).toBeVisible();
    expect(await bio(page).evaluate((el) => el.textContent)).toBe(PROFILE_BIO);
    expect(['pre-line', 'pre-wrap']).toContain((await styleOf(bio(page))).whiteSpace);
    const lineHeight = 26;
    const height = (await boxOf(bio(page))).height;
    expect(height, '소개문은 최소 4줄(줄바꿈 3번)').toBeGreaterThanOrEqual(lineHeight * 4 - 1);
    const avatar = author(page).getByRole('img', { name: profile.name });
    await expect(avatar).toHaveText('F');
  });

  test('소셜 링크: 작성자 소개와 연락처 모두 API 순서, 새 탭, rel noopener noreferrer', async ({
    page,
  }) => {
    await openAbout(page);

    for (const list of [authorSocial(page), contactSocial(page)]) {
      const links = list.getByRole('link');
      await expect(links).toHaveCount(5);
      for (const [index, link] of profile.socialLinks.entries()) {
        const item = links.nth(index);
        await expect(item).toHaveAttribute('href', link.url);
        await expect(item).toHaveAttribute('target', '_blank');
        expect(((await item.getAttribute('rel')) ?? '').split(/\s+/)).toEqual(
          expect.arrayContaining(['noopener', 'noreferrer']),
        );
      }
      const names = await links.evaluateAll((els) =>
        els.map((el) => el.getAttribute('aria-label') ?? el.textContent ?? ''),
      );
      expect(names).toEqual(
        ['GitHub', 'X', 'LinkedIn', 'YouTube', '웹사이트'].map((n) => `${n} (새 탭)`),
      );
    }
    for (const name of SOCIAL_NAMES) {
      // Footer(M4-07b)에도 GitHub 링크가 있으므로 본문(main)으로 범위를 좁힌다. 작성자 소개와 연락처에 하나씩, 모두 둘이다.
      await expect(page.locator('main').getByRole('link', { name })).toHaveCount(2);
    }
  });

  test('소셜 아이콘은 종류마다 모양이 다르다(X와 닫기, LinkedIn이 서로 같지 않다)', async ({
    page,
  }) => {
    await openAbout(page);

    const shapes = await authorSocial(page)
      .getByRole('link')
      .evaluateAll((els) => els.map((el) => el.querySelector('svg')?.innerHTML ?? ''));
    expect(shapes.every((shape) => shape !== '')).toBe(true);
    expect(new Set(shapes).size).toBe(5);
  });

  test('기술 로고: 등록한 기술 전부가 API 순서로 나온다(홈 노출 여부와 무관)', async ({ page }) => {
    await openAbout(page);

    const list = techSection(page).getByRole('list', { name: '기술 스택' });
    const items = list.getByRole('listitem');
    await expect(items).toHaveCount(FIXTURE_TECH_STACKS.length);
    const names = await items.evaluateAll((els) =>
      els.map(
        (el) => el.querySelector('[aria-label]')?.getAttribute('aria-label') ?? el.textContent,
      ),
    );
    expect(names).toEqual(FIXTURE_TECH_STACKS.map((tech) => tech.name));
  });

  test('경력: API 순서, "직함 at 회사", 기간 표기', async ({ page }) => {
    await openAbout(page);

    await expect(experienceItems(page)).toHaveCount(FIXTURE_EXPERIENCES.length);
    for (const [index, item] of FIXTURE_EXPERIENCES.entries()) {
      const row = experienceItems(page).nth(index);
      await expect(row.getByRole('heading', { level: 3 })).toHaveText(
        `${item.role} at ${item.company}`,
      );
      await expect(row.getByText(PERIODS[index]!, { exact: true })).toBeVisible();
    }
  });

  test('경력 설명은 전부 보이고 줄바꿈이 그대로다(잘라 내지 않는다)', async ({ page }) => {
    await openAbout(page);

    const multi = FIXTURE_EXPERIENCES.find((item) => item.description.includes('\n'))!;
    const lines = multi.description.split('\n').filter(Boolean);
    const row = experienceItems(page).filter({ hasText: multi.company });
    const text = await row.evaluate((el) => (el as HTMLElement).innerText);
    for (const line of lines) expect(text).toContain(line);
    const last = row.getByText(lines.at(-1)!, { exact: false });
    await expect(last).toBeVisible();
    // 줄 수 제한(line-clamp)이 없다: 보이는 높이가 내용 높이와 같다
    const clipped = await last.evaluate((el) => el.scrollHeight - el.clientHeight);
    expect(clipped).toBeLessThanOrEqual(1);
    const description = row.getByText(lines[0]!, { exact: false });
    expect(['pre-line', 'pre-wrap']).toContain((await styleOf(description)).whiteSpace);
  });

  test('경력 로고: 있으면 장식 이미지(alt="")로 그려지고 24x24, 없으면 만들지 않고 제목이 왼쪽 끝에서 시작한다', async ({
    page,
  }) => {
    await openAbout(page);

    for (const item of FIXTURE_EXPERIENCES) {
      const row = experienceItems(page).filter({ hasText: item.company });
      const logo = row.locator('img');
      if (item.logoUrl === null) {
        await expect(logo).toHaveCount(0);
        const [rowBox, title] = await Promise.all([
          boxOf(row),
          boxOf(row.getByRole('heading', { level: 3 })),
        ]);
        near(title.left, rowBox.left);
        continue;
      }
      await expect(logo).toHaveCount(1);
      await expect(logo).toHaveAttribute('alt', '');
      await expect(logo).toHaveAttribute('src', item.logoUrl);
      await expect
        .poll(() => logo.evaluate((el) => (el as HTMLImageElement).naturalWidth))
        .toBeGreaterThan(0);
      const [box, title] = await Promise.all([
        boxOf(logo),
        boxOf(row.getByRole('heading', { level: 3 })),
      ]);
      near(box.width, 24);
      near(box.height, 24);
      near(title.left - box.right, 12);
    }
  });

  test('연락처: 제목 → 이메일 줄(mailto, 주소 복사) → 소셜 → 이력서. 안내 문단은 없다', async ({
    page,
  }) => {
    await openAbout(page);

    await expect(contact(page).getByRole('heading', { level: 2, name: 'Contact' })).toBeVisible();
    await expect(emailLink(page)).toHaveAttribute('href', `mailto:${PROFILE_EMAIL}`);
    await expect(contact(page).getByRole('button', { name: '주소 복사' })).toBeVisible();
    const resume = contact(page).getByRole('link', { name: '이력서 다운로드' });
    await expect(resume).toHaveAttribute('href', PROFILE_RESUME_URL);
    await expect(resume).toHaveAttribute('target', '_blank');
    await expect(contact(page).locator('p')).toHaveCount(0);
    await expect(contact(page)).not.toContainText('프로젝트나 채용 관련 문의');
    const [heading, email, social, resumeBox] = await Promise.all([
      boxOf(contact(page).getByRole('heading', { name: 'Contact' })),
      boxOf(emailLink(page)),
      boxOf(contactSocial(page)),
      boxOf(resume),
    ]);
    expect(heading.bottom).toBeLessThanOrEqual(email.top + TOLERANCE);
    expect(email.bottom).toBeLessThanOrEqual(social.top + TOLERANCE);
    expect(resumeBox.top).toBeGreaterThanOrEqual(social.top - TOLERANCE);
  });
});

test.describe('메타데이터 (규약 4)', () => {
  test('제목 "About | jblog", 설명은 bio의 줄바꿈을 공백으로 바꾼 앞 160자, canonical /about', async ({
    page,
  }) => {
    await openAbout(page);

    const meta = await readMeta(page);
    expect(meta.title).toBe('About | jblog');
    expect(meta.description).toBe(PROFILE_BIO.replace(/\n/g, ' ').slice(0, 160));
    expect(meta.description).not.toContain('\n');
    expect(meta.description).toHaveLength(160);
    expect(meta.canonical).toBe(`${new URL(page.url()).origin}/about`);
  });
});

test.describe('자바스크립트가 꺼져도 보인다 (규약 16)', () => {
  test('네 섹션이 서버 HTML에 있고 상태 코드는 200이다', async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false, viewport: DESKTOP });
    const page = await context.newPage();
    try {
      const response = await page.goto('/about');

      expect(response?.status()).toBe(OK_STATUS);
      await expect(h1(page)).toHaveText(profile.name);
      await expect(techSection(page)).toBeVisible();
      await expect(experienceItems(page)).toHaveCount(FIXTURE_EXPERIENCES.length);
      await expect(contact(page)).toBeVisible();
      await expect(emailLink(page)).toBeVisible();
      await expect(authorSocial(page).getByRole('link')).toHaveCount(5);
      await expect(contactSocial(page).getByRole('link')).toHaveCount(5);
    } finally {
      await context.close();
    }
  });
});

test.describe('배치·간격·폭 (UI §4.2·§7.5, 규약 5)', () => {
  for (const width of WIDTHS) {
    const gap = width < 768 ? 40 : 80;
    test(`${width}px: Navbar→작성자 소개 32, 섹션 간격 ${gap}, 연락처→Footer 0`, async ({
      page,
    }) => {
      await openAbout(page, { size: { width, height: 900 } });

      const [navbar, authorBox, tech, experience, contactBox, footerBox] = await Promise.all([
        boxOf(page.locator('header').first()),
        boxOf(author(page)),
        boxOf(techSection(page)),
        boxOf(experienceSection(page)),
        boxOf(contact(page)),
        boxOf(footer(page)),
      ]);
      near(authorBox.top - navbar.bottom, 32);
      near(tech.top - authorBox.bottom, gap);
      near(experience.top - tech.bottom, gap);
      near(contactBox.top - experience.bottom, gap);
      near(footerBox.top - contactBox.bottom, 0);
    });

    test(`${width}px: 작성자 소개는 Container 폭(${CONTAINER_WIDTH[width]}), 경력은 810 이하 가운데, 연락처 배경은 화면 전체 폭이다`, async ({
      page,
    }) => {
      await openAbout(page, { size: { width, height: 900 } });

      const container = CONTAINER_WIDTH[width]!;
      const authorBox = await boxOf(author(page));
      near(authorBox.width, container);
      near(authorBox.left, (width - container) / 2);
      const list = await boxOf(experienceList(page));
      near(list.width, Math.min(810, container));
      near(list.left, (width - list.width) / 2);
      const viewport = await page.evaluate(() => document.documentElement.clientWidth);
      const contactBox = await boxOf(contact(page));
      near(contactBox.left, 0);
      near(contactBox.width, viewport);
      await expectNoHorizontalScroll(page);
    });
  }
});

test.describe('작성자 소개 모양 (UI §6.6, 규약 6)', () => {
  for (const [size, padding] of [
    [DESKTOP, 48],
    [{ width: 768, height: 900 }, 48],
    [MOBILE, 24],
  ] as const) {
    test(`${size.width}px: bg-subtle 배경, radius 12, padding ${padding}`, async ({ page }) => {
      await openAbout(page, { size });

      const style = await author(page).evaluate((el) => {
        const s = getComputedStyle(el);
        return {
          background: s.backgroundColor,
          radius: s.borderTopLeftRadius,
          padding: [s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft],
        };
      });
      expect(style.background).toBe(
        await page.evaluate(() => {
          const probe = document.createElement('div');
          probe.style.backgroundColor = 'var(--color-bg-subtle)';
          document.body.append(probe);
          const color = getComputedStyle(probe).backgroundColor;
          probe.remove();
          return color;
        }),
      );
      expect(style.radius).toBe('12px');
      expect(style.padding).toEqual(Array(4).fill(`${padding}px`));
    });
  }

  test('1440px: 아바타 64, 이름·직함 간격 16, 이름 20/28 strong, 직함 14/20 muted, 소개문 18/26 body 가운데', async ({
    page,
  }) => {
    await openAbout(page);

    const avatar = await boxOf(author(page).getByRole('img', { name: profile.name }));
    near(avatar.width, 64);
    near(avatar.height, 64);
    const name = h1(page);
    const title = author(page).getByText(profile.title, { exact: true });
    near((await boxOf(name)).left - avatar.right, 16);
    expect(await styleOf(name)).toMatchObject({
      fontSize: '20px',
      lineHeight: '28px',
      fontWeight: '500',
    });
    expect((await styleOf(name)).color).toBe(await tokenColor(page, '--color-strong'));
    expect(await styleOf(title)).toMatchObject({ fontSize: '14px', lineHeight: '20px' });
    expect((await styleOf(title)).color).toBe(await tokenColor(page, '--color-muted'));
    expect(await styleOf(bio(page))).toMatchObject({
      fontSize: '18px',
      lineHeight: '26px',
      textAlign: 'center',
    });
    expect((await styleOf(bio(page))).color).toBe(await tokenColor(page, '--color-body'));
  });

  test('1440px: 내부 콘텐츠는 최대 668 가운데, 줄 사이 24, 소셜 버튼 간격 8·아이콘 16', async ({
    page,
  }) => {
    await openAbout(page);

    const [box, head, text, social] = await Promise.all([
      boxOf(author(page)),
      boxOf(author(page).getByRole('img', { name: profile.name })),
      boxOf(bio(page)),
      boxOf(authorSocial(page)),
    ]);
    expect(text.width).toBeLessThanOrEqual(668 + TOLERANCE);
    near((text.left + text.right) / 2, (box.left + box.right) / 2);
    near(text.top - head.bottom, 24);
    near(social.top - text.bottom, 24);
    const links = authorSocial(page).getByRole('link');
    const rects = await links.evaluateAll((els) =>
      els.map((el) => {
        const { left, right } = el.getBoundingClientRect();
        const svg = el.querySelector('svg')!.getBoundingClientRect();
        return { left, right, icon: [svg.width, svg.height] };
      }),
    );
    for (let index = 0; index < rects.length - 1; index += 1) {
      near(rects[index + 1]!.left - rects[index]!.right, 8);
    }
    for (const rect of rects) expect(rect.icon).toEqual([16, 16]);
  });

  test('소셜 버튼의 눌리는 영역은 위아래로 22px 안쪽까지다(터치 44, 규약 16)', async ({ page }) => {
    await openAbout(page, { size: MOBILE });

    const links = authorSocial(page).getByRole('link');
    const count = await links.count();
    for (let index = 0; index < count; index += 1) {
      const link = links.nth(index);
      await link.scrollIntoViewIfNeeded();
      const hit = await link.evaluate((el) => {
        const { left, width, top, height } = el.getBoundingClientRect();
        const x = left + width / 2;
        const center = top + height / 2;
        return [-21, 21].map((offset) => {
          const target = document.elementFromPoint(x, center + offset);
          return target !== null && (el === target || el.contains(target));
        });
      });
      expect(hit, `소셜 ${index}`).toEqual([true, true]);
    }
  });

  test('아바타 이미지가 있으면 이름을 alt로 가진 이미지다(첫 글자 대신)', async ({ page }) => {
    // 픽스처 프로필은 아바타가 없다. 첫 글자 표기만 여기서 확인하고, 이미지 분기는 단위 테스트가 본다.
    await openAbout(page);

    await expect(author(page).getByRole('img', { name: profile.name })).toHaveText('F');
    await expect(author(page).locator('img')).toHaveCount(0);
  });
});

test.describe('경력 모양 (UI §6.4, 규약 11·12)', () => {
  test('1440px: 제목 32/36 700 대문자 가운데 그라디언트, 제목↔목록 56, 항목 간 48', async ({
    page,
  }) => {
    await openAbout(page);

    const heading = experienceSection(page).getByRole('heading', { level: 2 });
    const style = await heading.evaluate((el) => {
      const s = getComputedStyle(el);
      return {
        fontSize: s.fontSize,
        lineHeight: s.lineHeight,
        fontWeight: s.fontWeight,
        transform: s.textTransform,
        align: s.textAlign,
        clip: s.backgroundClip || s.webkitBackgroundClip,
        color: s.color,
        image: s.backgroundImage,
      };
    });
    expect(style).toMatchObject({
      fontSize: '32px',
      lineHeight: '36px',
      fontWeight: '700',
      transform: 'uppercase',
      align: 'center',
      clip: 'text',
      color: 'rgba(0, 0, 0, 0)',
    });
    expect(style.image).toContain('linear-gradient');
    const [headingBox, list] = await Promise.all([boxOf(heading), boxOf(experienceList(page))]);
    near(list.top - headingBox.bottom, 56);
    const items = await Promise.all((await experienceItems(page).all()).map((item) => boxOf(item)));
    for (let index = 0; index < items.length - 1; index += 1) {
      near(items[index + 1]!.top - items[index]!.bottom, 48);
    }
  });

  test('1440px: 직함 20/28 600 Poppins, 기간은 오른쪽 끝 14/20 muted, 설명 14/22 muted Poppins, 제목행↔설명 16', async ({
    page,
  }) => {
    await openAbout(page);

    const row = experienceItems(page).nth(0);
    const title = row.getByRole('heading', { level: 3 });
    const period = row.getByText(PERIODS[0]!, { exact: true });
    const text = row.getByText(FIXTURE_EXPERIENCES[0]!.description, { exact: true });
    const titleStyle = await styleOf(title);
    expect(titleStyle).toMatchObject({ fontSize: '20px', lineHeight: '28px', fontWeight: '600' });
    expect(titleStyle.fontFamily).toMatch(/poppins/i);
    expect(titleStyle.color).toBe(await tokenColor(page, '--color-strong'));
    const periodStyle = await styleOf(period);
    expect(periodStyle).toMatchObject({ fontSize: '14px', lineHeight: '20px' });
    expect(periodStyle.color).toBe(await tokenColor(page, '--color-muted'));
    const textStyle = await styleOf(text);
    expect(textStyle).toMatchObject({ fontSize: '14px', lineHeight: '22px' });
    expect(textStyle.fontFamily).toMatch(/poppins/i);
    expect(textStyle.color).toBe(await tokenColor(page, '--color-muted'));
    const [rowBox, titleBox, periodBox, textBox] = await Promise.all([
      boxOf(row),
      boxOf(title),
      boxOf(period),
      boxOf(text),
    ]);
    near(periodBox.right, rowBox.right);
    expect(periodBox.top).toBeLessThan(titleBox.bottom);
    near(textBox.top - titleBox.bottom, 16);
  });

  for (const width of [768, 375]) {
    test(`${width}px: 기간 위치(768 이상은 제목과 같은 줄 오른쪽, 미만은 제목 아래 간격 4)`, async ({
      page,
    }) => {
      await openAbout(page, { size: { width, height: 900 } });

      const row = experienceItems(page).nth(0);
      const [titleBox, periodBox, textBox] = await Promise.all([
        boxOf(row.getByRole('heading', { level: 3 })),
        boxOf(row.getByText(PERIODS[0]!, { exact: true })),
        boxOf(row.getByText(FIXTURE_EXPERIENCES[0]!.description, { exact: true })),
      ]);
      if (width >= 768) {
        expect(periodBox.top).toBeLessThan(titleBox.bottom);
        expect(periodBox.left).toBeGreaterThan(titleBox.left);
      } else {
        near(periodBox.top - titleBox.bottom, 4);
        expect(periodBox.left).toBeLessThanOrEqual(titleBox.left + TOLERANCE);
        near(textBox.top - periodBox.bottom, 16);
      }
    });
  }

  test('375px: 긴 회사 이름·긴 직함은 넘치지 않고 단어는 한 줄에 들어가면 꺾이지 않는다', async ({
    page,
  }) => {
    await openAbout(page, { size: MOBILE });

    await expectNoHorizontalScroll(page);
    const row = experienceItems(page).filter({ hasText: EXPERIENCE_LONG_COMPANY });
    const title = row.getByRole('heading', { level: 3 });
    const [rowBox, titleBox] = await Promise.all([boxOf(row), boxOf(title)]);
    expect(titleBox.right).toBeLessThanOrEqual(rowBox.right + TOLERANCE);
    const style = await title.evaluate((el) => {
      const s = getComputedStyle(el);
      return { wordBreak: s.wordBreak, overflowWrap: s.overflowWrap };
    });
    expect(style.wordBreak).toBe('keep-all');
    expect(style.overflowWrap).toBe('anywhere');
    expect(await wordsBrokenDespiteFitting(title)).toEqual([]);
  });

  test('로고 없는 경력은 제목이 항목 왼쪽 끝에서 시작한다(375px도)', async ({ page }) => {
    await openAbout(page, { size: MOBILE });

    const row = experienceItems(page).filter({ hasText: EXPERIENCE_NO_LOGO_COMPANY });
    const [rowBox, title] = await Promise.all([
      boxOf(row),
      boxOf(row.getByRole('heading', { level: 3 })),
    ]);
    near(title.left, rowBox.left);
  });
});

test.describe('연락처 모양 (UI §6.5, 규약 13)', () => {
  test('1440px: bg-subtle, 위아래 padding 64, scroll-margin-top 112, 제목 24/28 600', async ({
    page,
  }) => {
    await openAbout(page);

    const style = await contact(page).evaluate((el) => {
      const s = getComputedStyle(el);
      return {
        top: s.paddingTop,
        bottom: s.paddingBottom,
        scroll: s.scrollMarginTop,
        bg: s.backgroundColor,
      };
    });
    expect(style).toMatchObject({ top: '64px', bottom: '64px', scroll: '112px' });
    expect(style.bg).not.toBe('rgba(0, 0, 0, 0)');
    expect(await styleOf(contact(page).getByRole('heading', { name: 'Contact' }))).toMatchObject({
      fontSize: '24px',
      lineHeight: '28px',
      fontWeight: '600',
    });
  });

  test('1440px: 소셜 아이콘 24, 간격 24, 메일 아이콘 16', async ({ page }) => {
    await openAbout(page);

    const rects = await contactSocial(page)
      .getByRole('link')
      .evaluateAll((els) =>
        els.map((el) => {
          const { left, right } = el.getBoundingClientRect();
          const svg = el.querySelector('svg')!.getBoundingClientRect();
          return { left, right, icon: [svg.width, svg.height] };
        }),
      );
    for (let index = 0; index < rects.length - 1; index += 1) {
      expect(rects[index + 1]!.left - rects[index]!.right).toBeGreaterThanOrEqual(24 - 2 * 10);
    }
    for (const rect of rects) expect(rect.icon).toEqual([24, 24]);
    const mail = await contact(page).evaluate((el) => {
      const link = el.querySelector('a[href^="mailto:"]')!;
      const svg = (link.parentElement ?? link).querySelector('svg')!.getBoundingClientRect();
      return [svg.width, svg.height];
    });
    expect(mail).toEqual([16, 16]);
  });

  test('연락처의 소셜·이메일·주소 복사 버튼은 터치 영역이 44 이상이다', async ({ page }) => {
    await openAbout(page, { size: MOBILE });

    const targets = [
      ...(await contactSocial(page).getByRole('link').all()),
      emailLink(page),
      contact(page).getByRole('button', { name: '주소 복사' }),
    ];
    for (const target of targets) {
      await target.scrollIntoViewIfNeeded();
      const height = await target.evaluate((el) => {
        const { top, height: h, left, width } = el.getBoundingClientRect();
        const x = left + Math.min(width / 2, 4);
        const probe = (y: number) => {
          const hit = document.elementFromPoint(x, y);
          return hit !== null && (el === hit || el.contains(hit));
        };
        let up = 0;
        let down = 0;
        const center = top + h / 2;
        while (probe(center - up - 1) && up < 40) up += 1;
        while (probe(center + down + 1) && down < 40) down += 1;
        return up + down;
      });
      expect(height).toBeGreaterThanOrEqual(43);
    }
  });

  test('375px: 긴 이메일도 가로로 넘치지 않는다', async ({ page }) => {
    await openAbout(page, { size: MOBILE });

    await expectNoHorizontalScroll(page);
    const [email, viewport] = await Promise.all([
      boxOf(emailLink(page)),
      page.evaluate(() => document.documentElement.clientWidth),
    ]);
    expect(email.right).toBeLessThanOrEqual(viewport + TOLERANCE);
    expect(email.left).toBeGreaterThanOrEqual(-TOLERANCE);
  });

  test('주소 복사: 클립보드에 이메일 주소만 들어가고 성공을 알린다', async ({ page }) => {
    await grantClipboard(page);
    await openAbout(page);
    await primeClipboard(page);

    const button = contact(page).getByRole('button', { name: '주소 복사' });
    await button.click();

    expect(await readClipboard(page)).toBe(PROFILE_EMAIL);
    await expect(page.getByRole('status').filter({ hasText: '주소를 복사했습니다' })).toHaveCount(
      1,
    );
    await expect(button).toHaveAttribute('data-copy-state', 'copied');
    await expect(toast(page)).toHaveCount(0);
  });

  test('소셜 링크를 누르면 새 탭이 열리고 현재 탭은 그대로다', async ({ page, context }) => {
    await context.route('https://github.example.invalid/**', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<title>ok</title>' }),
    );
    await openAbout(page);
    const before = page.url();

    const [popup] = await Promise.all([
      page.waitForEvent('popup'),
      contactSocial(page).getByRole('link', { name: 'GitHub (새 탭)' }).click(),
    ]);

    await popup.waitForLoadState();
    expect(popup.url()).toBe(profile.socialLinks[0]!.url);
    expect(page.url()).toBe(before);
  });
});

test.describe('#contact로 들어오면 제목이 Navbar에 가리지 않는다 (규약 13)', () => {
  async function expectContactVisible(page: Page) {
    await expect(page).toHaveURL(/\/about#contact$/);
    const heading = contact(page).getByRole('heading', { name: 'Contact' });
    await expect(heading).toBeInViewport();
    await expect
      .poll(async () => {
        const navbar = (await page.locator('header').first().boundingBox())!;
        const navbarBottom = navbar.y + navbar.height;
        return (await heading.boundingBox())!.y >= navbarBottom - TOLERANCE;
      })
      .toBe(true);
    // 제목 한가운데를 실제로 누르는 요소가 제목(또는 그 안)이다 = 다른 요소에 덮이지 않았다
    const covered = await heading.evaluate((el) => {
      const { left, top, width, height } = el.getBoundingClientRect();
      const hit = document.elementFromPoint(left + Math.min(width / 2, 20), top + height / 2);
      return hit === null || !(el === hit || el.contains(hit));
    });
    expect(covered).toBe(false);
  }

  for (const size of [DESKTOP, MOBILE]) {
    test(`${size.width}px: /about#contact를 바로 열면 가리지 않는다`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('/about#contact');
      await page.waitForLoadState('networkidle');

      await expectContactVisible(page);
    });
  }

  test('다른 페이지(/blog)의 Navbar Contact 메뉴에서 와도 가리지 않는다', async ({ page }) => {
    await openBlog(page, '/blog', { size: DESKTOP });

    await page.getByRole('banner').getByRole('link', { name: 'Contact', exact: true }).click();
    await page.waitForLoadState('networkidle');

    await expectContactVisible(page);
  });

  test('다른 페이지의 Footer Quick Link Contact에서 와도 가리지 않는다', async ({ page }) => {
    await openBlog(page, '/blog', { size: DESKTOP });

    await page.getByRole('contentinfo').getByRole('link', { name: 'Contact', exact: true }).click();
    await page.waitForLoadState('networkidle');

    await expectContactVisible(page);
  });

  test('375px 모바일 메뉴의 Contact에서 와도 가리지 않는다', async ({ page }) => {
    await openBlog(page, '/blog', { size: MOBILE });

    await page.getByRole('banner').getByRole('button', { name: '메뉴 열기' }).click();
    await page
      .getByRole('dialog', { name: '메뉴' })
      .getByRole('link', { name: 'Contact', exact: true })
      .click();
    await page.waitForLoadState('networkidle');

    await expectContactVisible(page);
  });
});

test.describe('복사 방지 (규약 14, 04 §2.1)', () => {
  async function openProtected(page: Page) {
    await grantClipboard(page);
    await openAbout(page);
    await recordEvents(page);
  }

  test('이름·소개문·경력 설명·연락처 제목·이력서 링크는 user-select:none이다', async ({ page }) => {
    await openProtected(page);

    const targets: [string, Locator][] = [
      ['이름', h1(page)],
      ['소개문', bio(page)],
      ['경력 제목', experienceItems(page).nth(0).getByRole('heading', { level: 3 })],
      ['경력 설명', experienceItems(page).nth(0).getByText(FIXTURE_EXPERIENCES[0]!.description)],
      ['연락처 제목', contact(page).getByRole('heading', { name: 'Contact' })],
      ['이력서 링크', contact(page).getByRole('link', { name: '이력서 다운로드' })],
    ];
    for (const [label, locator] of targets) {
      expect((await styleOf(locator)).userSelect, label).toBe('none');
    }
  });

  test('이메일·연락처 소셜·작성자 소개 소셜은 user-select:text(.allow-select)다', async ({
    page,
  }) => {
    await openProtected(page);

    expect((await styleOf(emailLink(page))).userSelect).toBe('text');
    for (const list of [contactSocial(page), authorSocial(page)]) {
      for (const link of await list.getByRole('link').all()) {
        expect((await styleOf(link)).userSelect).toBe('text');
      }
    }
  });

  test('이름·소개문·경력 설명을 드래그해도 선택 문자열이 비어 있다', async ({ page }) => {
    await openProtected(page);

    for (const locator of [
      h1(page),
      bio(page),
      experienceItems(page).nth(0).getByText(FIXTURE_EXPERIENCES[0]!.description),
    ]) {
      await dragInView(page, locator);
      expect(await selectionText(page)).toBe('');
    }
  });

  test('소개문에서 Cmd/Ctrl+C: 클립보드에 들어가지 않고 안내 토스트가 뜬다', async ({ page }) => {
    await openProtected(page);
    await primeClipboard(page);

    await bio(page).click({ clickCount: 3 });
    await page.keyboard.press(`${MOD}+c`);

    await expect(toast(page)).toHaveCount(1);
    expect(await readClipboard(page)).toBe(SENTINEL);
  });

  test('이메일 글자는 드래그로 선택하고 복사할 수 있다(토스트 없음)', async ({ page }) => {
    await openProtected(page);
    await primeClipboard(page);

    await dragInView(page, emailLink(page));
    expect(await selectionText(page)).toContain(PROFILE_EMAIL.slice(0, 10));
    await page.keyboard.press(`${MOD}+c`);

    expect(await readClipboard(page)).toContain(PROFILE_EMAIL.slice(0, 10));
    await expect(toast(page)).toHaveCount(0);
  });

  test('연락처의 이메일에서 위쪽 본문(경력 설명)까지 걸친 선택은 복사가 막힌다', async ({
    page,
  }) => {
    await openProtected(page);
    await primeClipboard(page);
    await page.evaluate(
      ({ email, text }) => {
        const emailNode = [...document.querySelectorAll('#contact a')].find(
          (a) => a.textContent === email,
        )!.firstChild!;
        const descNode = [...document.querySelectorAll('main li p, main li div')].find(
          (el) => el.children.length === 0 && el.textContent?.includes(text),
        )!.firstChild!;
        window.getSelection()?.setBaseAndExtent(emailNode, 0, descNode, 3);
      },
      { email: PROFILE_EMAIL, text: FIXTURE_EXPERIENCES[0]!.description },
    );
    await page.keyboard.press(`${MOD}+c`);

    expect(await readClipboard(page)).toBe(SENTINEL);
    await expect(toast(page)).toHaveCount(1);
  });
});
