import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';

/**
 * M3-12a Codex r1 지적 2 재현 테스트 (2026-12-04 개발자 결정 G2, 프론트 v0.6.3 §7.3).
 * 주소가 정확히 `uploading-<숫자>`인 이미지는 <img>로 그리지 않고(요청 없음) `span.md-upload-placeholder`(글자 "업로드 중…")로 그린다.
 * 단독 이미지·인라인·갤러리 안 모두 같은 결과이고, 비슷하지만 다른 주소는 일반 이미지로 그린다.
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

const BOX = 'span.md-upload-placeholder';
const BOX_TEXT = '업로드 중…';
const srcs = (container: HTMLElement) =>
  [...container.querySelectorAll('img')].map((image) => image.getAttribute('src'));

describe('업로드 중 표시: uploading-<숫자> 주소', () => {
  it('단독 이미지는 <img> 없이 "업로드 중…" 상자 하나다(alt는 무시)', async () => {
    const { container } = await renderMd('![업로드 중...](uploading-1)');

    expect(container.querySelector('img')).toBeNull();
    const boxes = container.querySelectorAll(BOX);
    expect(boxes).toHaveLength(1);
    expect(boxes[0]).toHaveTextContent(BOX_TEXT);
    expect(container).not.toHaveTextContent('업로드 중...');
  });

  it('여러 자리 번호도 같다(uploading-123)', async () => {
    const { container } = await renderMd('![x](uploading-123)');

    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelectorAll(BOX)).toHaveLength(1);
  });

  it('글 사이에 낀 인라인 이미지도 상자로 그리고 앞뒤 글은 그대로다', async () => {
    const { container } = await renderMd('앞 ![업로드 중...](uploading-2) 뒤');

    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelectorAll(BOX)).toHaveLength(1);
    expect(container.textContent).toContain('앞 ');
    expect(container.textContent).toContain(' 뒤');
  });

  it('한 문단의 표시 두 개는 상자 두 개다', async () => {
    const { container } = await renderMd(
      '![업로드 중...](uploading-1)\n![업로드 중...](uploading-2)',
    );

    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelectorAll(BOX)).toHaveLength(2);
  });

  it('갤러리 안에서도 상자로 그리고 다른 이미지는 그대로 <img>다', async () => {
    const { container } = await renderMd(
      [':::gallery', '![업로드 중...](uploading-1)', '![b](/uploads/b.png)', ':::'].join('\n'),
    );

    expect(container.querySelector('.md-gallery')).not.toBeNull();
    expect(container.querySelectorAll(`.md-gallery ${BOX}`)).toHaveLength(1);
    expect(srcs(container)).toEqual(['/uploads/b.png']);
  });

  it('요청이 가는 <img src="uploading-…">가 어디에도 없다', async () => {
    const { container } = await renderMd(
      '![a](uploading-7){width=50% align=left}\n\n![b](uploading-8 "캡션")',
    );

    expect(srcs(container).filter((src) => src?.includes('uploading-'))).toEqual([]);
    expect(container.querySelectorAll(BOX).length).toBeGreaterThan(0);
  });
});

describe('업로드 중 표시: 비슷하지만 다른 주소는 일반 이미지', () => {
  it.each([
    ['uploading-x', 'uploading-x'],
    ['/uploading-1', '/uploading-1'],
    ['uploading-1.png', 'uploading-1.png'],
    ['uploading-', 'uploading-'],
    ['/uploads/uploading-1', '/uploads/uploading-1'],
  ])('%s 는 <img>로 그린다', async (address, expectedSrc) => {
    const { container } = await renderMd(`![a](${address})`);

    expect(container.querySelector(BOX)).toBeNull();
    expect(srcs(container)).toEqual([expectedSrc]);
  });
});
