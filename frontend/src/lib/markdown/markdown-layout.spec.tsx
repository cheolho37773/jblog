import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';

/**
 * M3-11b ① 선작성: Markdown 확장 문법(이미지 폭·정렬, 갤러리)의 렌더 결과 (지시서 동작 규약 1~8).
 * `renderMarkdown` 결과 DOM만 본다(플러그인 내부 함수는 보지 않는다). 구현 전에는 새 클래스가 없어 단정이 실패한다.
 * 배치 표시가 없는 이미지·캡션 figure의 기존 출력은 markdown.spec.tsx가 지킨다. 여기서는 같은 원문 옆에 새 문법을
 * 두어도 바뀌지 않는지만 한 번 더 본다.
 */

interface MarkdownModule {
  renderMarkdown: (md: string, options?: { siteOrigin?: string }) => Promise<ReactNode>;
}

const MODULE_PATH = './index';
const loadModule = () => import(/* @vite-ignore */ MODULE_PATH) as Promise<MarkdownModule>;

async function renderMd(md: string) {
  const { renderMarkdown } = await loadModule();
  const node = await renderMarkdown(md);
  return render(<div data-testid="root">{node}</div>);
}

const WIDTH_CLASSES = ['md-w-25', 'md-w-33', 'md-w-50', 'md-w-75', 'md-w-100'];
const ALIGN_CLASSES = ['md-align-left', 'md-align-center', 'md-align-right'];
const ALLOWED_FIGURE_CLASSES = ['md-figure', ...WIDTH_CLASSES, ...ALIGN_CLASSES];

const img = (alt: string, caption?: string) =>
  caption === undefined
    ? `![${alt}](/uploads/${alt}.png)`
    : `![${alt}](/uploads/${alt}.png "${caption}")`;

const classesOf = (element: Element | null) => [...(element?.classList ?? [])].sort();
const sorted = (...names: string[]) => [...names].sort();

/** alt로 이미지를 감싼 figure를 찾는다. */
const figureOf = (container: HTMLElement, alt: string) =>
  container.querySelector(`figure:has(img[alt="${alt}"])`);

const bodyText = (container: HTMLElement) => container.textContent ?? '';

describe('배치 표시: 폭·정렬 (규약 1~4)', () => {
  it.each(['25%', '33%', '50%', '75%', '100%'])(
    'width=%s 는 figure.md-figure.md-w-<폭>.md-align-center 안에 img를 둔다(정렬 기본 center)',
    async (width) => {
      const { container } = await renderMd(`${img('a')}{width=${width}}`);

      const figure = figureOf(container, 'a');
      expect(figure, 'figure').not.toBeNull();
      expect(classesOf(figure)).toEqual(
        sorted('md-figure', `md-w-${width.replace('%', '')}`, 'md-align-center'),
      );
      expect(figure?.querySelector('img')).toHaveAttribute('src', '/uploads/a.png');
      expect(figure?.querySelector('figcaption')).toBeNull();
      expect(bodyText(container)).not.toContain('{');
    },
  );

  it.each(['left', 'center', 'right'])(
    'align=%s 만 쓰면 폭은 100%이고 정렬 클래스가 붙는다',
    async (align) => {
      const { container } = await renderMd(`${img('a')}{align=${align}}`);

      expect(classesOf(figureOf(container, 'a'))).toEqual(
        sorted('md-figure', 'md-w-100', `md-align-${align}`),
      );
      expect(bodyText(container)).not.toContain('{');
    },
  );

  it('width와 align을 함께 쓰면 둘 다 반영된다(순서 무관, 공백 여러 개 허용)', async () => {
    const first = await renderMd(`${img('a')}{width=33% align=left}`);
    expect(classesOf(figureOf(first.container, 'a'))).toEqual(
      sorted('md-figure', 'md-w-33', 'md-align-left'),
    );
    first.unmount();

    const second = await renderMd(`${img('b')}{align=right   width=75%}`);
    expect(classesOf(figureOf(second.container, 'b'))).toEqual(
      sorted('md-figure', 'md-w-75', 'md-align-right'),
    );
  });

  it('같은 키가 두 번 나오면 마지막 값을 쓴다', async () => {
    const { container } = await renderMd(`${img('a')}{width=25% align=left width=75%}`);

    expect(classesOf(figureOf(container, 'a'))).toEqual(
      sorted('md-figure', 'md-w-75', 'md-align-left'),
    );
  });

  it('캡션이 있는 이미지는 figure 안에 img와 figcaption을 둔다', async () => {
    const { container } = await renderMd(`${img('a', '그림 1. 캡션')}{width=50% align=right}`);

    const figure = figureOf(container, 'a');
    expect(classesOf(figure)).toEqual(sorted('md-figure', 'md-w-50', 'md-align-right'));
    expect(figure?.querySelector('figcaption')).toHaveTextContent('그림 1. 캡션');
    // 캡션은 화면에 보이므로 img의 title 속성(툴팁·중복 낭독)은 지금처럼 없다.
    expect(figure?.querySelector('img')).not.toHaveAttribute('title');
  });

  it('이미지만 감싼 링크도 figure 안에서 링크를 유지한다', async () => {
    const { container } = await renderMd(`[${img('a')}{width=50%}](https://example.com)`);

    const figure = figureOf(container, 'a');
    expect(classesOf(figure)).toEqual(sorted('md-figure', 'md-w-50', 'md-align-center'));
    expect(figure?.querySelector('a[href="https://example.com"] img[alt="a"]')).not.toBeNull();
    expect(bodyText(container)).not.toContain('{');
  });

  it('각각 따로 있는 문단의 이미지는 각자 자기 배치를 갖는다', async () => {
    const { container } = await renderMd(
      `${img('a')}{width=25% align=left}\n\n${img('b')}{width=75% align=right}`,
    );

    expect(classesOf(figureOf(container, 'a'))).toEqual(
      sorted('md-figure', 'md-w-25', 'md-align-left'),
    );
    expect(classesOf(figureOf(container, 'b'))).toEqual(
      sorted('md-figure', 'md-w-75', 'md-align-right'),
    );
  });

  it('목록 항목 안에서 그 이미지만 있는 문단에도 적용되고 figure는 p 안에 들어가지 않는다', async () => {
    const { container } = await renderMd(`- ${img('a')}{width=50%}\n`);

    expect(container.querySelector('li figure.md-figure.md-w-50')).not.toBeNull();
    expect(container.querySelectorAll('p figure')).toHaveLength(0);
  });

  it('figure의 이미지는 지연 로딩·비동기 디코딩을 유지한다', async () => {
    const { container } = await renderMd(`${img('a')}{width=50%}`);

    const image = figureOf(container, 'a')?.querySelector('img');
    expect(image).toHaveAttribute('loading', 'lazy');
    expect(image).toHaveAttribute('decoding', 'async');
  });
});

describe('배치 표시: 허용 목록 밖 값은 무시하고 표시는 지운다 (규약 2)', () => {
  it.each([
    ['width=40% align=left', ['md-figure', 'md-w-100', 'md-align-left']],
    ['width=50% align=justify', ['md-figure', 'md-w-50', 'md-align-center']],
    ['width=50% float=left', ['md-figure', 'md-w-50', 'md-align-center']],
    ['width=50% height=30%', ['md-figure', 'md-w-50', 'md-align-center']],
  ])('{%s}', async (inside, expected) => {
    const { container } = await renderMd(`${img('a')}{${inside}}`);

    expect(classesOf(figureOf(container, 'a'))).toEqual(sorted(...expected));
    expect(bodyText(container)).not.toContain('{');
    expect(bodyText(container)).not.toContain('float');
    expect(bodyText(container)).not.toContain('justify');
  });

  it.each(['width=40%', 'align=justify', 'float=left', 'width=100px', 'width=40% float=left'])(
    '{%s} 처럼 허용 값이 하나도 없으면 표시만 지우고 표시 없는 이미지와 같게 출력한다(판정 1)',
    async (inside) => {
      const { container } = await renderMd(`앞 문단\n\n${img('a')}{${inside}}\n\n뒤 문단`);

      expect(bodyText(container)).not.toContain('{');
      expect(container.querySelector('figure')).toBeNull();
      expect(container.querySelector('p img[alt="a"]')).not.toBeNull();
      expect(container.querySelector('[class*="md-"]')).toBeNull();
    },
  );

  it('허용 값이 없는 표시가 캡션 이미지에 붙으면 기존 캡션 figure(md-* 클래스 없음)다(판정 1)', async () => {
    const { container } = await renderMd(`${img('a', '캡션')}{width=40%}`);

    const figure = figureOf(container, 'a');
    expect(figure).not.toBeNull();
    expect(figure?.getAttribute('class') ?? '').toBe('');
    expect(figure?.querySelector('figcaption')).toHaveTextContent('캡션');
    expect(bodyText(container)).not.toContain('{');
  });
});

describe('배치 표시가 아닌 {…}는 글자 그대로 남는다 (규약 1)', () => {
  it.each([
    ['{}'],
    ['{ }'],
    ['{width}'],
    ['{width=}'],
    ['{Width=50%}'],
    ['{width=50%'],
    ['{w1dth=50%}'],
  ])('이미지 바로 뒤 %s', async (literal) => {
    const { container } = await renderMd(`${img('a')}${literal}`);

    expect(bodyText(container)).toContain(literal);
    expect(container.querySelector('figure.md-figure')).toBeNull();
    expect(container.querySelector('img[alt="a"]')).not.toBeNull();
  });

  it('링크 바깥 {…}는 이미지 `)` 바로 뒤가 아니므로 표시가 아니고 글자로 남는다(판정 2)', async () => {
    const { container } = await renderMd(`[${img('a')}](https://example.com){width=50%}`);

    expect(bodyText(container)).toContain('{width=50%}');
    expect(container.querySelector('figure.md-figure')).toBeNull();
    expect(container.querySelector('a[href="https://example.com"] img[alt="a"]')).not.toBeNull();
  });

  it('이미지 뒤에 공백이 있으면 표시가 아니다', async () => {
    const { container } = await renderMd(`${img('a')} {width=50%}`);

    expect(bodyText(container)).toContain('{width=50%}');
    expect(container.querySelector('figure.md-figure')).toBeNull();
  });

  it('줄바꿈으로 끊기면 표시가 아니다', async () => {
    const { container } = await renderMd(`${img('a')}\n{width=50%}`);

    expect(bodyText(container)).toContain('{width=50%}');
    expect(container.querySelector('figure.md-figure')).toBeNull();
  });

  it('{ … }가 줄 안에서 닫히지 않으면 표시가 아니다', async () => {
    const { container } = await renderMd(`${img('a')}{width=50%\n}`);

    expect(bodyText(container)).toContain('{width=50%');
    expect(container.querySelector('figure.md-figure')).toBeNull();
  });

  it('이미지와 상관없는 {…} 글은 지금처럼 남는다', async () => {
    const { container } = await renderMd('설정은 {width=50%} 처럼 씁니다.');

    expect(bodyText(container)).toContain('설정은 {width=50%} 처럼 씁니다.');
  });
});

describe('적용 위치: 이미지 하나만 있는 문단에서만 (규약 3)', () => {
  it('글자와 섞인 이미지는 표시만 지우고 적용하지 않는다', async () => {
    const { container } = await renderMd(`앞 글자 ${img('a')}{width=50% align=left} 뒤 글자`);

    expect(container.querySelector('figure')).toBeNull();
    expect(container.querySelector('p img[alt="a"]')).not.toBeNull();
    expect(bodyText(container)).toContain('앞 글자');
    expect(bodyText(container)).toContain('뒤 글자');
    expect(bodyText(container)).not.toContain('{');
  });

  it('한 문단에 이미지가 둘이면 둘 다 적용하지 않고 표시만 지운다', async () => {
    const { container } = await renderMd(`${img('a')}{width=50%} ${img('b')}{width=25%}`);

    expect(container.querySelector('figure.md-figure')).toBeNull();
    expect(container.querySelectorAll('img')).toHaveLength(2);
    expect(bodyText(container)).not.toContain('{');
  });

  it('표 셀 안 이미지는 표시만 지우고 적용하지 않는다', async () => {
    const { container } = await renderMd(`| 열 |\n| --- |\n| ${img('a')}{width=50%} |\n`);

    expect(container.querySelector('figure.md-figure')).toBeNull();
    expect(container.querySelector('td img[alt="a"]')).not.toBeNull();
    expect(bodyText(container)).not.toContain('{');
  });

  it('헤딩 안 이미지는 표시만 지우고 적용하지 않는다', async () => {
    const { container } = await renderMd(`## 제목 ${img('a')}{width=50%}`);

    expect(container.querySelector('figure.md-figure')).toBeNull();
    expect(container.querySelector('h2 img[alt="a"]')).not.toBeNull();
    expect(bodyText(container)).not.toContain('{');
  });

  it('코드 블록·인라인 코드 안의 표시는 그대로 글자다', async () => {
    const { container } = await renderMd(
      `\`\`\`\n${img('a')}{width=50%}\n\`\`\`\n\n인라인 \`${img('b')}{width=25%}\``,
    );

    expect(container.querySelector('figure.md-figure')).toBeNull();
    expect(container.querySelector('img')).toBeNull();
    expect(bodyText(container)).toContain('{width=50%}');
    expect(bodyText(container)).toContain('{width=25%}');
  });
});

describe('갤러리 (규약 6·8)', () => {
  const gallery = (...lines: string[]) => [':::gallery', ...lines, ':::'].join('\n');

  it('이미지 2장은 .md-gallery.md-gallery-2 안의 .md-gallery-item figure 2개다', async () => {
    const { container } = await renderMd(gallery(img('a'), img('b')));

    const root = container.querySelector('div.md-gallery');
    expect(classesOf(root)).toEqual(sorted('md-gallery', 'md-gallery-2'));
    const items = root?.querySelectorAll(':scope > figure.md-gallery-item') ?? [];
    expect(items).toHaveLength(2);
    expect(items[0]?.querySelector('img')).toHaveAttribute('alt', 'a');
    expect(items[1]?.querySelector('img')).toHaveAttribute('alt', 'b');
    expect(classesOf(items[0] ?? null)).toEqual(['md-gallery-item']);
    expect(bodyText(container)).not.toContain(':::');
  });

  it('이미지 3장은 .md-gallery-3이고, 빈 줄·앞뒤 공백·캡션·링크 감싸기를 허용한다', async () => {
    const md = [
      '  :::gallery  ',
      img('a', '첫째 캡션'),
      '',
      img('b'),
      '',
      `[${img('c')}](https://example.com)`,
      '  :::  ',
    ].join('\n');
    const { container } = await renderMd(md);

    const root = container.querySelector('div.md-gallery');
    expect(classesOf(root)).toEqual(sorted('md-gallery', 'md-gallery-3'));
    const items = root?.querySelectorAll(':scope > figure.md-gallery-item') ?? [];
    expect(items).toHaveLength(3);
    expect(items[0]?.querySelector('figcaption')).toHaveTextContent('첫째 캡션');
    expect(items[1]?.querySelector('figcaption')).toBeNull();
    expect(items[2]?.querySelector('a[href="https://example.com"] img[alt="c"]')).not.toBeNull();
    expect(bodyText(container)).not.toContain(':::');
  });

  it('갤러리 안 이미지 뒤 배치 표시는 지우고 적용하지 않는다(폭은 갤러리가 정한다)', async () => {
    const { container } = await renderMd(
      gallery(`${img('a')}{width=25% align=left}`, `${img('b')}{width=75%}`),
    );

    expect(container.querySelector('div.md-gallery-2')).not.toBeNull();
    expect(container.querySelector('figure.md-figure')).toBeNull();
    for (const name of [...WIDTH_CLASSES, ...ALIGN_CLASSES]) {
      expect(container.querySelector(`.${name}`), name).toBeNull();
    }
    expect(bodyText(container)).not.toContain('{');
  });

  it('앞뒤 문단과 섞이지 않고 블록으로 놓인다', async () => {
    const { container } = await renderMd(`앞 문단\n\n${gallery(img('a'), img('b'))}\n\n뒤 문단`);

    const root = container.querySelector('div.md-gallery');
    expect(root?.previousElementSibling).toHaveTextContent('앞 문단');
    expect(root?.previousElementSibling?.tagName).toBe('P');
    expect(root?.nextElementSibling).toHaveTextContent('뒤 문단');
    expect(root?.nextElementSibling?.tagName).toBe('P');
    expect(container.querySelectorAll('p figure, p div.md-gallery')).toHaveLength(0);
  });

  it('갤러리 안 이미지도 지연 로딩이다', async () => {
    const { container } = await renderMd(gallery(img('a'), img('b')));

    const images = container.querySelectorAll('.md-gallery img');
    expect(images).toHaveLength(2);
    for (const image of images) {
      expect(image).toHaveAttribute('loading', 'lazy');
    }
  });
});

describe('갤러리 실패: 바꾸지 않고 적은 그대로 일반 Markdown으로 (규약 7)', () => {
  const expectPlain = (container: HTMLElement, markers: string[]) => {
    expect(container.querySelector('.md-gallery'), '갤러리 div').toBeNull();
    expect(container.querySelector('.md-gallery-item'), '갤러리 항목').toBeNull();
    for (const marker of markers) expect(bodyText(container)).toContain(marker);
  };

  it('닫는 :::가 없으면 갤러리가 아니다', async () => {
    const { container } = await renderMd(`:::gallery\n${img('a')}\n${img('b')}\n`);

    expectPlain(container, [':::gallery']);
    expect(container.querySelectorAll('img')).toHaveLength(2);
  });

  it('이미지가 1장이면 갤러리가 아니다', async () => {
    const { container } = await renderMd(`:::gallery\n${img('a')}\n:::`);

    expectPlain(container, [':::gallery']);
    expect(bodyText(container)).toMatch(/:::gallery[\s\S]*:::$/);
    expect(container.querySelectorAll('img')).toHaveLength(1);
  });

  it('이미지가 4장 이상이면 갤러리가 아니다', async () => {
    const { container } = await renderMd(
      `:::gallery\n${img('a')}\n${img('b')}\n${img('c')}\n${img('d')}\n:::`,
    );

    expectPlain(container, [':::gallery']);
    expect(container.querySelectorAll('img')).toHaveLength(4);
  });

  it('이미지가 아닌 글자가 섞이면 갤러리가 아니다', async () => {
    const { container } = await renderMd(`:::gallery\n${img('a')}\n사이 글자\n${img('b')}\n:::`);

    expectPlain(container, [':::gallery', '사이 글자']);
  });

  it('목록·코드가 섞이면 갤러리가 아니다', async () => {
    const withList = await renderMd(`:::gallery\n${img('a')}\n\n- 항목\n\n${img('b')}\n:::`);
    expectPlain(withList.container, [':::gallery']);
    expect(withList.container.querySelector('li')).toHaveTextContent('항목');
    withList.unmount();

    const withCode = await renderMd(
      `:::gallery\n${img('a')}\n\n\`\`\`\ncode\n\`\`\`\n\n${img('b')}\n:::`,
    );
    expectPlain(withCode.container, [':::gallery']);
    expect(withCode.container.querySelector('pre')).not.toBeNull();
  });

  it('한 줄 전체가 :::gallery가 아니면 시작 줄이 아니다', async () => {
    const { container } = await renderMd(`:::gallery 설명\n${img('a')}\n${img('b')}\n:::`);

    expectPlain(container, [':::gallery 설명']);
  });

  it('목록 안 갤러리는 바꾸지 않는다', async () => {
    const { container } = await renderMd(`- :::gallery\n  ${img('a')}\n  ${img('b')}\n  :::\n`);

    expectPlain(container, [':::gallery']);
    expect(container.querySelector('li')).not.toBeNull();
  });

  it('인용 안 갤러리는 바꾸지 않는다', async () => {
    const { container } = await renderMd(`> :::gallery\n> ${img('a')}\n> ${img('b')}\n> :::\n`);

    expectPlain(container, [':::gallery']);
    expect(container.querySelector('blockquote')).not.toBeNull();
  });

  it('콜아웃 안 갤러리는 바꾸지 않는다', async () => {
    const { container } = await renderMd(
      `> [!NOTE]\n> :::gallery\n> ${img('a')}\n> ${img('b')}\n> :::\n`,
    );

    expectPlain(container, [':::gallery']);
    expect(container.querySelector('aside[role="note"]')).not.toBeNull();
  });

  it('코드 블록 안의 갤러리 문법은 코드 글자 그대로다', async () => {
    const { container } = await renderMd(
      `\`\`\`md\n:::gallery\n${img('a')}\n${img('b')}\n:::\n\`\`\``,
    );

    expectPlain(container, [':::gallery']);
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('pre')).not.toBeNull();
  });

  it('문장 중간의 :::는 글자 그대로다', async () => {
    const { container } = await renderMd('값 a ::: 값 b');

    expect(bodyText(container)).toContain('값 a ::: 값 b');
  });
});

describe('sanitize: 원문이 다른 클래스·속성을 만들 수 없다 (규약 4)', () => {
  const allowedTokens = [
    ...ALLOWED_FIGURE_CLASSES,
    'md-gallery',
    'md-gallery-2',
    'md-gallery-3',
    'md-gallery-item',
  ];

  it('raw HTML로 쓴 md-* 클래스·임의 클래스·스크립트는 렌더되지 않는다', async () => {
    const md = [
      '<figure class="md-figure md-w-50 evil"><img class="evil" src="/uploads/x.png" onerror="window.hacked = 1"></figure>',
      '',
      '<div class="md-gallery md-gallery-2 evil"><script>window.hacked = 1</script></div>',
      '',
      '본문 문단',
    ].join('\n');
    const { container } = await renderMd(md);

    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('.md-figure, .md-gallery, .evil')).toBeNull();
    expect(container.querySelector('[onerror]')).toBeNull();
    expect(bodyText(container)).toContain('본문 문단');
  });

  it('새 문법이 만든 요소의 클래스는 허용 목록 안에서만 나온다', async () => {
    const md = [
      `${img('a')}{width=50% align=left class=evil style=red}`,
      '',
      `${img('b', '캡션')}{width=75%}`,
      '',
      `:::gallery\n${img('c')}{width=25%}\n${img('d')}\n:::`,
    ].join('\n');
    const { container } = await renderMd(md);

    for (const element of container.querySelectorAll('[class]')) {
      for (const name of element.classList) expect(allowedTokens, name).toContain(name);
    }
    expect(container.querySelector('[style]')).toBeNull();
    expect(container.querySelector('.evil')).toBeNull();
    expect(bodyText(container)).not.toContain('evil');
    expect(bodyText(container)).not.toContain('style=red');
    expect(classesOf(figureOf(container, 'a'))).toEqual(
      sorted('md-figure', 'md-w-50', 'md-align-left'),
    );
    // img에는 클래스·style을 붙이지 않는다. 배치는 figure가 정한다.
    for (const image of container.querySelectorAll('figure img')) {
      expect(image).not.toHaveAttribute('class');
      expect(image).not.toHaveAttribute('style');
    }
  });

  it('문법 밖 값(style=color:red)은 글자 그대로 남고 클래스·style 주입은 없다', async () => {
    const { container } = await renderMd(`${img('a')}{width=50% style=color:red}`);

    expect(bodyText(container)).toContain('{width=50% style=color:red}');
    expect(container.querySelector('[style]')).toBeNull();
    expect(container.querySelector('[class*="md-"]')).toBeNull();
  });
});

describe('회귀: 새 문법 옆에서도 기존 출력은 그대로다', () => {
  it('배치 표시 없는 이미지는 figure 없이 img만, 캡션 이미지는 클래스 없는 figure다', async () => {
    const { container } = await renderMd(
      `${img('plain')}\n\n${img('cap', '캡션')}\n\n${img('laid')}{width=50%}`,
    );

    expect(container.querySelector('figure:has(img[alt="plain"])')).toBeNull();
    expect(container.querySelector('p img[alt="plain"]')).not.toBeNull();
    const captioned = figureOf(container, 'cap');
    expect(captioned).not.toBeNull();
    expect(captioned?.getAttribute('class') ?? '').toBe('');
    expect(captioned?.querySelector('figcaption')).toHaveTextContent('캡션');
    expect(figureOf(container, 'laid')).toHaveClass('md-figure');
  });

  it('콜아웃·코드 블록·표는 새 문법과 한 문서에 있어도 그대로 렌더된다', async () => {
    const md = [
      `${img('a')}{width=50%}`,
      '',
      '> [!TIP]\n> 콜아웃 내용',
      '',
      '```ts\nconst x = 1;\n```',
      '',
      '| 이름 | 값 |\n| --- | --- |\n| a | 1 |',
    ].join('\n');
    const { container } = await renderMd(md);

    expect(container.querySelector('aside[role="note"]')).toHaveTextContent('콜아웃 내용');
    expect(container.querySelector('pre code')).toHaveTextContent('const x = 1;');
    expect(container.querySelectorAll('table tbody tr')).toHaveLength(1);
  });
});

describe('Codex r1 재현: 값 안의 =, 이스케이프한 {, 갤러리 경계 (판정 2·3·4)', () => {
  // r3 판정 1로 기대 변경: 값에 =가 더 있으면 표시 문법 밖이라 원문 글자 그대로 남는다.
  it.each(['width=50%=garbage', 'align=left=x'])(
    '값 안에 = 가 더 있는 {%s} 는 배치 표시가 아니므로 글자 그대로 남고 기본 이미지로 둔다(r3 판정 1)',
    async (inside) => {
      const { container } = await renderMd(`앞 문단\n\n${img('a')}{${inside}}\n\n뒤 문단`);

      expect(bodyText(container)).toContain(`{${inside}}`);
      expect(container.querySelector('figure')).toBeNull();
      expect(container.querySelector('p img[alt="a"]')).not.toBeNull();
      expect(container.querySelector('[class*="md-"]')).toBeNull();
    },
  );

  // r3 판정 1로 기대 변경: 한 쌍이라도 문법 밖이면 표시 전체가 글자이므로 다른 쌍도 적용하지 않는다.
  it('값 안 = 가 있는 쌍이 있으면 표시 전체가 글자로 남고 다른 쌍의 값도 적용하지 않는다(r3 판정 1)', async () => {
    const { container } = await renderMd(`${img('a')}{width=50%=garbage align=left}`);

    expect(bodyText(container)).toContain('{width=50%=garbage align=left}');
    expect(container.querySelector('figure')).toBeNull();
    expect(container.querySelector('[class*="md-"]')).toBeNull();
  });

  it('갤러리 앞뒤에 빈 줄 없이 문장이 붙어도 갤러리가 되고 앞뒤 문장은 각각 문단으로 남는다(판정 3)', async () => {
    const md = `앞 문장\n:::gallery\n${img('a')}\n${img('b')}\n:::\n뒤 문장`;
    const { container } = await renderMd(md);

    const root = container.querySelector('div.md-gallery');
    expect(classesOf(root)).toEqual(sorted('md-gallery', 'md-gallery-2'));
    expect(root?.querySelectorAll('figure.md-gallery-item')).toHaveLength(2);
    const paragraphs = [...container.querySelectorAll(':scope > div > p')].map(
      (p) => p.textContent,
    );
    expect(paragraphs).toEqual(['앞 문장', '뒤 문장']);
    expect(bodyText(container)).not.toContain(':::');
  });

  it('갤러리 뒤에만 문장이 붙어도 갤러리가 되고 뒤 문장은 문단으로 남는다(판정 3)', async () => {
    const { container } = await renderMd(`:::gallery\n${img('a')}\n${img('b')}\n:::\n뒤 문장`);

    expect(container.querySelector('div.md-gallery')).not.toBeNull();
    expect(container.querySelector('p')).toHaveTextContent('뒤 문장');
    expect(bodyText(container)).not.toContain(':::');
  });

  it('갤러리 앞에만 문장이 붙어도 갤러리가 되고 앞 문장은 문단으로 남는다(판정 3)', async () => {
    const { container } = await renderMd(`앞 문장\n:::gallery\n${img('a')}\n${img('b')}\n:::`);

    expect(container.querySelector('div.md-gallery')).not.toBeNull();
    expect(container.querySelector('p')).toHaveTextContent('앞 문장');
    expect(bodyText(container)).not.toContain(':::');
  });

  it('앞뒤 문장이 붙어 있어도 갤러리가 성립하지 않으면 그 문단 전체를 원문 그대로 둔다(판정 3)', async () => {
    const { container } = await renderMd(`앞 문장\n:::gallery\n${img('a')}\n:::\n뒤 문장`);

    expect(container.querySelector('.md-gallery')).toBeNull();
    expect(bodyText(container)).toContain(':::gallery');
    expect(bodyText(container)).toContain('앞 문장');
    expect(bodyText(container)).toContain('뒤 문장');
    expect(container.querySelectorAll('img')).toHaveLength(1);
  });

  it('이스케이프한 \\{width=50%} 는 배치 표시가 아니라 글자로 남는다(판정 4)', async () => {
    const { container } = await renderMd(`${img('a')}\\{width=50%}`);

    expect(container.querySelector('figure')).toBeNull();
    expect(container.querySelector('[class*="md-"]')).toBeNull();
    expect(container.querySelector('p img[alt="a"]')).not.toBeNull();
    expect(bodyText(container)).toContain('{width=50%}');
  });
});

describe('Codex r1 재현: 탭 구분자 (판정 6)', () => {
  it('키·값 쌍을 탭으로 구분해도 둘 다 반영된다(렌더러는 이미 통과할 수 있는 회귀)', async () => {
    const { container } = await renderMd(`${img('a')}{width=50%\talign=left}`);

    expect(classesOf(figureOf(container, 'a'))).toEqual(
      sorted('md-figure', 'md-w-50', 'md-align-left'),
    );
    expect(bodyText(container)).not.toContain('{');
  });
});

// Codex r1 수정 검증: 갤러리가 성립한 문단의 앞뒤 내용은 갤러리가 없을 때와 같은 인라인 노드로 남는다.
describe('Codex r1 검증: 갤러리 앞뒤 인라인 노드 보존', () => {
  const GALLERY = `:::gallery\n${img('a')}\n${img('b')}\n:::`;

  /** 갤러리 없이 같은 앞/뒤 내용만 렌더한 문단의 innerHTML. */
  async function plainParagraphHtml(inline: string) {
    const { container } = await renderMd(inline);
    return container.querySelector('p')?.innerHTML;
  }

  it.each([
    ['강제 줄바꿈(공백 두 칸)', '첫 줄  \n둘째 줄'],
    ['강제 줄바꿈(백슬래시)', '첫 줄\\\n둘째 줄'],
    ['강조', '앞 *기울임* 과 **굵게**'],
    ['링크', '[링크](https://example.com) 글'],
    ['인라인 코드', '`code` 와 일반 글'],
  ])('앞 내용이 %s 를 포함해도 갤러리 없을 때와 같은 HTML이다', async (_name, inline) => {
    const expected = await plainParagraphHtml(inline);
    const { container } = await renderMd(`${inline}\n${GALLERY}`);

    expect(container.querySelector('div.md-gallery')).not.toBeNull();
    const first = container.querySelector('p');
    expect(first?.innerHTML).toBe(expected);
  });

  it.each([
    ['강제 줄바꿈(공백 두 칸)', '첫 줄  \n둘째 줄'],
    ['강제 줄바꿈(백슬래시)', '첫 줄\\\n둘째 줄'],
    ['강조', '뒤 *기울임* 과 **굵게**'],
    ['링크', '[링크](https://example.com) 글'],
    ['인라인 코드', '`code` 와 일반 글'],
  ])('뒤 내용이 %s 를 포함해도 갤러리 없을 때와 같은 HTML이다', async (_name, inline) => {
    const expected = await plainParagraphHtml(inline);
    const { container } = await renderMd(`${GALLERY}\n${inline}`);

    expect(container.querySelector('div.md-gallery')).not.toBeNull();
    const paragraphs = container.querySelectorAll('p');
    expect(paragraphs[paragraphs.length - 1]?.innerHTML).toBe(expected);
    expect(bodyText(container)).not.toContain(':::');
  });

  it('앞뒤 모두 서식이 있어도 각각 같은 HTML이다', async () => {
    const before = '앞 **굵게**  \n[링크](https://example.com)';
    const after = '`code` *뒤*\\\n끝';
    const { container } = await renderMd(`${before}\n${GALLERY}\n${after}`);

    const paragraphs = [...container.querySelectorAll(':scope > div > p')];
    expect(paragraphs).toHaveLength(2);
    expect(paragraphs[0]?.innerHTML).toBe(await plainParagraphHtml(before));
    expect(paragraphs[1]?.innerHTML).toBe(await plainParagraphHtml(after));
  });
});

// Codex r2 재현 (오케스트레이터 판정 3·4): 값과 갤러리 표시 줄은 디코딩된 텍스트가 아니라 원문으로 판정한다.
// r3 판정 1로 기대 변경: 값에 \·&가 있으면 배치 표시가 아니라 원문 글자 그대로 남는다(이전 기대: 표시만 지움).
describe('Codex r2 재현: 배치 값은 원문 기준 (판정 3, r3 판정 1로 기대 변경)', () => {
  it.each([
    ['이스케이프한 \\%', '{width=50\\%}', '{width=50%}'],
    ['문자 참조 &#37;', '{width=50&#37;}', '{width=50%}'],
  ])(
    '%s 가 든 값은 배치 표시가 아니므로 폭이 적용되지 않고 글자가 남는다',
    async (_name, marker, shown) => {
      const { container } = await renderMd(`${img('a')}${marker}`);

      expect(container.querySelector('[class*="md-"]')).toBeNull();
      expect(bodyText(container)).toContain(shown);
    },
  );
});

describe('Codex r2 재현: 이스케이프한 갤러리 표시 줄은 갤러리가 아니다 (판정 4)', () => {
  it('끝 줄을 \\::: 로 쓰면 갤러리로 변환하지 않는다', async () => {
    const { container } = await renderMd(`:::gallery\n${img('a')}\n${img('b')}\n\\:::`);

    expect(container.querySelector('.md-gallery')).toBeNull();
  });

  it('시작 줄을 \\:::gallery 로 쓰면 갤러리로 변환하지 않는다', async () => {
    const { container } = await renderMd(`\\:::gallery\n${img('a')}\n${img('b')}\n:::`);

    expect(container.querySelector('.md-gallery')).toBeNull();
  });

  it('정상 갤러리는 여전히 변환된다(회귀 보호)', async () => {
    const { container } = await renderMd(`:::gallery\n${img('a')}\n${img('b')}\n:::`);

    expect(container.querySelector('.md-gallery')).not.toBeNull();
  });
});

describe('Codex r3 재현: 엄격한 표시 문법 (판정 1)', () => {
  it.each([
    ['&', '{width=50% foo=a&b}', '{width=50% foo=a&b}'],
    ['이스케이프한 \\%', '{width=50\\% align=left}', '{width=50% align=left}'],
  ])(
    '값에 %s 가 있으면 배치 표시가 아니므로 글자가 남고 배치 클래스가 없다',
    async (_name, marker, shown) => {
      const { container } = await renderMd(`${img('a')}${marker}`);

      expect(container.querySelector('figure')).toBeNull();
      expect(container.querySelector('[class*="md-"]')).toBeNull();
      expect(bodyText(container)).toContain(shown);
    },
  );
});

describe('Codex r3 회귀 보호: 서식 기호가 든 값', () => {
  it('값에 * 가 있으면 글자가 남고 배치 클래스가 없다(지금도 통과, 수정 뒤 유지)', async () => {
    const { container } = await renderMd(`${img('a')}{width=50% foo=*bar*}`);

    expect(container.querySelector('[class*="md-"]')).toBeNull();
    expect(bodyText(container)).toContain('{width=50% foo=bar}');
  });
});

describe('Codex r3 재현: 중복 키는 마지막 값 기준 (판정 2)', () => {
  it('{width=50% width=40%} 는 마지막 값 40%가 허용 밖이므로 폭을 적용하지 않고 표시는 지운다', async () => {
    const { container } = await renderMd(`앞 문단\n\n${img('a')}{width=50% width=40%}\n\n뒤 문단`);

    expect(container.querySelector('[class*="md-w-"]')).toBeNull();
    expect(container.querySelector('[class*="md-"]')).toBeNull();
    expect(bodyText(container)).not.toContain('{');
  });

  it('{width=40% width=50%} 는 마지막 값 50%를 적용한다(회귀 보호)', async () => {
    const { container } = await renderMd(`${img('a')}{width=40% width=50%}`);

    expect(classesOf(figureOf(container, 'a'))).toEqual(
      sorted('md-figure', 'md-w-50', 'md-align-center'),
    );
  });
});

describe('Codex r3 재현: 문자 참조로 만든 가짜 갤러리 경계 (판정 3)', () => {
  it('시작 줄이 :::gallery&#10; 이면 갤러리가 아니다', async () => {
    const { container } = await renderMd(`:::gallery&#10;${img('a')}\n${img('b')}\n:::`);

    expect(container.querySelector('.md-gallery')).toBeNull();
  });
});

// Codex r4 재현 (오케스트레이터 판정 1·2).
describe('Codex r4 재현: 각주 정의 안은 건드리지 않는다 (판정 1)', () => {
  it('각주 정의 안 이미지의 {width=50%} 는 글자 그대로 남고 배치 클래스가 없다', async () => {
    const { container } = await renderMd(`본문[^a]\n\n[^a]: ${img('b')}{width=50%}`);

    expect(bodyText(container)).toContain('{width=50%}');
    expect(container.querySelector('[class*="md-"]')).toBeNull();
  });

  it('각주 정의 안 :::gallery 줄은 갤러리가 되지 않는다(지금도 통과, 수정 뒤 유지)', async () => {
    const md = `본문[^a]\n\n[^a]: :::gallery\n    ${img('a')}\n    ${img('b')}\n    :::`;
    const { container } = await renderMd(md);

    expect(container.querySelector('.md-gallery')).toBeNull();
  });
});

describe('Codex r4 재현: 갤러리 항목은 원문 한 줄 안에서 완결된다 (판정 2)', () => {
  it.each([
    ['여러 줄 alt', '![a\nb](/uploads/a.png)'],
    ['여러 줄 캡션', '![a](/uploads/a.png "첫 줄\n둘째 줄")'],
    ['여러 줄 링크', '[![a](/uploads/a.png)](https://example.com "첫 줄\n둘째 줄")'],
  ])('%s 항목이 있으면 갤러리가 아니다', async (_name, item) => {
    const { container } = await renderMd(`:::gallery\n${item}\n${img('c')}\n:::`);

    expect(container.querySelector('.md-gallery')).toBeNull();
  });

  it('한 줄짜리 항목 둘은 갤러리가 된다(회귀 보호)', async () => {
    const { container } = await renderMd(`:::gallery\n${img('a')}\n${img('c')}\n:::`);

    expect(container.querySelector('.md-gallery')).not.toBeNull();
  });
});

// Codex r5 재현 (오케스트레이터 판정 1): 줄 끝 백슬래시로 강제 줄바꿈이 된 줄은 갤러리 표시 줄이 아니다.
describe('Codex r5 재현: 줄 끝 백슬래시 갤러리 표시 줄', () => {
  it('시작 줄이 :::gallery\\ 이면 갤러리가 아니다', async () => {
    const { container } = await renderMd(`:::gallery\\\n${img('a')}\n${img('b')}\n:::`);

    expect(container.querySelector('.md-gallery')).toBeNull();
  });

  it('닫는 줄이 :::\\ 이고 다음 줄에 본문이 이어지면 갤러리가 아니다', async () => {
    const { container } = await renderMd(`:::gallery\n${img('a')}\n${img('b')}\n:::\\\n본문`);

    expect(container.querySelector('.md-gallery')).toBeNull();
  });

  it('줄 끝 공백 두 칸이 있는 :::gallery 는 지금처럼 갤러리로 인정한다(회귀 보호)', async () => {
    const { container } = await renderMd(`:::gallery  \n${img('a')}\n${img('b')}\n:::`);

    expect(container.querySelector('.md-gallery')).not.toBeNull();
  });
});

// Codex r5 회귀 보호: 백슬래시 줄바꿈 판정은 여러 줄 alt·인라인 코드에서도 같은 원칙이다.
describe('Codex r5 회귀: 백슬래시 줄바꿈 줄과 갤러리', () => {
  it('여러 줄 alt 이미지 뒤 :::gallery\\ 줄은 갤러리가 아니다', async () => {
    const md = `![첫\n둘](/uploads/a.png)\n:::gallery\\\n${img('b')}\n${img('c')}\n:::`;
    const { container } = await renderMd(md);

    expect(container.querySelector('.md-gallery')).toBeNull();
  });

  it('인라인 코드 안의 :::gallery\\ 줄은 코드 그대로 남는다', async () => {
    const { container } = await renderMd('앞 `a\n:::gallery\\\nb` 뒤');

    expect(container.querySelector('code')?.textContent).toBe('a :::gallery\\ b');
    expect(container.querySelector('.md-gallery')).toBeNull();
  });
});
