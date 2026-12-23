import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';

/**
 * FIX-218 ① 재현 테스트: 문단 안 Enter 한 번을 `<br>`로 그린다 (지시서 동작 규약 1~6).
 * 규약 1·4는 수정 전에 실패해야 하고, 규약 2·3·5·6은 수정 전에도 통과해야 한다(회귀 기준).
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

const img = (alt: string) => `![${alt}](/uploads/${alt}.png)`;

describe('줄바꿈 (FIX-218)', () => {
  it('규약 1: 문단 안 줄바꿈 한 번은 한 p 안에서 br로 나뉜다', async () => {
    const { container } = await renderMd('첫 줄\n둘째 줄');

    const paragraphs = container.querySelectorAll('p');
    expect(paragraphs).toHaveLength(1);
    expect(paragraphs[0]?.querySelectorAll('br')).toHaveLength(1);
    // remark-rehype의 break 핸들러는 br 뒤에 "\n" text를 붙인다(hard break와 같은 출력). 화면엔 영향 없어 무시한다
    expect(paragraphs[0]?.innerHTML.replace(/<br>\n/g, '<br>')).toBe('첫 줄<br>둘째 줄');
  });

  it('규약 2: 빈 줄은 문단 두 개이고 br이 없다', async () => {
    const { container } = await renderMd('첫 문단\n\n둘째 문단');

    expect(container.querySelectorAll('p')).toHaveLength(2);
    expect(container.querySelectorAll('br')).toHaveLength(0);
  });

  it('규약 3: 코드 블록 안 줄바꿈은 br이 되지 않고 원문 그대로다', async () => {
    const { container } = await renderMd('```\nline1\nline2\n```');

    const pre = container.querySelector('pre');
    expect(pre).not.toBeNull();
    expect(pre?.querySelectorAll('br')).toHaveLength(0);
    expect(pre?.textContent).toContain('line1\nline2');
  });

  it('규약 4: 목록 항목 안 줄바꿈 한 번도 br이 된다', async () => {
    const { container } = await renderMd('- 가\n  나\n- 다');

    const items = container.querySelectorAll('li');
    expect(items).toHaveLength(2);
    expect(items[0]?.querySelectorAll('br')).toHaveLength(1);
    expect(items[0]?.textContent?.replace(/\s/g, '')).toBe('가나');
  });

  it('규약 4: 인용문 안 줄바꿈 한 번도 br이 된다', async () => {
    const { container } = await renderMd('> 첫 줄\n> 둘째 줄');

    const quote = container.querySelector('blockquote');
    expect(quote?.querySelectorAll('br')).toHaveLength(1);
    expect(quote?.textContent).toContain('첫 줄');
    expect(quote?.textContent).toContain('둘째 줄');
  });

  it('규약 4: 콜아웃은 표시가 본문에 남지 않고, 첫 줄 앞 br 없이 첫 줄과 둘째 줄 사이에만 br이 있다', async () => {
    const { container } = await renderMd('> [!NOTE]\n> 첫 줄\n> 둘째 줄');

    expect(container.textContent).not.toContain('[!NOTE]');
    const brs = container.querySelectorAll('br');
    expect(brs).toHaveLength(1);
    const br = brs[0] as Element;
    expect(br.previousSibling?.textContent).toBe('첫 줄');
    // br 뒤 줄바꿈 text("\n")는 건너뛰고 다음 글자를 본다
    const afterBr = br.nextSibling?.textContent?.trim()
      ? br.nextSibling
      : br.nextSibling?.nextSibling;
    expect(afterBr?.textContent).toBe('둘째 줄');
  });

  it('규약 5: 빈 줄 없이 붙은 갤러리(:::gallery / 이미지 2줄 / :::)는 그대로 갤러리다', async () => {
    const { container } = await renderMd(`:::gallery\n${img('a')}\n${img('b')}\n:::`);

    const root = container.querySelector('div.md-gallery.md-gallery-2');
    expect(root).not.toBeNull();
    expect(root?.querySelectorAll(':scope > figure.md-gallery-item')).toHaveLength(2);
    expect(container.textContent).not.toContain(':::');
    expect(container.querySelectorAll('br')).toHaveLength(0);
  });

  it('규약 5: 이미지 3장 갤러리도 빈 줄 없이 붙어 있어도 갤러리다', async () => {
    const { container } = await renderMd(`:::gallery\n${img('a')}\n${img('b')}\n${img('c')}\n:::`);

    expect(container.querySelector('div.md-gallery.md-gallery-3')).not.toBeNull();
    expect(container.querySelectorAll('.md-gallery-item')).toHaveLength(3);
  });

  it('규약 5: 이미지 배치 표시({width=… align=…})는 그대로 적용된다', async () => {
    const { container } = await renderMd(`${img('a')}{width=50% align=left}`);

    const figure = container.querySelector('figure:has(img[alt="a"])');
    expect(figure?.classList.contains('md-w-50')).toBe(true);
    expect(figure?.classList.contains('md-align-left')).toBe(true);
    expect(container.textContent).not.toContain('{');
  });

  it('규약 5: 성립하지 않는 갤러리(닫는 ::: 없음)는 적은 그대로 두고 줄은 br로 나뉜다', async () => {
    const { container } = await renderMd(`:::gallery\n${img('a')}\n${img('b')}`);

    expect(container.querySelector('.md-gallery')).toBeNull();
    expect(container.textContent).toContain(':::gallery');
    expect(container.querySelectorAll('br').length).toBeGreaterThanOrEqual(1);
  });

  it('규약 6: 줄 끝 공백 두 칸 hard break는 br 하나다', async () => {
    const { container } = await renderMd('첫 줄  \n둘째 줄');

    expect(container.querySelectorAll('br')).toHaveLength(1);
    expect(container.querySelector('p')?.textContent?.replace(/\s/g, '')).toBe('첫줄둘째줄');
  });

  it('규약 6: 줄 끝 백슬래시 hard break는 br 하나다', async () => {
    const { container } = await renderMd('첫 줄\\\n둘째 줄');

    expect(container.querySelectorAll('br')).toHaveLength(1);
    expect(container.querySelector('p')?.textContent?.replace(/\s/g, '')).toBe('첫줄둘째줄');
  });
});
