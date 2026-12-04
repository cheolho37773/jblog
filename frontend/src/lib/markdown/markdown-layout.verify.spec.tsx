import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderMarkdown } from './index';

/**
 * M3-11b ④ 독립 검증: 구현 결과를 보고 빠진 경우를 더한 렌더 테스트.
 * 기존 markdown-layout.spec.tsx가 다루지 않은 위치(콜아웃·인용 안 배치 이미지, 정렬만 쓴 표시, 표·헤딩 속 표시 등)를 본다.
 */

async function htmlOf(md: string) {
  const node = await renderMarkdown(md);
  const { container } = render(<div>{node}</div>);
  return container;
}

const classesOf = (element: Element | null) => [...(element?.classList ?? [])].sort();

describe('M3-11b ④ 추가 검증', () => {
  it('정렬만 쓰면 폭 100%·그 정렬의 figure다(규약 2)', async () => {
    const c = await htmlOf('![a](/a.png){align=right}');
    expect(classesOf(c.querySelector('figure'))).toEqual(
      ['md-figure', 'md-w-100', 'md-align-right'].sort(),
    );
  });

  it('표 셀·헤딩 안 이미지는 figure·md-* 클래스 없이 img만 남고 표시 글자는 지워진다', async () => {
    const c = await htmlOf(
      '| h |\n| - |\n| ![a](/a.png){width=50%} |\n\n## ![b](/b.png){align=left}',
    );
    expect(c.querySelector('td img')).not.toBeNull();
    expect(c.querySelector('h2 img')).not.toBeNull();
    expect(c.querySelector('[class*="md-"]')).toBeNull();
    expect(c.textContent).not.toContain('{');
  });

  it('콜아웃 안의 단독 이미지 배치는 적용되고 표시 글자는 남지 않는다', async () => {
    const c = await htmlOf('> [!NOTE]\n> ![a](/a.png){width=50%}');
    expect(c.querySelector('figure.md-w-50')).not.toBeNull();
    expect(c.textContent).not.toContain('{width');
  });

  it('콜아웃 안 갤러리는 갤러리가 되지 않고 적은 그대로 남는다', async () => {
    const c = await htmlOf('> [!NOTE]\n> :::gallery\n> ![a](/a.png)\n> ![b](/b.png)\n> :::');
    expect(c.querySelector('.md-gallery')).toBeNull();
    expect(c.textContent).toContain(':::gallery');
  });

  it('갤러리 직후 문단과 일반 이미지가 한 문서에 섞여도 각자 규칙대로 나온다', async () => {
    const c = await htmlOf(
      '![x](/x.png)\n\n:::gallery\n![a](/a.png)\n![b](/b.png)\n:::\n\n![y](/y.png "캡션")',
    );
    expect(c.querySelectorAll('.md-gallery')).toHaveLength(1);
    expect(c.querySelector('p > img[alt="x"]')).not.toBeNull();
    expect(classesOf(c.querySelector('figure:has(img[alt="y"])'))).toEqual([]);
  });

  it('원문 안 class·style 속성은 새 문법 요소에서도 지워진다', async () => {
    const c = await htmlOf(
      '<figure class="evil md-w-25"><img src="/a.png" class="evil" style="x:y"></figure>\n\n![a](/a.png){width=50%}',
    );
    expect(c.querySelector('.evil')).toBeNull();
    expect(c.querySelector('[style]')).toBeNull();
  });
});
