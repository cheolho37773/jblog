import { expect, test, type Locator, type Page } from '@playwright/test';
import { LAYOUT_ARTICLE_SLUG } from './fixtures/server';
import { DESKTOP, MOBILE } from './helpers/blog';
import { boxOf, expectNoHorizontalScroll, openPost, postBody } from './helpers/post';

// M3-11b ① 선작성: Markdown 확장 문법(이미지 폭·정렬, 갤러리)이 공개 상세에서 클래스와 화면 폭별 배치로 나타난다
// (지시서 동작 규약 4·5·8, "HTTP (픽스처 E2E)"). 시각 회귀가 쓰지 않는 새 픽스처 글(LAYOUT_ARTICLE_SLUG)만 쓴다.
// 폭 기준: 375 → 본문 폭 그대로(tablet 미만은 100%), 1440 → md-w-50은 본문 폭의 약 50%, 갤러리 항목은 한 줄.

const TOLERANCE_PX = 2;
const GALLERY_GAP_PX = 16;
const WIDTH_RATIO = { 'w50-center': 0.5, 'w25-left': 0.25, 'w75-right': 0.75, 'w33-caption': 0.33 };

const near = (actual: number, expected: number, message = '') =>
  expect(Math.abs(actual - expected), `${message} ${actual} vs ${expected}`).toBeLessThanOrEqual(
    TOLERANCE_PX,
  );

const figureOf = (page: Page, alt: string): Locator =>
  postBody(page).locator('figure.md-figure', { has: page.locator(`img[alt="${alt}"]`) });
const galleryOf = (page: Page, firstAlt: string): Locator =>
  postBody(page).locator('div.md-gallery', { has: page.locator(`img[alt="${firstAlt}"]`) });

const classesOf = (locator: Locator) =>
  locator.evaluate((element) => [...element.classList].sort());

test.describe('클래스: 배치 이미지·갤러리 (규약 4·8)', () => {
  test.beforeEach(async ({ page }) => {
    await openPost(page, LAYOUT_ARTICLE_SLUG, { size: DESKTOP });
  });

  test('폭·정렬 값마다 figure.md-figure.md-w-*.md-align-* 이다(정렬 기본 center)', async ({
    page,
  }) => {
    expect(await classesOf(figureOf(page, 'w50-center'))).toEqual(
      ['md-align-center', 'md-figure', 'md-w-50'].sort(),
    );
    expect(await classesOf(figureOf(page, 'w25-left'))).toEqual(
      ['md-align-left', 'md-figure', 'md-w-25'].sort(),
    );
    expect(await classesOf(figureOf(page, 'w75-right'))).toEqual(
      ['md-align-right', 'md-figure', 'md-w-75'].sort(),
    );
  });

  test('캡션 이미지도 배치되고 figcaption이 figure 안에 남는다', async ({ page }) => {
    const figure = figureOf(page, 'w33-caption');

    expect(await classesOf(figure)).toEqual(['md-align-center', 'md-figure', 'md-w-33'].sort());
    await expect(figure.locator('figcaption')).toHaveText('캡션 33');
  });

  test('표시 없는 이미지는 figure 없이 img만 나온다(기존 출력 불변)', async ({ page }) => {
    await expect(postBody(page).locator('img[alt="plain"]')).toHaveCount(1);
    await expect(figureOf(page, 'plain')).toHaveCount(0);
    await expect(postBody(page).locator('figure:has(img[alt="plain"])')).toHaveCount(0);
  });

  test('이미지 뒤 공백이 있는 {width=50%}는 글자로 남고 배치되지 않는다', async ({ page }) => {
    await expect(figureOf(page, 'literal')).toHaveCount(0);
    await expect(postBody(page)).toContainText('{width=50%}');
  });

  test('갤러리 2장·3장은 .md-gallery.md-gallery-<n> 안의 .md-gallery-item이다', async ({
    page,
  }) => {
    const two = galleryOf(page, 'g2-a');
    const three = galleryOf(page, 'g3-a');

    expect(await classesOf(two)).toEqual(['md-gallery', 'md-gallery-2']);
    expect(await classesOf(three)).toEqual(['md-gallery', 'md-gallery-3']);
    await expect(two.locator('> figure.md-gallery-item')).toHaveCount(2);
    await expect(three.locator('> figure.md-gallery-item')).toHaveCount(3);
    await expect(three.locator('figcaption')).toHaveText(['갤러리 캡션']);
  });

  test('성립하지 않는 갤러리(4장·닫는 줄 없음)는 갤러리가 아니고 표시 줄이 글자로 보인다', async ({
    page,
  }) => {
    await expect(postBody(page).locator('div.md-gallery')).toHaveCount(2);
    await expect(postBody(page).locator('img[alt^="f4-"]')).toHaveCount(4);
    await expect(postBody(page).locator('img[alt^="fu-"]')).toHaveCount(2);
    await expect(
      postBody(page).locator('div.md-gallery img[alt^="f4-"], div.md-gallery img[alt^="fu-"]'),
    ).toHaveCount(0);
    // 성립하는 갤러리의 표시 줄은 글자로 남지 않고, 실패한 두 갤러리의 시작 줄만 남는다.
    const text = (await postBody(page).textContent()) ?? '';
    expect(text.match(/:::gallery/g)).toHaveLength(2);
  });

  test('배치 표시 글자({width=…})는 적용된 이미지 옆에 남지 않는다', async ({ page }) => {
    const text = (await postBody(page).textContent()) ?? '';

    // 남는 {…}는 "이미지 뒤 공백" 글자 한 곳뿐이다.
    expect(text.match(/\{/g)).toHaveLength(1);
  });
});

test.describe(`${MOBILE.width}px: tablet 미만은 폭 100%, 갤러리는 세로 (규약 5·8)`, () => {
  test.beforeEach(async ({ page }) => {
    await openPost(page, LAYOUT_ARTICLE_SLUG, { size: MOBILE });
  });

  for (const alt of Object.keys(WIDTH_RATIO)) {
    test(`${alt}: figure 폭 = 본문 폭`, async ({ page }) => {
      const [figure, body] = await Promise.all([boxOf(figureOf(page, alt)), boxOf(postBody(page))]);

      near(figure.width, body.width, alt);
      near(figure.left, body.left, alt);
    });
  }

  test('갤러리 항목은 세로로 쌓이고 사이 간격이 16이다', async ({ page }) => {
    for (const firstAlt of ['g2-a', 'g3-a']) {
      const items = galleryOf(page, firstAlt).locator('> figure.md-gallery-item');
      const boxes = await Promise.all((await items.all()).map((item) => boxOf(item)));
      const body = await boxOf(postBody(page));

      for (const [index, box] of boxes.entries()) {
        near(box.width, body.width, `${firstAlt} 항목 ${index} 폭`);
        near(box.left, body.left, `${firstAlt} 항목 ${index} 왼쪽`);
        if (index > 0) near(box.top - boxes[index - 1]!.bottom, GALLERY_GAP_PX, `${firstAlt} 간격`);
      }
    }
  });

  test('가로 스크롤이 생기지 않는다', async ({ page }) => {
    await expectNoHorizontalScroll(page);
  });
});

test.describe(`${DESKTOP.width}px: 폭 비율·정렬·갤러리 가로 배치 (규약 5·8)`, () => {
  test.beforeEach(async ({ page }) => {
    await openPost(page, LAYOUT_ARTICLE_SLUG, { size: DESKTOP });
  });

  for (const [alt, ratio] of Object.entries(WIDTH_RATIO)) {
    test(`${alt}: figure 폭은 본문 폭의 ${ratio * 100}%이고 이미지가 그 폭을 채운다`, async ({
      page,
    }) => {
      const figure = figureOf(page, alt);
      const [box, body, image] = await Promise.all([
        boxOf(figure),
        boxOf(postBody(page)),
        boxOf(figure.locator('img')),
      ]);

      near(box.width, body.width * ratio, alt);
      near(image.width, box.width, `${alt} 이미지`);
    });
  }

  test('정렬: left는 본문 왼쪽 끝, center는 가운데, right는 본문 오른쪽 끝에 붙는다', async ({
    page,
  }) => {
    const [body, left, center, right] = await Promise.all([
      boxOf(postBody(page)),
      boxOf(figureOf(page, 'w25-left')),
      boxOf(figureOf(page, 'w50-center')),
      boxOf(figureOf(page, 'w75-right')),
    ]);

    near(left.left, body.left, 'left');
    near((center.left + center.right) / 2, (body.left + body.right) / 2, 'center');
    near(right.right, body.right, 'right');
  });

  test('float를 쓰지 않는다: 배치 이미지는 블록으로 쌓여 서로 겹치지 않는다', async ({ page }) => {
    const alts = ['w50-center', 'w25-left', 'w75-right', 'w33-caption'];
    const boxes = await Promise.all(alts.map((alt) => boxOf(figureOf(page, alt))));

    for (const [index, box] of boxes.entries()) {
      if (index > 0)
        expect(box.top, alts[index]).toBeGreaterThanOrEqual(boxes[index - 1]!.bottom - 1);
    }
    const floats = await postBody(page)
      .locator('figure.md-figure')
      .evaluateAll((elements) => elements.map((element) => getComputedStyle(element).float));
    expect(floats.every((value) => value === 'none')).toBe(true);
  });

  test('캡션은 figure 폭 안에서 가운데 맞춘다', async ({ page }) => {
    const caption = figureOf(page, 'w33-caption').locator('figcaption');

    expect(await caption.evaluate((element) => getComputedStyle(element).textAlign)).toBe('center');
    const [figure, captionBox] = await Promise.all([
      boxOf(figureOf(page, 'w33-caption')),
      boxOf(caption),
    ]);
    expect(captionBox.left).toBeGreaterThanOrEqual(figure.left - 1);
    expect(captionBox.right).toBeLessThanOrEqual(figure.right + 1);
  });

  test('이미지 모서리 radius(12)는 그대로다', async ({ page }) => {
    const radius = await figureOf(page, 'w50-center')
      .locator('img')
      .evaluate((element) => getComputedStyle(element).borderTopLeftRadius);

    expect(radius).toBe('12px');
  });

  for (const [firstAlt, count] of [
    ['g2-a', 2],
    ['g3-a', 3],
  ] as const) {
    test(`갤러리 ${count}장: 항목이 한 줄에 같은 폭으로 놓이고 gap 16, 위쪽 맞춤이다`, async ({
      page,
    }) => {
      const items = galleryOf(page, firstAlt).locator('> figure.md-gallery-item');
      const boxes = await Promise.all((await items.all()).map((item) => boxOf(item)));
      const body = await boxOf(postBody(page));

      expect(boxes).toHaveLength(count);
      const expectedWidth = (body.width - GALLERY_GAP_PX * (count - 1)) / count;
      for (const [index, box] of boxes.entries()) {
        near(box.top, boxes[0]!.top, `${firstAlt} 항목 ${index} 위쪽 맞춤`);
        near(box.width, expectedWidth, `${firstAlt} 항목 ${index} 폭`);
        if (index > 0) near(box.left - boxes[index - 1]!.right, GALLERY_GAP_PX, `${firstAlt} gap`);
      }
      near(boxes[0]!.left, body.left, `${firstAlt} 시작`);
    });

    test(`갤러리 ${count}장: 이미지는 비율을 유지한다(자르지 않음)`, async ({ page }) => {
      const images = galleryOf(page, firstAlt).locator('img');
      const fits = await images.evaluateAll((elements) =>
        elements.map((element) => {
          const image = element as HTMLImageElement;
          const rect = image.getBoundingClientRect();
          return {
            objectFit: getComputedStyle(image).objectFit,
            ratioDiff: Math.abs(
              rect.width / rect.height - image.naturalWidth / image.naturalHeight,
            ),
          };
        }),
      );

      for (const fit of fits) {
        expect(fit.objectFit).not.toBe('cover');
        expect(fit.ratioDiff).toBeLessThan(0.05);
      }
    });
  }

  test('갤러리 위아래 간격은 문단 사이 간격과 같다', async ({ page }) => {
    const paragraph = (text: string) => boxOf(postBody(page).locator('p', { hasText: text }));
    const [before1, before2, after, gallery] = await Promise.all([
      paragraph('갤러리 앞 문단 하나'),
      paragraph('갤러리 앞 문단 둘'),
      paragraph('갤러리 뒤 문단'),
      boxOf(galleryOf(page, 'g2-a')),
    ]);

    const paragraphGap = before2.top - before1.bottom;
    expect(paragraphGap).toBeGreaterThan(0);
    near(gallery.top - before2.bottom, paragraphGap, '갤러리 위');
    near(after.top - gallery.bottom, paragraphGap, '갤러리 아래');
  });

  test('가로 스크롤이 생기지 않는다', async ({ page }) => {
    await expectNoHorizontalScroll(page);
  });
});
