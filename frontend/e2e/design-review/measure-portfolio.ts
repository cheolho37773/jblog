// M4-11 규약 1·2: 포트폴리오 A 대상(ProfileHero·TechLogoRow·ExperienceItem·AuthorInfoBox) 원본 비교용 측정 함수(브라우저 안에서 실행).
// measure-content.ts와 같은 방법을 쓴다. 참고 이미지와 구현 캡처의 축소본을 같은 픽셀 분석으로 재고, 값은 축소 이미지 픽셀이다.
// 좌표를 하드코딩하지 않는다. 가로 한 줄씩 "배경과 다른 글자·도형이 있는 줄 묶음(밴드)"을 찾고, 밴드의 순서·모양(줄 수, 가로 덩어리 수)으로
// 아바타·헤드라인·소개문·버튼·로고 줄·경력 항목을 알아낸 뒤 모든 값을 밴드 사이의 거리·크기로 비교한다(페이지 위쪽 Navbar 높이와 무관).
// page.evaluate로 직렬화되므로 바깥 값을 참조하지 않고, 함수 길이·복잡도 규칙은 이 파일에서만 끈다.

export type Rgb = [number, number, number];
export type PortfolioKind = 'home' | 'experience' | 'author';

export interface PortfolioInput {
  refB64: string;
  implB64: string;
  implWidth: number;
  targetWidth: number;
  kind: PortfolioKind;
}

export interface PortfolioMetrics {
  debug: Record<string, unknown>;
  numbers: Record<string, number | null>;
  colors: Record<string, Rgb | null>;
}

export interface PortfolioOutput {
  ref: PortfolioMetrics;
  impl: PortfolioMetrics;
  refImageB64: string;
  implReducedB64: string;
}

/* eslint-disable */
export async function measurePortfolioInBrowser(input: PortfolioInput): Promise<PortfolioOutput> {
  type Img = { w: number; h: number; d: Uint8ClampedArray };
  type Cluster = { x0: number; x1: number };
  type Band = { y0: number; y1: number; clusters: Cluster[] };
  type Box = { x0: number; x1: number; y0: number; y1: number };

  const TEXT_INK = 22; // 글자·도형으로 보는 색 차이(채널 최대차)
  const FILL_INK = 4; // 배경과 다른 채워진 상자(작성자 소개 박스·소셜 버튼)
  const EDGE_LEFT = 4; // 참고 이미지 오른쪽 끝에 세로 선이 있어 양쪽 가장자리를 비운다
  const EDGE_RIGHT = 8;
  const CLUSTER_GAP = 9; // 가로로 이만큼 비면 다른 덩어리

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
  const mid = (a: number, b: number) => (a + b) / 2;

  /** 한 줄의 배경은 왼쪽 가장자리 색이다(페이지 배경). 박스 안에서는 박스 안쪽 색을 따로 넘긴다. */
  const rowBg = (img: Img, y: number, bgX: number) => at(img, bgX, y);

  const isInk = (img: Img, x: number, y: number, bgX: number, thr: number) =>
    dist(at(img, x, y), rowBg(img, y, bgX)) >= thr;

  /** [x0, x1) 안에서 글자가 있는 줄 묶음. 1px라도 비면 다른 밴드로 나눈다. */
  const bandsOf = (img: Img, x0: number, x1: number, bgX: number, thr: number): Band[] => {
    const result: Band[] = [];
    let start = -1;
    const close = (end: number) => {
      result.push({ y0: start, y1: end, clusters: clustersIn(img, x0, x1, start, end, bgX, thr) });
      start = -1;
    };
    for (let y = 0; y < img.h; y += 1) {
      let on = false;
      for (let x = x0; x < x1 && !on; x += 1) on = isInk(img, x, y, bgX, thr);
      if (on && start < 0) start = y;
      if (!on && start >= 0) close(y);
    }
    if (start >= 0) close(img.h);
    return result;
  };

  /** [y0, y1) 줄 범위 안에서 가로 덩어리(좌우 간격 CLUSTER_GAP 초과로 나뉨) */
  const clustersIn = (
    img: Img,
    x0: number,
    x1: number,
    y0: number,
    y1: number,
    bgX: number,
    thr: number,
    gap: number = CLUSTER_GAP,
  ): Cluster[] => {
    const result: Cluster[] = [];
    let start = -1;
    let last = -1;
    for (let x = x0; x < x1; x += 1) {
      let on = false;
      for (let y = y0; y < y1 && !on; y += 1) on = isInk(img, x, y, bgX, thr);
      if (!on) continue;
      if (start < 0) start = x;
      else if (x - last > gap) {
        result.push({ x0: start, x1: last + 1 });
        start = x;
      }
      last = x;
    }
    if (start >= 0) result.push({ x0: start, x1: last + 1 });
    return result;
  };

  /** 덩어리 안 글자·도형의 세로 범위 */
  const inkBoxOf = (
    img: Img,
    cluster: Cluster,
    y0: number,
    y1: number,
    bgX: number,
    thr: number,
  ): Box => {
    let top = Infinity;
    let bottom = -Infinity;
    for (let y = y0; y < y1; y += 1)
      for (let x = cluster.x0; x < cluster.x1; x += 1)
        if (isInk(img, x, y, bgX, thr)) {
          top = Math.min(top, y);
          bottom = Math.max(bottom, y + 1);
          break;
        }
    return { x0: cluster.x0, x1: cluster.x1, y0: top, y1: bottom };
  };

  /** 상자 안에서 배경에서 가장 먼 픽셀 = 축소 후에도 가장 덜 섞인 색 */
  const extremeColor = (img: Img, box: Box, bg: Rgb): Rgb => {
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

  /** 상자 안에서 가장 많은 색(배경과 40 이상 다른 픽셀 중) = 채움 색. 가운데 글자·무늬에 흔들리지 않는다. */
  const dominantColor = (img: Img, box: Box, bg: Rgb): Rgb => {
    const counts = new Map<string, { color: Rgb; count: number }>();
    for (let y = box.y0; y < box.y1; y += 1)
      for (let x = box.x0; x < box.x1; x += 1) {
        const color = at(img, x, y);
        if (dist(color, bg) < 40) continue;
        const key = `${color[0]! >> 2},${color[1]! >> 2},${color[2]! >> 2}`;
        const entry = counts.get(key);
        if (entry) entry.count += 1;
        else counts.set(key, { color, count: 1 });
      }
    let best: { color: Rgb; count: number } | null = null;
    counts.forEach((entry) => {
      if (!best || entry.count > best.count) best = entry;
    });
    return (best as { color: Rgb } | null)?.color ?? bg;
  };

  const extentOf = (clusters: Cluster[]): Cluster => ({
    x0: clusters[0]!.x0,
    x1: clusters[clusters.length - 1]!.x1,
  });

  const widthOf = (box: Box | Cluster) => box.x1 - box.x0;
  const centerX = (box: Box | Cluster) => mid(box.x0, box.x1);

  type Out = PortfolioMetrics;
  const emptyOut = (): Out => ({ debug: {}, numbers: {}, colors: {} });
  const num = (out: Out, key: string, value: number | null | undefined) => {
    out.numbers[key] = value === undefined || Number.isNaN(value) ? null : value;
  };
  const col = (out: Out, key: string, value: Rgb | null | undefined) => {
    out.colors[key] = value ?? null;
  };

  // ---- Home: ProfileHero + TechLogoRow ----
  const measureHome = (img: Img): Out => {
    const out = emptyOut();
    const bgX = 2;
    const x0 = EDGE_LEFT;
    const x1 = img.w - EDGE_RIGHT;
    const bands = bandsOf(img, x0, x1, bgX, TEXT_INK);
    const pageCenter = (x0 + x1) / 2 + 0.5;
    out.debug.bands = bands.map((b) => `${b.y0}-${b.y1}:${b.clusters.length}`);

    const avatarIndex = bands.findIndex((b) => b.y1 - b.y0 >= 100);
    const avatar = bands[avatarIndex];
    const h1 = bands[avatarIndex + 1];
    const h2 = bands[avatarIndex + 2];
    if (!avatar || !h1 || !h2) return out;

    // 소개문 줄: 헤드라인 다음, 높이 20 이하인 연속 밴드. 그 다음 밴드가 CTA 버튼 줄이다.
    let next = avatarIndex + 3;
    const intro: Band[] = [];
    while (bands[next] && bands[next]!.y1 - bands[next]!.y0 <= 20) {
      intro.push(bands[next]!);
      next += 1;
    }
    const buttons = bands[next];
    // 기술 로고 줄: 버튼 줄 뒤 첫 "덩어리 4개 이상" 밴드. 바로 앞 밴드가 Eyebrow다.
    const logosIndex = bands.findIndex((b, i) => i > next && b.clusters.length >= 4);
    const logos = bands[logosIndex];
    const eyebrow = bands[logosIndex - 1];
    if (!buttons || !logos || !eyebrow || intro.length === 0) return out;

    // 아바타: 지름과 가운데 위치
    const avatarCluster = avatar.clusters[0]!;
    num(out, 'hero.avatar.w', widthOf(avatarCluster));
    num(out, 'hero.avatar.h', avatar.y1 - avatar.y0);
    num(out, 'hero.avatar.centerOffset', centerX(avatarCluster) - pageCenter);

    // 헤드라인
    num(out, 'hero.gap.avatarToHeadline', h1.y0 - avatar.y1);
    num(out, 'hero.headline.line1.h', h1.y1 - h1.y0);
    num(out, 'hero.headline.line1.w', widthOf(extentOf(h1.clusters)));
    num(out, 'hero.headline.line2.w', widthOf(extentOf(h2.clusters)));
    num(out, 'hero.headline.pitch', h2.y1 - h1.y1); // 둘 다 받침 없는 줄이라 아래 끝이 글줄 기준선이다
    num(
      out,
      'hero.headline.center1',
      mid(h1.clusters[0]!.x0, h1.clusters[h1.clusters.length - 1]!.x1) - pageCenter,
    );
    num(
      out,
      'hero.headline.center2',
      mid(h2.clusters[0]!.x0, h2.clusters[h2.clusters.length - 1]!.x1) - pageCenter,
    );
    // 강조 단어(about it!) 그라디언트: 마지막 두 덩어리의 왼쪽 끝·오른쪽 끝 색
    const emphasisStart = h2.clusters[h2.clusters.length - 2];
    const emphasisEnd = h2.clusters[h2.clusters.length - 1];
    if (emphasisStart && emphasisEnd) {
      const bg = rowBg(img, Math.round(mid(h2.y0, h2.y1)), bgX);
      col(
        out,
        'hero.headline.gradientStart',
        extremeColor(
          img,
          { x0: emphasisStart.x0, x1: emphasisStart.x0 + 8, y0: h2.y0, y1: h2.y1 },
          bg,
        ),
      );
      col(
        out,
        'hero.headline.gradientEnd',
        extremeColor(img, { x0: emphasisEnd.x1 - 6, x1: emphasisEnd.x1, y0: h2.y0, y1: h2.y1 }, bg),
      );
    }
    const headBg = rowBg(img, Math.round(mid(h1.y0, h1.y1)), bgX);
    col(
      out,
      'hero.headline.color',
      extremeColor(
        img,
        {
          x0: h1.clusters[0]!.x0,
          x1: h1.clusters[h1.clusters.length - 1]!.x1,
          y0: h1.y0,
          y1: h1.y1,
        },
        headBg,
      ),
    );

    // 소개문
    const introFirst = intro[0]!;
    const introLast = intro[intro.length - 1]!;
    num(out, 'hero.intro.lines', intro.length);
    num(out, 'hero.gap.headlineToIntro', introFirst.y0 - h2.y1);
    num(out, 'hero.intro.maxW', Math.max(...intro.map((b) => widthOf(extentOf(b.clusters)))));
    num(
      out,
      'hero.intro.pitch',
      intro.length > 1 ? (introLast.y0 - introFirst.y0) / (intro.length - 1) : null,
    );
    num(
      out,
      'hero.intro.center',
      mid(
        Math.min(...intro.map((b) => b.clusters[0]!.x0)),
        Math.max(...intro.map((b) => b.clusters[b.clusters.length - 1]!.x1)),
      ) - pageCenter,
    );
    const introBg = rowBg(img, Math.round(mid(introFirst.y0, introFirst.y1)), bgX);
    col(
      out,
      'hero.intro.color',
      extremeColor(
        img,
        {
          x0: introFirst.clusters[0]!.x0,
          x1: introFirst.clusters[introFirst.clusters.length - 1]!.x1,
          y0: introFirst.y0,
          y1: introFirst.y1,
        },
        introBg,
      ),
    );

    // CTA 버튼 두 개
    const [solid, outline] = buttons.clusters;
    num(out, 'hero.gap.introToButtons', buttons.y0 - introLast.y1);
    num(out, 'hero.cta.h', buttons.y1 - buttons.y0);
    if (solid && outline) {
      num(out, 'hero.cta.gap', outline.x0 - solid.x1);
      num(out, 'hero.cta.center', mid(solid.x0, outline.x1) - pageCenter);
      const solidBox = inkBoxOf(img, solid, buttons.y0, buttons.y1, bgX, TEXT_INK);
      num(out, 'hero.cta.solid.h', solidBox.y1 - solidBox.y0);
      const btnY = Math.round(mid(buttons.y0, buttons.y1));
      col(out, 'hero.cta.solidFill', at(img, solid.x0 + 5, btnY));
      // 테두리 2px는 축소하면 한두 픽셀로 번진다. 바깥 4열 중 배경에서 가장 먼 색을 쓴다
      col(
        out,
        'hero.cta.outlineBorder',
        extremeColor(
          img,
          { x0: outline.x0, x1: outline.x0 + 4, y0: btnY, y1: btnY + 1 },
          rowBg(img, btnY, bgX),
        ),
      );
    }

    // Eyebrow + 로고 줄
    num(out, 'tech.gap.buttonsToEyebrow', eyebrow.y0 - buttons.y1);
    const eyebrowExtent = extentOf(eyebrow.clusters);
    num(out, 'tech.eyebrow.w', widthOf(eyebrowExtent));
    num(out, 'tech.eyebrow.h', eyebrow.y1 - eyebrow.y0);
    num(out, 'tech.eyebrow.center', centerX(eyebrowExtent) - pageCenter);
    const eyebrowBg = rowBg(img, Math.round(mid(eyebrow.y0, eyebrow.y1)), bgX);
    col(
      out,
      'tech.eyebrow.color',
      extremeColor(
        img,
        { x0: eyebrowExtent.x0, x1: eyebrowExtent.x1, y0: eyebrow.y0, y1: eyebrow.y1 },
        eyebrowBg,
      ),
    );
    const logoCenters = logos.clusters.map(centerX);
    num(out, 'tech.logos.count', logos.clusters.length);
    num(out, 'tech.logos.h', logos.y1 - logos.y0);
    num(
      out,
      'tech.logos.pitch',
      logoCenters.length > 1
        ? (logoCenters[logoCenters.length - 1]! - logoCenters[0]!) / (logoCenters.length - 1)
        : null,
    );
    num(
      out,
      'tech.logos.center',
      mid(logos.clusters[0]!.x0, logos.clusters[logos.clusters.length - 1]!.x1) - pageCenter,
    );
    num(out, 'tech.gap.eyebrowToLogos', mid(logos.y0, logos.y1) - mid(eyebrow.y0, eyebrow.y1));
    // 첫 로고는 둘 다 사각형 안에 글자가 든 모양(JS·TS)이라 채움 색을 비교할 수 있다
    const firstLogo = logos.clusters[0]!;
    const logoBg = rowBg(img, Math.round(mid(logos.y0, logos.y1)), bgX);
    col(
      out,
      'tech.logo.color',
      dominantColor(
        img,
        { x0: firstLogo.x0, x1: firstLogo.x1, y0: logos.y0, y1: logos.y1 },
        logoBg,
      ),
    );
    col(out, 'page.bg', at(img, bgX, Math.round(mid(avatar.y0, avatar.y1))));
    return out;
  };

  // ---- Experience (About, 1440 Dark) ----
  const measureExperience = (img: Img): Out => {
    const out = emptyOut();
    const bgX = 2;
    const x0 = EDGE_LEFT;
    const x1 = img.w - EDGE_RIGHT;
    const bands = bandsOf(img, x0, x1, bgX, TEXT_INK);
    const pageCenter = (x0 + x1) / 2 + 0.5;
    out.debug.bands = bands.map((b) => `${b.y0}-${b.y1}:${b.clusters.length}`);

    // 제목 줄 = 덩어리 3개(로고·제목·기간)이고 기간이 오른쪽 끝에 있으며, 바로 아래에 왼쪽 정렬된 설명 줄이 따르는 밴드
    const titleIndexes: number[] = [];
    bands.forEach((band, index) => {
      const below = bands[index + 1];
      const last = band.clusters[band.clusters.length - 1];
      if (band.clusters.length !== 3 || !last || last.x1 < img.w * 0.75 || !below) return;
      if (below.clusters.length !== 1) return;
      if (Math.abs(below.clusters[0]!.x0 - band.clusters[0]!.x0) > 4) return;
      titleIndexes.push(index);
    });
    out.debug.titleIndexes = titleIndexes;
    const items = titleIndexes.slice(0, 3).map((index, order) => {
      const band = bands[index]!;
      const stop = titleIndexes[order + 1] ?? bands.length;
      const desc: Band[] = [];
      for (let k = index + 1; k < stop; k += 1) {
        const line = bands[k]!;
        const gap = line.y0 - (desc.length ? desc[desc.length - 1]!.y1 : band.y1);
        if (desc.length ? gap >= 12 : gap >= 30) break;
        desc.push(line);
      }
      const [logo, title, period] = band.clusters;
      return { band, desc, logo: logo!, title: title!, period: period! };
    });
    if (items.length === 0) return out;

    const heading = bands[titleIndexes[0]! - 1]!;
    const headingCluster = heading.clusters[0]!;
    num(out, 'exp.heading.w', widthOf(headingCluster));
    num(out, 'exp.heading.h', heading.y1 - heading.y0);
    num(out, 'exp.heading.center', centerX(headingCluster) - pageCenter);
    const firstTitle = inkBoxOf(
      img,
      items[0]!.title,
      items[0]!.band.y0,
      items[0]!.band.y1,
      bgX,
      TEXT_INK,
    );
    num(out, 'exp.gap.headingToFirstTitle', firstTitle.y0 - heading.y1);
    num(out, 'exp.items.count', items.length);

    items.forEach((item, order) => {
      const n = order + 1;
      const titleBox = inkBoxOf(img, item.title, item.band.y0, item.band.y1, bgX, TEXT_INK);
      const periodBox = inkBoxOf(img, item.period, item.band.y0, item.band.y1, bgX, TEXT_INK);
      const descFirst = item.desc[0]!;
      const descLast = item.desc[item.desc.length - 1]!;
      const descLeft = descFirst.clusters[0]!.x0;
      num(out, `exp${n}.title.offsetX`, item.title.x0 - descLeft);
      num(out, `exp${n}.title.w`, widthOf(titleBox));
      num(out, `exp${n}.title.h`, titleBox.y1 - titleBox.y0);
      num(out, `exp${n}.gap.titleToDesc`, descFirst.y0 - titleBox.y1);
      num(out, `exp${n}.desc.lines`, item.desc.length);
      num(
        out,
        `exp${n}.desc.pitch`,
        item.desc.length > 1 ? (descLast.y0 - descFirst.y0) / (item.desc.length - 1) : null,
      );
      num(out, `exp${n}.period.w`, widthOf(periodBox));
      num(
        out,
        `exp${n}.desc.maxW`,
        Math.max(...item.desc.map((b) => widthOf(extentOf(b.clusters)))),
      );
      num(out, `exp${n}.period.h`, periodBox.y1 - periodBox.y0);
      num(
        out,
        `exp${n}.period.centerYOffset`,
        mid(periodBox.y0, periodBox.y1) - mid(titleBox.y0, titleBox.y1),
      );
      num(out, `exp${n}.list.width`, periodBox.x1 - descLeft);
      num(out, `exp${n}.list.left`, descLeft);
      const next = items[order + 1];
      if (next) {
        const nextTitle = inkBoxOf(img, next.title, next.band.y0, next.band.y1, bgX, TEXT_INK);
        num(out, `exp${n}.gap.descToNextTitle`, nextTitle.y0 - descLast.y1);
      }
      if (n === 1) {
        const bg = rowBg(img, Math.round(mid(titleBox.y0, titleBox.y1)), bgX);
        col(out, 'exp.title.color', extremeColor(img, titleBox, bg));
        col(out, 'exp.period.color', extremeColor(img, periodBox, bg));
        const descBox = {
          x0: descLeft,
          x1: Math.max(...item.desc.map((b) => extentOf(b.clusters).x1)),
          y0: descFirst.y0,
          y1: descLast.y1,
        };
        col(out, 'exp.desc.color', extremeColor(img, descBox, bg));
      }
    });
    col(out, 'page.bg', at(img, bgX, Math.round(mid(items[0]!.band.y0, items[0]!.band.y1))));
    return out;
  };

  // ---- AuthorInfoBox (About, 1920 Light) ----
  const measureAuthor = (img: Img): Out => {
    const out = emptyOut();
    const bgX = 2;
    const x0 = EDGE_LEFT;
    const x1 = img.w - EDGE_RIGHT;

    // 한 줄에서 배경과 다르게 채워진 가장 긴 연속 구간 (페이지 폭의 50% 이상 90% 미만일 때만 박스 후보)
    const fillRun = (y: number): Cluster | null => {
      const bg = rowBg(img, y, bgX);
      let start = -1;
      let best: Cluster | null = null;
      for (let x = x0; x <= x1; x += 1) {
        const on = x < x1 && dist(at(img, x, y), bg) >= FILL_INK;
        if (on && start < 0) start = x;
        if (!on && start >= 0) {
          if (!best || x - start > best.x1 - best.x0) best = { x0: start, x1: x };
          start = -1;
        }
      }
      return best && best.x1 - best.x0 >= img.w * 0.5 && best.x1 - best.x0 < img.w * 0.9
        ? best
        : null;
    };
    // 박스: 페이지 폭의 절반 이상 90% 미만으로 배경과 다르게 채워진 줄이 처음 나타나는 곳(위)부터 마지막(아래)까지.
    // 박스 안 글자 줄에서는 채움 구간이 글자에 끊기므로, 위아래 사이에 최대 60줄까지 끊겨도 같은 박스로 본다
    const MAX_TEXT_GAP = 60;
    let top = -1;
    let bottom = -1;
    for (let y = 0; y < img.h; y += 1) {
      if (!fillRun(y)) {
        if (top >= 0 && y - bottom > MAX_TEXT_GAP) break;
        continue;
      }
      if (top < 0) top = y;
      bottom = y + 1;
    }
    // 둥근 모서리를 피해 위쪽 12줄 아래에서 가로 범위를 잰다
    const run = top >= 0 ? fillRun(top + 12) : null;
    if (top < 0 || !run) return out;
    const box: Box = { x0: run.x0, x1: run.x1, y0: top, y1: bottom };
    out.debug.box = box;
    const boxCenter = mid(box.x0, box.x1);
    num(out, 'author.box.x0', box.x0);
    num(out, 'author.box.w', widthOf(box));
    num(out, 'author.box.h', box.y1 - box.y0);
    num(out, 'author.box.centerOffset', boxCenter - mid(0, img.w));
    num(out, 'author.box.y0', box.y0);
    // 박스 안쪽 배경(박스 왼쪽 안쪽 4px)을 기준으로 안의 글자·도형을 찾는다. 모서리 둥근 부분을 피해 위아래 6px는 뺀다
    const innerBgX = box.x0 + 4;
    const inner: Img = img;
    const innerBands = bandsOf(inner, box.x0 + 12, box.x1 - 12, innerBgX, TEXT_INK).filter(
      (b) => b.y0 >= box.y0 + 6 && b.y1 <= box.y1 - 4,
    );
    out.debug.innerBands = innerBands.map((b) => `${b.y0}-${b.y1}:${b.clusters.length}`);
    col(out, 'author.box.bg', at(img, box.x0 + 4, Math.round(mid(box.y0, box.y1))));

    const headRow = innerBands[0];
    if (!headRow || headRow.clusters.length < 2) return out;
    const [avatarCluster, textCluster] = headRow.clusters;
    const avatarBox = inkBoxOf(img, avatarCluster!, headRow.y0, headRow.y1, innerBgX, TEXT_INK);
    num(out, 'author.avatar.d', widthOf(avatarCluster!));
    num(out, 'author.avatar.h', avatarBox.y1 - avatarBox.y0);
    num(out, 'author.avatar.offsetTop', avatarBox.y0 - box.y0);
    num(out, 'author.avatar.textGap', textCluster!.x0 - avatarCluster!.x1);
    num(out, 'author.headRow.center', mid(avatarCluster!.x0, textCluster!.x1) - boxCenter);
    // 이름·직함 두 줄: 글자 덩어리 안의 밴드
    const textBands = bandsOf(img, textCluster!.x0, textCluster!.x1, innerBgX, TEXT_INK).filter(
      (b) => b.y0 >= headRow.y0 && b.y1 <= headRow.y1,
    );
    const nameBand = textBands[0];
    const titleBand = textBands[textBands.length - 1];
    if (nameBand && titleBand && textBands.length >= 2) {
      num(out, 'author.name.h', nameBand.y1 - nameBand.y0);
      num(out, 'author.gap.nameToTitle', titleBand.y0 - nameBand.y1);
      num(
        out,
        'author.textBlock.centerYOffset',
        mid(nameBand.y0, titleBand.y1) - mid(avatarBox.y0, avatarBox.y1),
      );
      const nameBg = rowBg(img, Math.round(mid(nameBand.y0, nameBand.y1)), innerBgX);
      col(
        out,
        'author.title.color',
        extremeColor(
          img,
          { x0: textCluster!.x0, x1: textCluster!.x1, y0: titleBand.y0, y1: titleBand.y1 },
          rowBg(img, Math.round(mid(titleBand.y0, titleBand.y1)), innerBgX),
        ),
      );
      col(
        out,
        'author.name.color',
        extremeColor(
          img,
          { x0: textCluster!.x0, x1: textCluster!.x1, y0: nameBand.y0, y1: nameBand.y1 },
          nameBg,
        ),
      );
    }

    // 소개문 = 머리 줄과 마지막 줄 사이 밴드들, 마지막 밴드 = 소셜 버튼 줄
    const rest = innerBands.slice(1);
    const social = rest.length >= 2 ? rest[rest.length - 1] : undefined;
    const bio = rest.slice(0, -1);
    const bioFirst = bio[0];
    const bioLast = bio[bio.length - 1];
    if (bioFirst && bioLast) {
      num(out, 'author.bio.lines', bio.length);
      col(
        out,
        'author.bio.color',
        extremeColor(
          img,
          {
            x0: Math.min(...bio.map((b) => b.clusters[0]!.x0)),
            x1: Math.max(...bio.map((b) => b.clusters[0]!.x1)),
            y0: bioFirst.y0,
            y1: bioLast.y1,
          },
          rowBg(img, Math.round(mid(bioFirst.y0, bioFirst.y1)), innerBgX),
        ),
      );
      num(out, 'author.gap.headToBio', bioFirst.y0 - avatarBox.y1);
      num(
        out,
        'author.bio.pitch',
        bio.length > 1 ? (bioLast.y0 - bioFirst.y0) / (bio.length - 1) : null,
      );
      num(
        out,
        'author.bio.center',
        mid(
          Math.min(...bio.map((b) => b.clusters[0]!.x0)),
          Math.max(...bio.map((b) => b.clusters[0]!.x1)),
        ) - boxCenter,
      );
    }
    // 소셜 버튼 줄: 버튼 사각형 크기·간격·가운데·위아래 여백(버튼 사이 간격이 좁아 덩어리 간격을 따로 쓴다)
    if (social && bioLast) {
      const pieces = clustersIn(
        img,
        box.x0 + 12,
        box.x1 - 12,
        social.y0,
        social.y1,
        innerBgX,
        TEXT_INK,
        2,
      );
      const buttons = pieces.map((cluster) =>
        inkBoxOf(img, cluster, social.y0, social.y1, innerBgX, TEXT_INK),
      );
      if (buttons.length >= 2) {
        num(out, 'author.social.btn.w', widthOf(buttons[0]!));
        num(out, 'author.social.btn.h', buttons[0]!.y1 - buttons[0]!.y0);
        num(out, 'author.social.gap', buttons[1]!.x0 - buttons[0]!.x1);
        num(
          out,
          'author.social.center',
          mid(buttons[0]!.x0, buttons[buttons.length - 1]!.x1) - boxCenter,
        );
        col(
          out,
          'author.social.btn.bg',
          at(img, buttons[0]!.x0 + 2, Math.round(mid(social.y0, social.y1))),
        );
      }
      num(out, 'author.social.count', pieces.length);
      num(out, 'author.gap.bioToSocial', social.y0 - bioLast.y1);
      num(out, 'author.gap.socialToBottom', box.y1 - social.y1);
    }
    return out;
  };

  // ---- 실행 ----
  const [refImage, implImage] = await Promise.all([
    loadImage(input.refB64),
    loadImage(input.implB64),
  ]);
  const refCanvas = canvasOf(refImage.naturalWidth, refImage.naturalHeight);
  refCanvas.ctx.drawImage(refImage, 0, 0);
  const refImg = readImg(refCanvas.ctx, refImage.naturalWidth, refImage.naturalHeight);

  const scale = input.targetWidth / input.implWidth;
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

  const measure = (img: Img) =>
    input.kind === 'home'
      ? measureHome(img)
      : input.kind === 'experience'
        ? measureExperience(img)
        : measureAuthor(img);
  return {
    ref: measure(refImg),
    impl: measure(implImg),
    refImageB64: pngB64(refCanvas.canvas),
    implReducedB64: pngB64(reduced.canvas),
  };
}
