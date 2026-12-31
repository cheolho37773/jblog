import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';

/**
 * FIX-266 ① 재현 테스트: 표를 감싸는 가로 스크롤 상자 (지시서 동작 규약 3·4).
 * `renderMarkdown` 결과 DOM만 본다. 수정 전에는 상자가 없어 단정이 실패한다.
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

const TABLE = `| 이름 | 값 |
| --- | --- |
| 가 | 1 |
| 나 | 2 |`;

const BOX = '.table-scroll';

describe('표 감싸기: 상자의 속성 (규약 3)', () => {
  it('표는 div.table-scroll 바로 안에 있고 상자는 role=group·aria-label=표·tabindex=0이다', async () => {
    const { container } = await renderMd(TABLE);

    const boxes = container.querySelectorAll(BOX);
    expect(boxes).toHaveLength(1);
    const box = boxes[0]!;
    expect(box.tagName).toBe('DIV');
    expect(box.getAttribute('role')).toBe('group');
    expect(box.getAttribute('aria-label')).toBe('표');
    expect(box.getAttribute('tabindex')).toBe('0');
    expect(box.children).toHaveLength(1);
    expect(box.firstElementChild?.tagName).toBe('TABLE');
  });

  it('표의 의미는 그대로다: table·thead·tbody·th·td가 남고 table에 display·role을 주지 않는다', async () => {
    const { container } = await renderMd(TABLE);

    const table = container.querySelector(`${BOX} > table`) as HTMLElement | null;
    expect(table, '.table-scroll > table').not.toBeNull();
    expect(table!.querySelectorAll('thead th')).toHaveLength(2);
    expect(table!.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(table!.querySelectorAll('tbody td')).toHaveLength(4);
    expect(table!.getAttribute('role')).toBeNull();
    expect(table!.style.display).toBe('');
    expect(table!.classList.contains('table-scroll')).toBe(false);
  });

  it('표 글자(칸 내용)는 바뀌지 않는다', async () => {
    const { container } = await renderMd(TABLE);

    const cells = [...container.querySelectorAll(`${BOX} th, ${BOX} td`)].map(
      (cell) => cell.textContent,
    );
    expect(cells).toEqual(['이름', '값', '가', '1', '나', '2']);
  });
});

describe('표 감싸기: 어디에 있어도 같다 (규약 4)', () => {
  it('표가 여러 개면 표마다 상자가 하나씩 있다', async () => {
    const { container } = await renderMd(`${TABLE}\n\n중간 문단\n\n${TABLE}\n\n${TABLE}`);

    expect(container.querySelectorAll('table')).toHaveLength(3);
    expect(container.querySelectorAll(`${BOX} > table`)).toHaveLength(3);
    expect(container.querySelectorAll(BOX)).toHaveLength(3);
  });

  it('인용문 안의 표도 상자로 감싼다', async () => {
    const quoted = TABLE.split('\n')
      .map((line) => `> ${line}`)
      .join('\n');
    const { container } = await renderMd(quoted);

    expect(container.querySelectorAll('blockquote table')).toHaveLength(1);
    expect(container.querySelectorAll(`blockquote ${BOX} > table`)).toHaveLength(1);
  });

  it('목록 항목 안의 표도 상자로 감싼다', async () => {
    const indented = TABLE.split('\n')
      .map((line) => `  ${line}`)
      .join('\n');
    const { container } = await renderMd(`- 항목\n\n${indented}\n`);

    expect(container.querySelectorAll('li table')).toHaveLength(1);
    expect(container.querySelectorAll(`li ${BOX} > table`)).toHaveLength(1);
  });

  it('콜아웃 안의 표도 상자로 감싼다', async () => {
    const quoted = ['[!NOTE]', ...TABLE.split('\n')].map((line) => `> ${line}`).join('\n');
    const { container } = await renderMd(quoted);

    expect(container.querySelectorAll('table')).toHaveLength(1);
    expect(container.querySelectorAll(`${BOX} > table`)).toHaveLength(1);
  });
});

describe('표 감싸기: 다른 요소에는 상자가 없다 (규약 3)', () => {
  it('표가 없는 글에는 상자가 없다', async () => {
    const { container } = await renderMd(
      '문단\n\n![a](/uploads/a.png)\n\n```ts\nconst a = 1;\n```\n\n- 목록',
    );

    expect(container.querySelectorAll(BOX)).toHaveLength(0);
    expect(container.querySelectorAll('[role="group"][aria-label="표"]')).toHaveLength(0);
  });

  it('이미지·코드 블록은 table-scroll 안에 들어가지 않고, 표 옆에 있어도 상자는 표 하나뿐이다', async () => {
    const { container } = await renderMd(
      `![a](/uploads/a.png)\n\n${TABLE}\n\n\`\`\`ts\nconst a = 1;\n\`\`\``,
    );

    expect(container.querySelectorAll(BOX)).toHaveLength(1);
    expect(container.querySelectorAll(`${BOX} img`)).toHaveLength(0);
    expect(container.querySelectorAll(`${BOX} pre`)).toHaveLength(0);
    expect(container.querySelectorAll('img')).toHaveLength(1);
  });
});
