// M2-11 규약 2·3: 카드·본문 A 대체 비교용 측정 함수(브라우저 안에서 실행).
// measure.ts(Navbar·Footer)와 같은 방법을 쓴다. 참고 이미지와 1920 캡처의 축소본을 같은 픽셀 분석으로 재고, 값은 축소 이미지 픽셀이다.
// 글자 내용·줄 수·이미지 픽셀은 비교하지 않으므로(규약 3) 상자 위치·크기·간격·배경 색만 잰다.
// page.evaluate로 직렬화되므로 바깥 값을 참조하지 않고, 함수 길이·복잡도 규칙은 이 파일에서만 끈다.

export type Rgb = [number, number, number];
export type Kind = 'home' | 'listing' | 'post';

export interface ContentInput {
  refB64: string;
  implB64: string;
  implWidth: number;
  targetWidth: number;
  kind: Kind;
  theme: 'light' | 'dark';
}

export interface ContentMetrics {
  debug: Record<string, unknown>;
  numbers: Record<string, number | null>;
  colors: Record<string, Rgb | null>;
}

export interface ContentOutput {
  ref: ContentMetrics;
  impl: ContentMetrics;
  refImageB64: string;
  implReducedB64: string;
}

/* eslint-disable */
export async function measureContentInBrowser(input: ContentInput): Promise<ContentOutput> {
  type Img = { w: number; h: number; d: Uint8ClampedArray };
  type Box = { x0: number; x1: number; y0: number; y1: number };

  const loadImage = (b64: string) =>
    new Promise<HTMLImageElement>((resolve) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.src = `data:image/png;base64,${b64}`;
    });
  const canvasOf = (width: number, height: number) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    return { canvas, ctx };
  };
  const pngB64 = (canvas: HTMLCanvasElement) => canvas.toDataURL('image/png').split(',')[1]!;
  const readImg = (ctx: CanvasRenderingContext2D, w: number, h: number): Img => ({
    w,
    h,
    d: ctx.getImageData(0, 0, w, h).data,
  });
  const at = (img: Img, x: number, y: number): Rgb => {
    const cx = Math.min(img.w - 1, Math.max(0, Math.round(x)));
    const cy = Math.min(img.h - 1, Math.max(0, Math.round(y)));
    const i = (cy * img.w + cx) * 4;
    return [img.d[i]!, img.d[i + 1]!, img.d[i + 2]!];
  };
  const dist = (a: Rgb, b: Rgb) =>
    Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));

  const groups = (flags: boolean[], minGap: number): [number, number][] => {
    const result: [number, number][] = [];
    let start = -1;
    let last = -1;
    flags.forEach((on, index) => {
      if (!on) return;
      if (start === -1) start = index;
      else if (index - last > minGap) {
        result.push([start, last]);
        start = index;
      }
      last = index;
    });
    if (start !== -1) result.push([start, last]);
    return result;
  };
  const rowInk = (
    img: Img,
    bg: Rgb,
    x0: number,
    x1: number,
    y0: number,
    y1: number,
    thr: number,
  ) => {
    const flags: boolean[] = [];
    for (let y = y0; y <= y1; y += 1) {
      let on = false;
      for (let x = x0; x <= x1 && !on; x += 1) on = dist(at(img, x, y), bg) >= thr;
      flags.push(on);
    }
    return flags;
  };
  const inkBox = (
    img: Img,
    bg: Rgb,
    x0: number,
    x1: number,
    y0: number,
    y1: number,
    thr: number,
  ): Box | null => {
    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity;
    for (let y = y0; y <= y1; y += 1)
      for (let x = x0; x <= x1; x += 1) {
        if (dist(at(img, x, y), bg) < thr) continue;
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
      }
    return minX === Infinity ? null : { x0: minX, x1: maxX + 1, y0: minY, y1: maxY + 1 };
  };
  /** 같은 줄에서 bg와 다른(>= thr) 연속 구간 */
  const runsAtRow = (
    img: Img,
    bg: Rgb,
    y: number,
    x0: number,
    x1: number,
    thr: number,
    minLen: number,
    gap = 1,
  ) =>
    groups(
      Array.from({ length: x1 - x0 + 1 }, (_, i) => dist(at(img, x0 + i, y), bg) >= thr),
      gap,
    )
      .map(([a, b]) => [a + x0, b + x0 + 1] as [number, number])
      .filter(([a, b]) => b - a >= minLen);
  const extremeInk = (img: Img, bg: Rgb, box: Box): Rgb => {
    let best: Rgb = bg;
    let bestDist = -1;
    for (let y = box.y0; y < box.y1; y += 1)
      for (let x = box.x0; x < box.x1; x += 1) {
        const color = at(img, x, y);
        const d = dist(color, bg);
        if (d > bestDist) {
          bestDist = d;
          best = color;
        }
      }
    return best;
  };
  const inkMass = (img: Img, bg: Rgb, box: Box): number => {
    let sum = 0;
    for (let y = box.y0; y < box.y1; y += 1)
      for (let x = box.x0; x < box.x1; x += 1) {
        const c = at(img, x, y);
        sum += (Math.abs(c[0] - bg[0]) + Math.abs(c[1] - bg[1]) + Math.abs(c[2] - bg[2])) / 3;
      }
    return sum;
  };
  /** 모서리 둥글기: 모서리 정사각형(side) 안에서 배경으로 남은 면적 -> 반지름 추정. 직각이면 0 */
  // 모서리 둥글기: 모서리 정사각형(side) 안에서 바깥(페이지 배경)으로 보이는 면적(안티앨리어싱은 비율로 센다) -> 반지름 추정.
  // 안쪽 색은 모서리에서 안쪽으로 side만큼 들어간 곳에서 얻는다. 바깥과 색 차이가 작으면(20 미만) 추정할 수 없어 null.
  const cornerRadius = (
    img: Img,
    outside: Rgb,
    cornerX: number,
    cornerY: number,
    dx: number,
    dy: number,
    side: number,
  ): number | null => {
    const fill = at(img, cornerX + dx * side, cornerY + dy * side);
    const span = dist(fill, outside);
    if (span < 20) return null;
    let missing = 0;
    for (let j = 0; j < side; j += 1)
      for (let i = 0; i < side; i += 1)
        missing +=
          1 - Math.min(1, dist(at(img, cornerX + dx * i, cornerY + dy * j), outside) / span);
    return Math.sqrt(missing / (1 - Math.PI / 4));
  };
  /** 이미지 상자의 가로 범위: 세로로 고른 여러 줄의 가장 긴 구간을 합친다(하늘처럼 배경과 같은 색이 중간에 있어도 끊기지 않게). */
  const spanOfRows = (
    img: Img,
    bg: Rgb,
    y0: number,
    y1: number,
    x0: number,
    x1: number,
  ): [number, number] | undefined => {
    let minX = Infinity;
    let maxX = -Infinity;
    for (let k = 1; k <= 9; k += 1) {
      const y = Math.round(y0 + ((y1 - y0) * k) / 10);
      for (const [a, b] of runsAtRow(img, bg, y, x0, x1, 8, 20, 60)) {
        minX = Math.min(minX, a);
        maxX = Math.max(maxX, b);
      }
    }
    return minX === Infinity ? undefined : [minX, maxX];
  };
  const longest = (runs: [number, number][]) =>
    runs.reduce<[number, number] | undefined>(
      (best, run) => (!best || run[1] - run[0] > best[1] - best[0] ? run : best),
      undefined,
    );

  // 카드 테두리(1px, 배경과 색 차이가 작다) 검출 문턱. Dark 원본은 테두리 대비가 약해 더 낮게 잡는다.
  const EDGE = input.theme === 'dark' ? 2 : 3;
  const debug: Record<string, unknown> = {};
  const numbers: Record<string, number | null> = {};
  const colors: Record<string, Rgb | null> = {};
  const put = (key: string, value: number | null | undefined) => {
    numbers[key] =
      value === undefined || value === null || Number.isNaN(value)
        ? null
        : Math.round(value * 10) / 10;
  };
  const putBox = (key: string, box: Box | null) => {
    put(`${key}.x0`, box?.x0);
    put(`${key}.x1`, box?.x1);
    put(`${key}.w`, box ? box.x1 - box.x0 : null);
    put(`${key}.y0`, box?.y0);
    put(`${key}.y1`, box ? box.y1 : null);
    put(`${key}.h`, box ? box.y1 - box.y0 : null);
  };

  // ---------- 공통: 3열 카드 격자 ----------
  const measureGrid = (img: Img, bg: Rgb, scale: number, startY: number, tag: string) => {
    const containerL = Math.round(300 * scale);
    const containerR = Math.round((1920 - 300) * scale);
    const minLen = Math.round(380 * 0.55 * scale);
    // 카드 위쪽 테두리 줄: 카드 폭만 한 가는 줄이 3개 나란히 있는 첫 줄
    let topRow = -1;
    let runs: [number, number][] = [];
    for (let y = startY; y < img.h - 4 && topRow < 0; y += 1) {
      const found = runsAtRow(img, bg, y, containerL, containerR, EDGE, minLen, 2);
      if (found.length >= 3) {
        topRow = y;
        runs = found;
      }
    }
    if (topRow < 0) return null;
    // 위쪽 줄은 모서리 둥글기 때문에 카드 왼쪽 테두리 열보다 안쪽에서 시작한다. 카드 안쪽 줄에서 테두리 열을 다시 찾는다.
    const borderColumn = (runStart: number, y: number) => {
      for (let x = runStart - Math.round(14 * scale); x <= runStart + 2; x += 1)
        if (dist(at(img, x, y), bg) >= EDGE) return x;
      return runStart;
    };
    const followBorder = (x: number, from: number) => {
      let y = from;
      while (
        y < img.h - 1 &&
        (dist(at(img, x, y + 1), bg) >= EDGE ||
          dist(at(img, x + 1, y + 1), bg) >= EDGE ||
          dist(at(img, x + 2, y + 1), bg) >= EDGE)
      )
        y += 1;
      return y + 1;
    };
    const probeY = topRow + Math.round(30 * scale);
    // 아래 끝: 왼쪽 테두리를 따라 내려간 뒤(모서리 둥글기만큼 짧게 끝난다) 바로 아래의 가로 테두리 줄까지 포함한다
    const cardBottom = (bx: number, x0: number, x1: number, top: number) => {
      const y = followBorder(bx, top + Math.round(30 * scale));
      for (let yy = y - 2; yy <= y + Math.round(14 * scale); yy += 1)
        if (runsAtRow(img, bg, yy, x0, x1, EDGE, Math.round((x1 - x0) * 0.6), 2).length)
          return yy + 1;
      return y;
    };
    // 모서리 둥글기로 위쪽 줄은 카드 왼쪽 끝보다 안쪽에서 시작한다. 안쪽 크기(inset)는 같은 컴포넌트라 모든 카드가 같다.
    const inset = runs[0]![0] - borderColumn(runs[0]![0], probeY);
    const cards = runs.slice(0, 3).map(([rx0, rx1]) => ({
      x0: rx0 - inset,
      x1: rx1 + inset,
      y0: topRow,
      y1: cardBottom(rx0 - inset, rx0 - inset, rx1 + inset, topRow),
    }));
    put(`${tag}.corner.inset`, inset);
    const first = cards[0]!;
    // 마지막 줄 첫 카드: 같은 열의 카드 위쪽 줄들을 따라 내려간다
    let lastCard: Box = first;
    for (let guard = 0; guard < 6; guard += 1) {
      let nextTop = -1;
      for (let y = lastCard.y1 + 2; y < img.h - 2 && nextTop < 0; y += 1)
        if (
          runsAtRow(
            img,
            bg,
            y,
            first.x0,
            first.x1,
            EDGE,
            Math.round((first.x1 - first.x0) * 0.8),
            2,
          ).length
        )
          nextTop = y;
      if (nextTop < 0 || nextTop - lastCard.y1 > 40 * scale) break;
      lastCard = {
        x0: first.x0,
        x1: first.x1,
        y0: nextTop,
        y1: cardBottom(first.x0, first.x0, first.x1, nextTop),
      };
    }
    // 같은 줄의 카드는 제목 줄 수에 따라 높이가 다르다(구현은 늘이지 않는다). 버튼 간격은 가장 아래 카드 끝에서 잰다.
    const lastRowBottom = Math.max(
      ...cards.map((card) => cardBottom(card.x0, card.x0, card.x1, lastCard.y0)),
    );
    put(`${tag}.lastRowBottom`, lastRowBottom);
    debug[`${tag}.lastCard`] = lastCard;
    debug[`${tag}.cards`] = cards;
    put(`${tag}.cardCount`, runs.length);
    cards.forEach((card, i) => {
      put(`${tag}.card${i + 1}.x0`, card.x0);
      put(`${tag}.card${i + 1}.w`, card.x1 - card.x0);
    });
    put(`${tag}.cardPitch`, cards[2] ? (cards[2].x0 - first.x0) / 2 : null);
    put(`${tag}.card1.y0`, first.y0);
    put(`${tag}.card1.h`, first.y1 - first.y0);
    // 아래 줄 카드 위쪽: 첫 카드 아래에서 같은 폭의 가는 줄이 다시 나오는 y.
    // 1px 테두리가 축소 때 두 줄에 걸쳐 옅어지면(예: 흰 배경 255 → 253) 기본 기준(EDGE)에 못 미쳐 이미지 위쪽을 대신 잡는다.
    // 그래서 이 탐색만 한 단계 낮은 기준을 쓴다. 배경이 평평해 잡음이 없다.
    const NEXT_ROW_EDGE = Math.max(1, EDGE - 1);
    let nextTop = -1;
    for (let y = first.y1 + 1; y < img.h - 2 && nextTop < 0; y += 1) {
      const found = runsAtRow(img, bg, y, first.x0, first.x1, NEXT_ROW_EDGE, minLen, 2);
      if (found.length) nextTop = y;
    }
    put(`${tag}.rowGap`, nextTop < 0 ? null : nextTop - first.y1);
    // 카드 안쪽
    const cardBg = at(
      img,
      (first.x0 + first.x1) / 2,
      first.y0 + Math.max(2, Math.round(4 * scale)),
    );
    colors[`${tag}.cardBg`] = cardBg;
    // 테두리 1px는 축소하면 이웃 픽셀과 섞여 색이 옅어진다. 값은 참고용이며 판정은 content-metrics의 override와 DOM 단언이 맡는다.
    colors[`${tag}.cardBorder`] = at(img, (first.x0 + first.x1) / 2, first.y0);
    const xc = Math.round((first.x0 + first.x1) / 2);
    let imageTop = -1;
    for (let y = first.y0 + 2; y < first.y1 && imageTop < 0; y += 1)
      if (dist(at(img, xc, y), cardBg) >= 10) imageTop = y;
    if (imageTop < 0) return { first, nextTop, lastCard, lastRowBottom };
    let imageBottom = imageTop;
    while (imageBottom < first.y1 - 1 && dist(at(img, xc, imageBottom + 1), cardBg) >= 6)
      imageBottom += 1;
    imageBottom += 1;
    const midY = Math.round((imageTop + imageBottom) / 2);
    let il = xc;
    while (il > first.x0 && dist(at(img, il - 1, midY), cardBg) >= 6) il -= 1;
    let ir = xc;
    while (ir < first.x1 && dist(at(img, ir + 1, midY), cardBg) >= 6) ir += 1;
    const image: Box = { x0: il, x1: ir + 1, y0: imageTop, y1: imageBottom };
    put(`${tag}.image.offsetX`, image.x0 - first.x0);
    put(`${tag}.image.offsetRight`, first.x1 - image.x1);
    put(`${tag}.image.offsetY`, image.y0 - first.y0);
    put(`${tag}.image.w`, image.x1 - image.x0);
    put(`${tag}.image.h`, image.y1 - image.y0);
    put(
      `${tag}.image.radius`,
      cornerRadius(img, cardBg, image.x0, image.y0, 1, 1, Math.round(16 * scale)),
    );
    // 이미지 아래: 배지(옅은 채움) -> 제목 줄들 -> 메타 줄
    const lines = groups(
      rowInk(img, cardBg, first.x0 + 5, first.x1 - 5, image.y1 + 2, first.y1 - 6, 6),
      1,
    ).map(([a, b]) =>
      inkBox(img, cardBg, first.x0 + 5, first.x1 - 5, a + image.y1 + 2, b + image.y1 + 2, 6)!,
    );
    const badge = lines[0];
    const title = lines[1];
    const meta = lines[lines.length - 1];
    if (badge) {
      put(`${tag}.badge.offsetX`, badge.x0 - first.x0);
      put(`${tag}.badge.offsetY`, badge.y0 - image.y1);
      put(`${tag}.badge.h`, badge.y1 - badge.y0);
      colors[`${tag}.badgeBg`] = at(img, badge.x0 + 1, (badge.y0 + badge.y1) / 2);
    }
    if (badge && title) {
      put(`${tag}.title.offsetX`, title.x0 - first.x0);
      put(`${tag}.title.gapFromBadge`, title.y0 - badge.y1);
      colors[`${tag}.titleColor`] = extremeInk(img, cardBg, title);
    }
    put(`${tag}.lineCount`, lines.length);
    debug[`${tag}.lines`] = lines;
    debug[`${tag}.image`] = image;
    if (meta && lines.length > 2) {
      put(`${tag}.meta.offsetX`, meta.x0 - first.x0);
      put(`${tag}.meta.centerFromBottom`, first.y1 - (meta.y0 + meta.y1) / 2);
    }
    return { first, nextTop, lastCard, lastRowBottom };
  };

  /** 격자 아래 버튼(View All Post / Load More): 마지막 줄 첫 카드 아래의 테두리 상자 */
  const measureButton = (img: Img, bg: Rgb, scale: number, gridBottom: number, tag: string) => {
    let top = -1;
    let run: [number, number] | undefined;
    for (let y = gridBottom + 3; y < img.h - 4 && top < 0; y += 1) {
      const found = runsAtRow(
        img,
        bg,
        y,
        Math.round(img.w * 0.3),
        Math.round(img.w * 0.7),
        EDGE,
        Math.round(40 * scale),
      );
      if (found.length === 1 && found[0]![1] - found[0]![0] < Math.round(300 * scale)) {
        top = y;
        run = found[0];
      }
    }
    if (top < 0 || !run) return;
    // 아래 테두리: 왼쪽 안쪽(글자 앞 여백)에서 위쪽 테두리 아래로 처음 나타나는 선. 둘레의 둥근 모서리를 피해 모서리에서 조금 안쪽 열을 쓴다.
    let bottom = -1;
    for (
      let y = top + Math.round(6 * scale);
      y < top + Math.round(80 * scale) && bottom < 0;
      y += 1
    )
      for (let x = run[0] + 3; x <= run[0] + 3 + Math.round(8 * scale); x += 1)
        if (bottom < 0 && dist(at(img, x, y), bg) >= EDGE) bottom = y;
    const bottomRun =
      bottom < 0
        ? undefined
        : longest(runsAtRow(img, bg, bottom, run[0] - 8, run[1] + 8, EDGE, 20, 2));
    // 위쪽 줄은 모서리 둥글기만큼 짧다. 아래쪽 줄이 더 길게 잡히면 그쪽을 쓴다(둘 다 같은 방법).
    put(`${tag}.w`, Math.max(run[1] - run[0], bottomRun ? bottomRun[1] - bottomRun[0] : 0));
    put(`${tag}.h`, bottom < 0 ? null : bottom + 1 - top);
    put(`${tag}.gapFromGrid`, top - gridBottom);
    debug[`${tag}.buttonTop`] = top;
    debug[`${tag}.buttonTop`] = top;
    debug[`${tag}.gridBottom`] = gridBottom;
    put(`${tag}.centerX`, (run[0] + run[1]) / 2 - img.w / 2);
  };

  const pageBgOf = (img: Img) => at(img, 2, Math.round(img.h * 0.5));

  // ---------- Home: FeaturedHero + Latest ----------
  const measureHome = (img: Img, scale: number, isReference: boolean) => {
    const bg = pageBgOf(img);
    colors['page.bg'] = bg;
    const scanFrom = Math.round(110 * scale);
    const colX = Math.round(img.w * 0.75);
    let heroTop = -1;
    for (let y = scanFrom; y < img.h && heroTop < 0; y += 1)
      if (dist(at(img, colX, y), bg) >= 10) heroTop = y;
    if (heroTop < 0) return;
    let heroBottom = heroTop;
    while (heroBottom < img.h - 1 && dist(at(img, colX, heroBottom + 1), bg) >= 10) heroBottom += 1;
    heroBottom += 1;
    const rowY = heroTop + Math.round((heroBottom - heroTop) * 0.3);
    const heroRun = longest(
      runsAtRow(img, bg, rowY, 0, img.w - 1, 10, Math.round(img.w * 0.3), 30),
    );
    if (!heroRun) return;
    const hero: Box = { x0: heroRun[0], x1: heroRun[1], y0: heroTop, y1: heroBottom };
    // 보정은 원본 검출 한계에만 쓴다: Dark 참고 이미지는 이미지 왼쪽이 배경과 거의 같은 색이라 왼쪽 가장자리를 잡지 못한다.
    // 그때만 오른쪽 가장자리에서 컨테이너 폭(1216)을 뺀 값을 쓴다. 구현 캡처와 Light 원본은 항상 실측값이며,
    // 폭이 모자라도 되돌리지 않아 hero.w·hero.center 비교에서 그대로 드러난다.
    const expectedWidth = Math.round(1216 * scale);
    const edgeLost = hero.x1 - hero.x0 < expectedWidth - 3;
    const mayCorrect = isReference && input.theme === 'dark';
    if (edgeLost && mayCorrect) hero.x0 = hero.x1 - expectedWidth;
    put('hero.edgeLost', edgeLost ? 1 : 0);
    put('hero.edgeCorrected', edgeLost && mayCorrect ? 1 : 0);
    putBox('hero', hero);
    put('hero.center', (hero.x0 + hero.x1) / 2 - img.w / 2);
    put('hero.radius', cornerRadius(img, bg, hero.x0, hero.y0, 1, 1, Math.round(24 * scale)));

    // 오버레이 카드: 이미지 안 왼쪽 아래의 면. 카드 왼쪽 여백(글자 앞)에서 색을 얻는다
    const hh = hero.y1 - hero.y0;
    const hw = hero.x1 - hero.x0;
    const px = Math.round(hero.x0 + hw * 0.07);
    const py = Math.round(hero.y0 + hh * 0.85);
    const cardBg = at(img, px, py);
    colors['heroCard.bg'] = cardBg;
    const same = (x: number, y: number) => dist(at(img, x, y), cardBg) < 4;
    let left = px;
    while (left > hero.x0 && same(left - 1, py)) left -= 1;
    let up = py;
    while (up > hero.y0 && same(px, up - 1)) up -= 1;
    const probeY = up + Math.max(2, Math.round(4 * scale));
    let right = px;
    while (right < hero.x1 && same(right + 1, probeY)) right += 1;
    // 아래: 이미지 아래로 이어지는 카드 끝. 카드색이 배경과 같으면(Light) 그림자가 처음 나타나는 줄
    // 카드 아래 끝: 카드 안쪽 색이 이어지는 곳까지. 이미지 아래로 나가고 카드색이 배경과 같으면(Light) 그림자가 처음 나타나는 줄
    let down = py;
    while (down < img.h - 1 && same(px, down + 1)) down += 1;
    down += 1;
    if (down >= hero.y1 && dist(cardBg, bg) < 3) {
      down = hero.y1;
      while (down < img.h - 1 && dist(at(img, px, down), bg) < 2) down += 1;
    }
    const card: Box = { x0: left, x1: right + 1, y0: up, y1: down };
    put('heroCard.offsetX', card.x0 - hero.x0);
    put('heroCard.w', card.x1 - card.x0);
    put('heroCard.offsetY', card.y0 - hero.y0);
    put('heroCard.h', card.y1 - card.y0);
    put('heroCard.overhang', card.y1 - hero.y1);
    // 카드는 이미지 위에 있어 바깥 색을 모른다. 카드 색이 아닌 픽셀 수를 센다.
    const cardSide = Math.round(16 * scale);
    const outsideCard = at(img, card.x0 - 3, card.y0 - 3);
    const cardSpan = dist(outsideCard, cardBg);
    let notCard = 0;
    for (let j = 0; j < cardSide; j += 1)
      for (let i = 0; i < cardSide; i += 1)
        notCard += Math.min(
          1,
          dist(at(img, card.x0 + i, card.y0 + j), cardBg) / Math.max(1, cardSpan),
        );
    put('heroCard.radius', cardSpan < 20 ? null : Math.sqrt(notCard / (1 - Math.PI / 4)));
    const lines = groups(
      rowInk(img, cardBg, card.x0 + 3, card.x1 - 3, card.y0 + 3, card.y1 - 3, 30),
      1,
    ).map(([a, b]) =>
      inkBox(img, cardBg, card.x0 + 3, card.x1 - 3, a + card.y0 + 3, b + card.y0 + 3, 30)!,
    );
    const badge = lines[0];
    const title = lines[1];
    const meta = lines[lines.length - 1];
    if (badge) {
      put('heroCard.badge.offsetX', badge.x0 - card.x0);
      put('heroCard.badge.offsetY', badge.y0 - card.y0);
      put('heroCard.badge.h', badge.y1 - badge.y0);
      colors['heroCard.badgeBg'] = at(img, badge.x0 + 1, (badge.y0 + badge.y1) / 2);
    }
    if (badge && title) {
      put('heroCard.title.offsetX', title.x0 - card.x0);
      put('heroCard.title.gapFromBadge', title.y0 - badge.y1);
      colors['heroCard.titleColor'] = extremeInk(img, cardBg, title);
    }
    if (meta && lines.length > 2) {
      put('heroCard.meta.offsetX', meta.x0 - card.x0);
      put('heroCard.meta.centerFromBottom', card.y1 - (meta.y0 + meta.y1) / 2);
    }
    put('heroCard.lineCount', lines.length);
    debug.heroCardLines = lines;
    debug.heroCard = card;

    // Latest Post 제목: 이미지/카드 아래 첫 굵은 글자 줄 (왼쪽이 컨테이너 왼쪽인 줄)
    const afterY = Math.max(hero.y1, card.y1) + 4;
    const gridLeft = hero.x0;
    const headingRows = groups(
      rowInk(img, bg, gridLeft, gridLeft + Math.round(300 * scale), afterY, img.h - 1, 30),
      1,
    )[0];
    if (!headingRows) return;
    const heading = inkBox(
      img,
      bg,
      gridLeft,
      gridLeft + Math.round(300 * scale),
      headingRows[0] + afterY,
      headingRows[1] + afterY,
      30,
    )!;
    put('latest.heading.x0', heading.x0 - hero.x0);
    put('latest.heading.h', heading.y1 - heading.y0);
    colors['latest.heading.color'] = extremeInk(img, bg, heading);
    const grid = measureGrid(img, bg, scale, heading.y1 + 2, 'latest');
    if (!grid) return;
    put('latest.gapFromHeading', grid.first.y0 - heading.y1);
    put('latest.card1.x0Offset', numbers['latest.card1.x0']! - hero.x0);
    // 마지막 줄 첫 카드: 같은 열의 카드 위쪽 테두리 줄들을 따라 내려가 마지막 카드를 찾는다
    measureButton(img, bg, scale, grid.lastRowBottom, 'viewAll');
  };

  // ---------- /blog: Overlay + 격자 ----------
  const measureListing = (img: Img, scale: number) => {
    const bg = pageBgOf(img);
    colors['page.bg'] = bg;
    const scanFrom = Math.round(110 * scale);
    const colX = Math.round(img.w * 0.75);
    let heroTop = -1;
    for (let y = scanFrom; y < img.h && heroTop < 0; y += 1)
      if (dist(at(img, colX, y), bg) >= 10) heroTop = y;
    if (heroTop < 0) return;
    let heroBottom = heroTop;
    while (heroBottom < img.h - 1 && dist(at(img, colX, heroBottom + 1), bg) >= 10) heroBottom += 1;
    heroBottom += 1;
    const rowY = heroTop + Math.round((heroBottom - heroTop) * 0.3);
    const heroRun = longest(
      runsAtRow(img, bg, rowY, 0, img.w - 1, 10, Math.round(img.w * 0.3), 30),
    );
    if (!heroRun) return;
    const hero: Box = { x0: heroRun[0], x1: heroRun[1], y0: heroTop, y1: heroBottom };
    putBox('overlay', hero);
    put('overlay.center', (hero.x0 + hero.x1) / 2 - img.w / 2);
    put('overlay.radius', cornerRadius(img, bg, hero.x0, hero.y0, 1, 1, Math.round(24 * scale)));

    // 오버레이 글자: 이미지 아래쪽 왼쪽. 배지(강조색 채움)와 흰 글자 줄을 따로 찾는다.
    const hh = hero.y1 - hero.y0;
    const zone = {
      x0: hero.x0 + 2,
      x1: hero.x0 + Math.round((hero.x1 - hero.x0) * 0.8),
      y0: hero.y0 + Math.round(hh * 0.45),
      y1: hero.y1 - 2,
    };
    const isBlue = (c: Rgb) => c[2] > 200 && c[0] < 110 && c[1] < 130;
    const isWhite = (c: Rgb) => Math.min(c[0], c[1], c[2]) >= 225;
    const bounds = (pred: (c: Rgb) => boolean, y0: number, y1: number): Box | null => {
      let minX = Infinity,
        maxX = -Infinity,
        minY = Infinity,
        maxY = -Infinity;
      for (let y = y0; y <= y1; y += 1)
        for (let x = zone.x0; x <= zone.x1; x += 1) {
          if (!pred(at(img, x, y))) continue;
          minX = Math.min(minX, x);
          maxX = Math.max(maxX, x);
          minY = Math.min(minY, y);
          maxY = Math.max(maxY, y);
        }
      return minX === Infinity ? null : { x0: minX, x1: maxX + 1, y0: minY, y1: maxY + 1 };
    };
    const LIGHT_TEXT_MIN_CHANNEL = 170;
    const LIGHT_TEXT_BAND = 5;
    const isLightText = (c: Rgb) => Math.min(c[0], c[1], c[2]) >= LIGHT_TEXT_MIN_CHANNEL;
    const boundsLightText = (line: Box) =>
      bounds(isLightText, line.y0 - LIGHT_TEXT_BAND, line.y1 + LIGHT_TEXT_BAND);
    const badge = bounds(isBlue, zone.y0, zone.y1);
    if (badge) {
      put('overlay.badge.offsetX', badge.x0 - hero.x0);
      put('overlay.badge.bottomFromBottom', hero.y1 - badge.y1);
      put('overlay.badge.h', badge.y1 - badge.y0);
      colors['overlay.badgeBg'] = at(img, badge.x0 + 1, (badge.y0 + badge.y1) / 2);
    }
    const whiteStart = badge ? badge.y1 + 1 : zone.y0;
    const whiteFlags: boolean[] = [];
    for (let y = whiteStart; y <= zone.y1; y += 1) {
      let on = false;
      for (let x = zone.x0; x <= zone.x1 && !on; x += 1) on = isWhite(at(img, x, y));
      whiteFlags.push(on);
    }
    const lines = groups(whiteFlags, 1)
      .map(([a, b]) => bounds(isWhite, a + whiteStart, b + whiteStart)!)
      .filter((box) => box.y1 - box.y0 >= 2);
    const title = lines[0];
    const lastLine = lines[lines.length - 1];
    // 메타 줄은 16px 가는 글자라 축소하면 순백(225)까지 못 올라가는 글자가 많아 왼쪽 끝을 놓친다(구현 DOM은 제목과 같은 40px에서 시작하는데 약 8px 오른쪽으로 잡혔다).
    // 줄이 있는 높이 띠 안에서만 "밝은 글자"(채널 최솟값 170 이상, 배경 사진·그라디언트의 어두운 부분과 구분됨) 기준으로 다시 잰다.
    const meta = lastLine && lines.length > 1 ? (boundsLightText(lastLine) ?? lastLine) : lastLine;
    if (badge && title) {
      put('overlay.title.offsetX', title.x0 - hero.x0);
      put('overlay.title.gapFromBadge', title.y0 - badge.y1);
    }
    if (meta && lines.length > 1) {
      put('overlay.meta.offsetX', meta.x0 - hero.x0);
      put('overlay.meta.centerFromBottom', hero.y1 - (meta.y0 + meta.y1) / 2);
    }
    put('overlay.lineCount', lines.length);
    debug.overlayLines = lines;
    debug.overlayBadge = badge;

    const grid = measureGrid(img, bg, scale, hero.y1 + 2, 'grid');
    if (!grid) return;
    put('grid.gapFromOverlay', grid.first.y0 - hero.y1);
    put('grid.card1.x0Offset', numbers['grid.card1.x0']! - hero.x0);
    measureButton(img, bg, scale, grid.lastRowBottom, 'loadMore');
  };

  // ---------- 상세: Article ----------
  const measurePost = (img: Img, scale: number) => {
    const bg = pageBgOf(img);
    colors['page.bg'] = bg;
    const center = Math.round(img.w / 2);
    const half = Math.round(430 * scale);
    const x0 = center - half;
    const x1 = center + half;
    const scanFrom = Math.round(110 * scale);
    // 푸터 위쪽: 왼쪽 가장자리 색이 페이지 배경과 달라지는 곳
    let footerTop = img.h;
    for (let y = Math.round(img.h * 0.5); y < img.h - 5; y += 1) {
      let stays = true;
      for (let k = 0; k < 8; k += 1) if (dist(at(img, 3, y + k), bg) < 3) stays = false;
      if (stays) {
        footerTop = y;
        break;
      }
    }
    const lineGroups = groups(rowInk(img, bg, x0, x1, scanFrom, footerTop - 1, 20), 1).map(
      ([a, b]) => ({
        a: a + scanFrom,
        b: b + scanFrom,
      }),
    );
    const boxes = lineGroups.map((g) => ({ ...inkBox(img, bg, x0, x1, g.a, g.b, 20)!, ink: 0 }));
    boxes.forEach((box) => {
      box.ink = inkMass(img, bg, box) / Math.max(1, (box.x1 - box.x0) * (box.y1 - box.y0));
    });
    const tall = Math.round(150 * scale);
    const coverIndex = boxes.findIndex((box) => box.y1 - box.y0 >= tall);
    if (coverIndex < 1) return;
    const badge = boxes[0]!;
    const cover = boxes[coverIndex]!;
    // 커버: 전체 폭 상자(가장자리 글자 없음) — 행 중간에서 연속 구간을 다시 잰다
    const coverRun = spanOfRows(img, bg, cover.y0, cover.y1, x0 - 40, x1 + 40);
    const coverBox: Box = coverRun
      ? { x0: coverRun[0], x1: coverRun[1], y0: cover.y0, y1: cover.y1 }
      : cover;
    putBox('cover', coverBox);
    put(
      'cover.radius',
      cornerRadius(img, bg, coverBox.x0, coverBox.y0, 1, 1, Math.round(24 * scale)),
    );
    put('column.center', (coverBox.x0 + coverBox.x1) / 2 - img.w / 2);

    put('badge.x0', badge.x0 - coverBox.x0);
    put('badge.h', badge.y1 - badge.y0);
    colors['badge.bg'] = at(img, badge.x0 + 1, (badge.y0 + badge.y1) / 2);
    const header = boxes.slice(1, coverIndex);
    const meta = header[header.length - 1];
    const h1Lines = header.slice(0, -1);
    if (h1Lines[0]) {
      put('h1.x0', h1Lines[0].x0 - coverBox.x0);
      put('h1.gapFromBadge', h1Lines[0].y0 - badge.y1);
      colors['h1.color'] = extremeInk(img, bg, h1Lines[0]);
    }
    put('h1.lineCount', h1Lines.length);
    if (meta) {
      put('meta.x0', meta.x0 - coverBox.x0);
      put('meta.centerToCover', coverBox.y0 - (meta.y0 + meta.y1) / 2);
      if (h1Lines.length) put('meta.gapFromH1', meta.y0 - h1Lines[h1Lines.length - 1]!.y1);
    }
    put('badge.gapToMeta', null);

    // 인용문: 폭의 90% 이상을 채우는(채움 색) 면. 본문 영역에서 처음 나오는 곳
    const fillRuns = (y: number) =>
      runsAtRow(
        img,
        bg,
        y,
        coverBox.x0 - 10,
        coverBox.x1 + 10,
        3,
        Math.round((coverBox.x1 - coverBox.x0) * 0.9),
      );
    let quoteTop = -1;
    for (let y = coverBox.y1 + 2; y < footerTop && quoteTop < 0; y += 1) {
      const found = fillRuns(y);
      if (found.length === 1 && dist(at(img, found[0]![0] + 3, y), bg) < 25) quoteTop = y;
    }
    // 본문: 커버 아래 줄들
    const body = boxes.slice(coverIndex + 1);
    debug.boxes = boxes.map((b) => [b.y0, b.y1, b.x0, b.x1, Math.round(b.ink * 10) / 10]);
    const lineBoxes = body.filter((box) => box.y1 - box.y0 < tall);
    // 줄 간격·제목 분석은 인용문 위까지만 쓴다. 구현은 본문 아래에 태그·이전/다음 글·관련 글이 있어 그 구간을 섞으면 안 된다.
    const textLimit = quoteTop >= 0 ? quoteTop : footerTop;
    const textLines = lineBoxes.filter((box) => box.y1 <= textLimit);
    if (lineBoxes[0]) put('body.firstLine.gapFromCover', lineBoxes[0].y0 - coverBox.y1);
    // 글줄 간격(같은 문단의 연속 줄): 이웃 줄 y0 차이 중 가장 작은 값 근처의 중앙값
    const diffs: number[] = [];
    for (let i = 1; i < textLines.length; i += 1)
      diffs.push(textLines[i]!.y0 - textLines[i - 1]!.y0);
    const sortedDiffs = [...diffs].sort((a, b) => a - b);
    const minDiff = sortedDiffs[0];
    if (minDiff !== undefined) {
      const near = sortedDiffs.filter((d) => d <= minDiff * 1.25);
      put('body.linePitch', near[Math.floor(near.length / 2)]);
      const wide = sortedDiffs.filter((d) => d > minDiff * 1.6 && d < minDiff * 4.5);
      put('body.paragraphPitch', wide.length ? wide[Math.floor(wide.length / 2)] : null);
    }
    put('body.x0', textLines[0] ? textLines[0].x0 - coverBox.x0 : null);
    // 본문 첫 문단 글자색: 가는 글자는 축소하면 배경과 섞여 가장 진한 픽셀도 토큰 색보다 옅다. 참고용.
    if (textLines[0]) colors['body.p.color'] = extremeInk(img, bg, textLines[0]);
    // 제목(h2): 잉크 밀도가 가장 높은 줄(굵고 진한 글자). 이전 줄과의 간격·다음 줄과의 간격
    const densities = textLines.map((box) => box.ink);
    const maxD = Math.max(...densities);
    const minD = Math.min(...densities);
    const h2Index = densities.findIndex((d) => d >= minD + (maxD - minD) * 0.6);
    put('body.density.ratio', maxD / Math.max(1e-6, minD));
    const h2 = textLines[h2Index];
    if (h2 && h2Index > 0) {
      put('h2.x0', h2.x0 - coverBox.x0);
      put('h2.h', h2.y1 - h2.y0);
      put('h2.gapFromPrev', h2.y0 - textLines[h2Index - 1]!.y1);
      const next = textLines[h2Index + 1];
      debug.h2 = { h2, next, h2Index };
      if (next) put('h2.gapToNext', next.y0 - h2.y1);
      colors['h2.color'] = extremeInk(img, bg, h2);
    }
    let quoteBottomY = -1;
    if (quoteTop >= 0) {
      const run = fillRuns(quoteTop)[0]!;
      let quoteBottom = quoteTop;
      while (quoteBottom < footerTop - 1 && fillRuns(quoteBottom + 1).length === 1)
        quoteBottom += 1;
      const quote: Box = { x0: run[0], x1: run[1], y0: quoteTop, y1: quoteBottom + 1 };
      quoteBottomY = quote.y1;
      putBox('quote', quote);
      put('quote.offsetX', quote.x0 - coverBox.x0);
      colors['quote.bg'] = at(img, quote.x0 + 3, quote.y0 + 3);
      put('quote.radius', cornerRadius(img, bg, quote.x0, quote.y0, 1, 1, Math.round(16 * scale)));
      const prev = lineBoxes.filter((box) => box.y1 <= quote.y0 + 1).pop();
      if (prev) put('quote.gapFromPrev', quote.y0 - prev.y1);
      const after = body.find((box) => box.y0 >= quote.y1 - 1);
      if (after) put('quote.gapToNext', after.y0 - quote.y1);
      const quoteLines = lineBoxes.filter((box) => box.y0 > quote.y0 && box.y1 < quote.y1);
      if (quoteLines[0]) put('quote.text.offsetX', quoteLines[0].x0 - quote.x0);
      if (quoteLines[0]) put('quote.text.offsetY', quoteLines[0].y0 - quote.y0);
    }
    // 본문 이미지: 커버 이후 다시 나오는 키가 큰 줄
    const bodyImage = body.find((box) => box.y1 - box.y0 >= tall && box.y0 > coverBox.y1);
    if (bodyImage) {
      const run = spanOfRows(img, bg, bodyImage.y0, bodyImage.y1, x0 - 40, x1 + 40);
      const imageBox: Box = run
        ? { x0: run[0], x1: run[1], y0: bodyImage.y0, y1: bodyImage.y1 }
        : bodyImage;
      putBox('bodyImage', imageBox);
      put('bodyImage.offsetX', imageBox.x0 - coverBox.x0);
      put(
        'bodyImage.radius',
        cornerRadius(img, bg, imageBox.x0, imageBox.y0, 1, 1, Math.round(24 * scale)),
      );
      const before = boxes.filter((box) => box.y1 <= imageBox.y0 + 1).pop();
      const prevBottom =
        quoteBottomY >= 0 && quoteBottomY <= imageBox.y0 + 1 ? quoteBottomY : before?.y1;
      if (prevBottom !== undefined) put('bodyImage.gapFromPrev', imageBox.y0 - prevBottom);
    }
  };

  // ---------- 실행 ----------
  const [refImage, implImage] = await Promise.all([
    loadImage(input.refB64),
    loadImage(input.implB64),
  ]);
  const scale = input.targetWidth / input.implWidth;
  const refCanvas = canvasOf(refImage.naturalWidth, refImage.naturalHeight);
  refCanvas.ctx.drawImage(refImage, 0, 0);
  const refImg = readImg(refCanvas.ctx, refImage.naturalWidth, refImage.naturalHeight);
  const reducedHeight = Math.round(implImage.naturalHeight * scale);
  const reduced = canvasOf(input.targetWidth, reducedHeight);
  reduced.ctx.drawImage(
    implImage,
    0,
    0,
    implImage.naturalWidth,
    implImage.naturalHeight,
    0,
    0,
    input.targetWidth,
    reducedHeight,
  );
  const implImg = readImg(reduced.ctx, input.targetWidth, reducedHeight);

  const run = (img: Img, isReference: boolean): ContentMetrics => {
    for (const key of Object.keys(debug)) delete debug[key];
    for (const key of Object.keys(numbers)) delete numbers[key];
    for (const key of Object.keys(colors)) delete colors[key];
    if (input.kind === 'home') measureHome(img, scale, isReference);
    else if (input.kind === 'listing') measureListing(img, scale);
    else measurePost(img, scale);
    return { debug: { ...debug }, numbers: { ...numbers }, colors: { ...colors } };
  };
  const ref = run(refImg, true);
  const impl = run(implImg, false);
  return {
    ref,
    impl,
    refImageB64: pngB64(refCanvas.canvas),
    implReducedB64: pngB64(reduced.canvas),
  };
}
