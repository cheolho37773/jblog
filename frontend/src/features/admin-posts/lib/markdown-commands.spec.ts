import { describe, expect, it } from 'vitest';

/**
 * M3-11 ① 선작성: 툴바 텍스트 변환 applyMarkdownCommand (지시서 동작 규약 11). 순수 함수다.
 * - 감싸기(bold·italic·code·link): 선택 영역을 감싸고, 선택은 감싼 안쪽(원래 글자)에 남는다.
 *   빈 선택이면 틀을 넣고 커서(선택)가 틀 안에 온다.
 * - 줄 앞 붙이기(h2·h3·quote): 선택이 걸친 줄마다 접두어를 붙인다.
 * - image: `![설명](주소)` 틀, table: GFM 표 틀(줄 시작에서).
 * 구현 전이라 동적 import 한다.
 */

type MarkdownCommand =
  'h2' | 'h3' | 'bold' | 'italic' | 'link' | 'code' | 'quote' | 'image' | 'table';
interface EditState {
  text: string;
  from: number;
  to: number;
}
type Apply = (command: MarkdownCommand, state: EditState) => EditState;

async function loadApply(): Promise<Apply> {
  const path = './markdown-commands';
  const loaded = (await import(/* @vite-ignore */ path)) as { applyMarkdownCommand?: Apply };
  if (!loaded.applyMarkdownCommand) throw new Error('applyMarkdownCommand가 없다');
  return loaded.applyMarkdownCommand;
}

/** `before[selected]after` 를 상태로 만든다. */
function stateOf(before: string, selected: string, after = ''): EditState {
  return {
    text: `${before}${selected}${after}`,
    from: before.length,
    to: before.length + selected.length,
  };
}

const selectedText = ({ text, from, to }: EditState) => text.slice(from, to);

function expectValidRange(result: EditState) {
  expect(result.from).toBeGreaterThanOrEqual(0);
  expect(result.to).toBeGreaterThanOrEqual(result.from);
  expect(result.to).toBeLessThanOrEqual(result.text.length);
}

describe('applyMarkdownCommand: 감싸기', () => {
  it('bold: 선택한 글자를 **로 감싸고 선택은 원래 글자에 남는다', async () => {
    const apply = await loadApply();
    const result = apply('bold', stateOf('hello ', 'world', '!'));

    expect(result.text).toBe('hello **world**!');
    expect(selectedText(result)).toBe('world');
  });

  it('italic: 선택한 글자를 * 또는 _ 하나로 감싼다', async () => {
    const apply = await loadApply();
    const result = apply('italic', stateOf('a ', 'word', ' b'));

    expect(result.text).toMatch(/^a ([*_])word\1 b$/);
    expect(selectedText(result)).toBe('word');
  });

  it('code: 한 줄 선택은 백틱으로 감싼다', async () => {
    const apply = await loadApply();
    const result = apply('code', stateOf('run ', 'pnpm test', ' now'));

    expect(result.text).toBe('run `pnpm test` now');
    expect(selectedText(result)).toBe('pnpm test');
  });

  it('link: 선택한 글자를 링크 글자로 하는 [글자](주소) 틀을 만들고, 선택은 틀 안에 있다', async () => {
    const apply = await loadApply();
    const result = apply('link', stateOf('see ', 'jblog', ' here'));

    expect(result.text).toMatch(/^see \[jblog\]\([^)]*\) here$/);
    const open = result.text.indexOf('[');
    const close = result.text.indexOf(')');
    expect(result.from).toBeGreaterThan(open);
    expect(result.to).toBeLessThanOrEqual(close);
    expectValidRange(result);
  });

  it.each([
    ['bold', /^ab\*\*(.*)\*\*cd$/],
    ['code', /^ab`(.*)`cd$/],
  ] as const)('%s: 빈 선택이면 틀을 넣고 커서가 틀 안에 온다', async (command, pattern) => {
    const apply = await loadApply();
    const result = apply(command, stateOf('ab', '', 'cd'));

    const match = pattern.exec(result.text);
    expect(match, result.text).not.toBeNull();
    // 틀 안의 글자(자리표시 글자 또는 빈 문자열)가 곧 선택 영역이다.
    expect(selectedText(result)).toBe(match![1]);
    expect(result.from).toBeGreaterThan(2);
  });

  it('link: 빈 선택이면 [](…) 틀을 넣고 커서가 틀 안에 온다', async () => {
    const apply = await loadApply();
    const result = apply('link', stateOf('ab', '', 'cd'));

    expect(result.text).toMatch(/^ab\[[^\]]*\]\([^)]*\)cd$/);
    expect(result.from).toBeGreaterThan(2);
    expect(result.to).toBeLessThan(result.text.length - 2);
  });
});

describe('applyMarkdownCommand: 줄 앞 붙이기', () => {
  it('h2: 커서가 있는 줄 앞에 "## "를 붙인다(다른 줄은 그대로)', async () => {
    const apply = await loadApply();
    const result = apply('h2', stateOf('첫 줄\n제', '', '목 줄\n끝 줄'));

    expect(result.text).toBe('첫 줄\n## 제목 줄\n끝 줄');
    expectValidRange(result);
  });

  it('h3: 줄 앞에 "### "를 붙이고 선택은 같은 글자를 가리킨다', async () => {
    const apply = await loadApply();
    const result = apply('h3', stateOf('', '소제목', ''));

    expect(result.text).toBe('### 소제목');
    expect(selectedText(result)).toBe('소제목');
  });

  it('quote: 선택이 걸친 모든 줄 앞에 "> "를 붙인다', async () => {
    const apply = await loadApply();
    const result = apply('quote', stateOf('앞\n', '하나\n둘', '\n뒤'));

    expect(result.text).toBe('앞\n> 하나\n> 둘\n뒤');
    expectValidRange(result);
  });
});

describe('applyMarkdownCommand: 틀 넣기', () => {
  it('image: 커서 자리에 ![설명](주소) 틀을 넣는다', async () => {
    const apply = await loadApply();
    const result = apply('image', stateOf('앞 ', '', ' 뒤'));

    expect(result.text).toBe('앞 ![설명](주소) 뒤');
    expect(result.from).toBeGreaterThanOrEqual('앞 '.length);
    expect(result.to).toBeLessThanOrEqual('앞 ![설명](주소)'.length);
  });

  it('table: 줄 시작에서 머리글 줄·구분 줄이 있는 GFM 표 틀을 넣는다', async () => {
    const apply = await loadApply();
    const result = apply('table', stateOf('문단', '', ''));

    expect(result.text.startsWith('문단\n')).toBe(true);
    const lines = result.text.split('\n');
    const headerIndex = lines.findIndex((line) => /^\|.*\|$/.test(line));
    expect(headerIndex).toBeGreaterThan(0);
    expect(lines[headerIndex + 1]).toMatch(/^\|(\s*:?-{3,}:?\s*\|)+$/);
    expectValidRange(result);
  });
});

describe('applyMarkdownCommand: 순수 함수', () => {
  it('입력 상태를 바꾸지 않고 같은 입력에 같은 결과를 낸다', async () => {
    const apply = await loadApply();
    const input = stateOf('x ', 'y', ' z');
    const snapshot = { ...input };

    const first = apply('bold', input);
    const second = apply('bold', input);

    expect(input).toEqual(snapshot);
    expect(second).toEqual(first);
  });

  it.each(['h2', 'h3', 'bold', 'italic', 'link', 'code', 'quote', 'image', 'table'] as const)(
    '%s: 결과 선택 범위는 늘 문서 안에 있다',
    async (command) => {
      const apply = await loadApply();
      expectValidRange(apply(command, stateOf('', '', '')));
      expectValidRange(apply(command, stateOf('a\nb', 'c', 'd\ne')));
    },
  );
});
