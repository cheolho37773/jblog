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
  'h2' | 'h3' | 'bold' | 'italic' | 'link' | 'code' | 'quote' | 'image' | 'table' | 'gallery';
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

  it.each([
    'h2',
    'h3',
    'bold',
    'italic',
    'link',
    'code',
    'quote',
    'image',
    'table',
    'gallery',
  ] as const)('%s: 결과 선택 범위는 늘 문서 안에 있다', async (command) => {
    const apply = await loadApply();
    expectValidRange(apply(command, stateOf('', '', '')));
    expectValidRange(apply(command, stateOf('a\nb', 'c', 'd\ne')));
  });
});

/**
 * M3-11b ① 선작성: 이미지 배치 `applyImageLayout`과 `'gallery'` 명령 (지시서 동작 규약 11·12).
 * 아직 없는 export는 동적 import로 불러 "그 테스트만" 실패하게 한다.
 */

type ImageWidth = '25%' | '33%' | '50%' | '75%' | '100%';
type ImageAlign = 'left' | 'center' | 'right';
type Layout = { width: ImageWidth; align: ImageAlign };
type ApplyLayout = (state: EditState, layout: Layout) => EditState;

async function loadApplyLayout(): Promise<ApplyLayout> {
  const path = './markdown-commands';
  const loaded = (await import(/* @vite-ignore */ path)) as { applyImageLayout?: ApplyLayout };
  if (!loaded.applyImageLayout) throw new Error('applyImageLayout이 없다');
  return loaded.applyImageLayout;
}

const DEFAULT_LAYOUT: Layout = { width: '50%', align: 'center' };

/** `{키=값 …}` 안을 키-값 쌍으로 푼다(쌍 순서는 정하지 않았으므로 객체로 비교한다). */
function pairsOf(marker: string): Record<string, string> {
  const inside = marker.slice(1, -1).trim();
  return Object.fromEntries(inside.split(/\s+/).map((pair) => pair.split('=') as [string, string]));
}

describe('applyImageLayout: 이미지 문법 안이나 바로 뒤 표시 안에 커서가 있을 때', () => {
  it('표시가 없는 이미지는 닫는 ) 바로 뒤에 {width=… align=…}를 새로 붙인다', async () => {
    const apply = await loadApplyLayout();
    const result = apply(stateOf('앞\n![설', '', '명](/a.png)\n뒤'), DEFAULT_LAYOUT);

    expect(result.text).toBe('앞\n![설명](/a.png){width=50% align=center}\n뒤');
    expectValidRange(result);
  });

  it('캡션이 있는 이미지도 닫는 ) 바로 뒤에 붙인다', async () => {
    const apply = await loadApplyLayout();
    const result = apply(stateOf('![a](/a.png "캡', '', '션")'), { width: '25%', align: 'left' });

    expect(result.text).toBe('![a](/a.png "캡션"){width=25% align=left}');
  });

  it('이미 있는 표시의 width·align을 바꾼다(커서가 표시 안)', async () => {
    const apply = await loadApplyLayout();
    const result = apply(stateOf('![a](/a.png){width=25% al', '', 'ign=left}\n끝'), {
      width: '75%',
      align: 'right',
    });

    expect(result.text).toBe('![a](/a.png){width=75% align=right}\n끝');
    expectValidRange(result);
  });

  it('표시에 width만 있으면 align을 더하고, align만 있으면 width를 더한다', async () => {
    const apply = await loadApplyLayout();
    const onlyWidth = apply(stateOf('![a](/a.png){wid', '', 'th=25%}'), DEFAULT_LAYOUT);
    expect(pairsOf(/\{[^}]*\}/.exec(onlyWidth.text)![0])).toEqual({
      width: '50%',
      align: 'center',
    });

    const onlyAlign = apply(stateOf('![a](/a.png){ali', '', 'gn=left}'), DEFAULT_LAYOUT);
    expect(pairsOf(/\{[^}]*\}/.exec(onlyAlign.text)![0])).toEqual({
      width: '50%',
      align: 'center',
    });
  });

  it('다른 키는 그대로 두고 width·align만 바꾼다', async () => {
    const apply = await loadApplyLayout();
    const result = apply(stateOf('![a](/a.png){float=left wi', '', 'dth=25%}'), {
      width: '33%',
      align: 'right',
    });

    expect(result.text.startsWith('![a](/a.png){')).toBe(true);
    expect(result.text.endsWith('}')).toBe(true);
    expect(pairsOf(result.text.slice('![a](/a.png)'.length))).toEqual({
      float: 'left',
      width: '33%',
      align: 'right',
    });
  });

  it('줄에 이미지가 둘이면 커서가 있는 이미지만 바꾼다', async () => {
    const apply = await loadApplyLayout();
    const result = apply(stateOf('![a](/a.png){width=25%} ![b](/b', '', '.png)'), DEFAULT_LAYOUT);

    expect(result.text).toBe('![a](/a.png){width=25%} ![b](/b.png){width=50% align=center}');
  });

  it('선택의 시작이 이미지 안이면 선택이 더 뻗어도 그 이미지를 바꾼다', async () => {
    const apply = await loadApplyLayout();
    const result = apply(stateOf('![a](/', 'a.png)\n둘째 줄', ''), DEFAULT_LAYOUT);

    expect(result.text).toBe('![a](/a.png){width=50% align=center}\n둘째 줄');
  });

  it('이미지 뒤에 공백을 두고 떨어진 {…}는 그 이미지의 표시가 아니다(닫는 ) 바로 뒤에 새로 붙인다)', async () => {
    const apply = await loadApplyLayout();
    const result = apply(stateOf('![a](/a', '', '.png) {width=25%}'), DEFAULT_LAYOUT);

    expect(result.text).toBe('![a](/a.png){width=50% align=center} {width=25%}');
  });

  it.each([
    ['25%', 'left'],
    ['33%', 'center'],
    ['50%', 'right'],
    ['75%', 'left'],
    ['100%', 'center'],
  ] as const)('폭 %s·정렬 %s 값을 그대로 쓴다', async (width, align) => {
    const apply = await loadApplyLayout();
    const result = apply(stateOf('![a](/a', '', '.png)'), { width, align });

    expect(result.text).toBe(`![a](/a.png){width=${width} align=${align}}`);
  });
});

describe('applyImageLayout: 커서에 이미지가 없을 때', () => {
  it('커서 위치에 ![설명](주소){width=… align=…} 틀을 넣고 "설명"을 선택한다', async () => {
    const apply = await loadApplyLayout();
    const result = apply(stateOf('앞 ', '', ' 뒤'), { width: '75%', align: 'right' });

    expect(result.text).toBe('앞 ![설명](주소){width=75% align=right} 뒤');
    expect(selectedText(result)).toBe('설명');
    expectValidRange(result);
  });

  it('다른 줄의 이미지는 건드리지 않는다', async () => {
    const apply = await loadApplyLayout();
    const result = apply(stateOf('![a](/a.png)\n글', '', '자'), DEFAULT_LAYOUT);

    expect(result.text.startsWith('![a](/a.png)\n글')).toBe(true);
    expect(result.text).toContain('![설명](주소){width=50% align=center}');
    expect(result.text.match(/\{width/g)).toHaveLength(1);
    expect(result.text.indexOf('![a](/a.png){')).toBe(-1);
  });
});

describe('applyImageLayout: 순수 함수', () => {
  it('입력 상태를 바꾸지 않고 같은 입력에 같은 결과를 낸다', async () => {
    const apply = await loadApplyLayout();
    const input = stateOf('![a](/a', '', '.png)');
    const snapshot = { ...input };

    const first = apply(input, DEFAULT_LAYOUT);
    const second = apply(input, DEFAULT_LAYOUT);

    expect(input).toEqual(snapshot);
    expect(second).toEqual(first);
  });

  it('결과 선택 범위는 늘 문서 안에 있다', async () => {
    const apply = await loadApplyLayout();
    expectValidRange(apply(stateOf('', '', ''), DEFAULT_LAYOUT));
    expectValidRange(apply(stateOf('a\n![b](/b.png)', 'x', 'y'), DEFAULT_LAYOUT));
  });
});

describe("applyMarkdownCommand('gallery')", () => {
  const FRAME = ':::gallery\n![설명](주소)\n![설명](주소)\n:::';

  it('선택한 줄이 이미지 줄 2개뿐이면 위에 :::gallery, 아래에 :::를 넣어 감싼다', async () => {
    const apply = await loadApply();
    const result = apply(
      'gallery',
      stateOf('앞 문단\n\n![a](/a', '.png)\n![b](/b', '.png)\n\n뒤 문단'),
    );

    // 선택이 두 이미지 줄에 걸치되 각 줄의 일부뿐이어도 "선택한 줄들" 전체를 감싼다.
    expect(result.text).toBe('앞 문단\n\n:::gallery\n![a](/a.png)\n![b](/b.png)\n:::\n\n뒤 문단');
    expectValidRange(result);
  });

  it('빈 줄을 빼고 이미지 줄 3개면 감싼다(빈 줄은 그대로)', async () => {
    const apply = await loadApply();
    const selected = '![a](/a.png)\n\n![b](/b.png "캡션")\n![c](/c.png)';
    const result = apply('gallery', stateOf('', selected, ''));

    expect(result.text).toBe(`:::gallery\n${selected}\n:::`);
    expectValidRange(result);
  });

  it('감싸는 줄은 한 줄 전체가 :::gallery · ::: 이다', async () => {
    const apply = await loadApply();
    const lines = apply('gallery', stateOf('', '![a](/a.png)\n![b](/b.png)', '')).text.split('\n');

    expect(lines.filter((line) => line === ':::gallery')).toHaveLength(1);
    expect(lines.filter((line) => line === ':::')).toHaveLength(1);
    expect(lines.indexOf(':::gallery')).toBeLessThan(lines.indexOf(':::'));
  });

  it('선택이 이미지 줄 1개이면 감싸지 않고 틀을 넣는다', async () => {
    const apply = await loadApply();
    const original = '![a](/a.png)';
    const result = apply('gallery', stateOf('', original, ''));

    expect(result.text).toContain(FRAME);
    expect(result.text.replace(FRAME, '').replace(/\s+/g, '')).toBe(original.replace(/\s+/g, ''));
  });

  it('선택이 이미지 줄 4개이면 감싸지 않고 틀을 넣는다', async () => {
    const apply = await loadApply();
    const original = ['a', 'b', 'c', 'd'].map((n) => `![${n}](/${n}.png)`).join('\n');
    const result = apply('gallery', stateOf('', original, ''));

    expect(result.text).toContain(FRAME);
    expect(result.text.replace(FRAME, '').replace(/\s+/g, '')).toBe(original.replace(/\s+/g, ''));
  });

  it('이미지가 아닌 줄이 섞인 선택은 감싸지 않고 틀을 넣는다', async () => {
    const apply = await loadApply();
    const original = '![a](/a.png)\n글자 줄\n![b](/b.png)';
    const result = apply('gallery', stateOf('', original, ''));

    expect(result.text).toContain(FRAME);
    expect(result.text.replace(FRAME, '').replace(/\s+/g, '')).toBe(original.replace(/\s+/g, ''));
  });

  it('빈 문서에서는 틀만 넣고 첫 "설명"을 선택한다', async () => {
    const apply = await loadApply();
    const result = apply('gallery', stateOf('', '', ''));

    expect(result.text.trim()).toBe(FRAME);
    expect(selectedText(result)).toBe('설명');
    expect(result.from).toBe(result.text.indexOf('설명'));
  });

  it('커서 줄 다음에 틀을 넣고, 앞뒤 내용과 붙지 않게 빈 줄을 하나씩 둔다', async () => {
    const apply = await loadApply();
    const result = apply('gallery', stateOf('문단 하', '', '나\n다음 문단'));

    expect(result.text).toBe(`문단 하나\n\n${FRAME}\n\n다음 문단`);
    expect(selectedText(result)).toBe('설명');
    expect(result.from).toBe(result.text.indexOf('설명'));
  });

  it('이미 빈 줄이 있으면 빈 줄을 더 만들지 않는다', async () => {
    const apply = await loadApply();
    const result = apply('gallery', stateOf('문', '', '단\n\n다음 문단'));

    expect(result.text).toBe(`문단\n\n${FRAME}\n\n다음 문단`);
  });
});

describe("applyMarkdownCommand('gallery'): 감싸기의 빈 줄과 선택 (판정 3)", () => {
  const WRAPPED = ':::gallery\n![a](/a.png)\n![b](/b.png)\n:::';

  it('앞뒤 줄이 비어 있지 않으면 위·아래에 빈 줄을 하나씩 넣는다', async () => {
    const apply = await loadApply();
    const result = apply(
      'gallery',
      stateOf('앞 문단\n', '![a](/a.png)\n![b](/b.png)', '\n뒤 문단'),
    );

    expect(result.text).toBe(`앞 문단\n\n${WRAPPED}\n\n뒤 문단`);
  });

  it('문서 처음·끝에는 빈 줄을 만들지 않는다', async () => {
    const apply = await loadApply();
    const result = apply('gallery', stateOf('', '![a](/a.png)\n![b](/b.png)', ''));

    expect(result.text).toBe(WRAPPED);
  });

  it('이미 빈 줄이 있으면 더 만들지 않는다', async () => {
    const apply = await loadApply();
    const result = apply('gallery', stateOf('앞\n\n', '![a](/a.png)\n![b](/b.png)', '\n\n뒤'));

    expect(result.text).toBe(`앞\n\n${WRAPPED}\n\n뒤`);
  });

  it('감싼 뒤 선택은 :::gallery부터 :::까지 블록 전체다', async () => {
    const apply = await loadApply();
    const result = apply('gallery', stateOf('앞\n', '![a](/a.png)\n![b](/b.png)', '\n뒤'));

    expect(selectedText(result)).toBe(WRAPPED);
  });
});

describe('applyImageLayout: 경계와 범위 (판정 5)', () => {
  const LAID = '{width=50% align=center}';

  it('커서가 ! 바로 앞이어도 그 이미지를 대상으로 한다', async () => {
    const apply = await loadApplyLayout();
    const result = apply(stateOf('앞 ', '', '![a](/a.png) 뒤'), DEFAULT_LAYOUT);

    expect(result.text).toBe(`앞 ![a](/a.png)${LAID} 뒤`);
  });

  it('커서가 닫는 ) 바로 뒤여도 그 이미지를 대상으로 한다', async () => {
    const apply = await loadApplyLayout();
    const result = apply(stateOf('![a](/a.png)', '', ' 뒤'), DEFAULT_LAYOUT);

    expect(result.text).toBe(`![a](/a.png)${LAID} 뒤`);
  });

  it('커서가 표시의 닫는 } 바로 뒤여도 그 이미지의 표시를 바꾼다', async () => {
    const apply = await loadApplyLayout();
    const result = apply(stateOf('![a](/a.png){width=25%}', '', ' 뒤'), DEFAULT_LAYOUT);

    expect(result.text).toBe(`![a](/a.png)${LAID} 뒤`);
  });

  it('한 줄에 이미지가 여럿이면 범위 안의 이미지만 바꾼다(경계 포함)', async () => {
    const apply = await loadApplyLayout();
    const first = apply(stateOf('![a](/a.png)', '', ' ![b](/b.png)'), DEFAULT_LAYOUT);
    expect(first.text).toBe(`![a](/a.png)${LAID} ![b](/b.png)`);

    const second = apply(stateOf('![a](/a.png) ', '', '![b](/b.png)'), DEFAULT_LAYOUT);
    expect(second.text).toBe(`![a](/a.png) ![b](/b.png)${LAID}`);
  });

  it('어느 이미지 범위에도 없으면 새 틀을 넣는다(이미지 사이 공백 한가운데)', async () => {
    const apply = await loadApplyLayout();
    const result = apply(stateOf('![a](/a.png)  ', '', ' ![b](/b.png)'), DEFAULT_LAYOUT);

    expect(result.text).toContain(`![설명](주소)${LAID}`);
    expect(result.text.match(/\{width/g)).toHaveLength(1);
    expect(result.text.startsWith('![a](/a.png)  ')).toBe(true);
    expect(selectedText(result)).toBe('설명');
  });
});

describe('Codex r1 재현: 괄호가 든 이미지 주소·캡션 (판정 1)', () => {
  const LAID = '{width=50% align=center}';

  it.each([
    ['괄호 든 주소', '![a](/a(b).png)'],
    ['캡션 안 )', '![a](/a.png "cap )")'],
    ['작은따옴표 캡션 안 )', "![a](/a.png 'cap )')"],
    ['<…> 주소', '![a](</a b).png>)'],
    ['이스케이프한 \\)', '![a](/a\\).png)'],
  ])(
    '%s: 주소 안에 커서가 있어도 이미지 끝 ) 바로 뒤에 표시를 붙이고 주소를 보존한다',
    async (_name, image) => {
      const apply = await loadApplyLayout();
      const result = apply(
        stateOf('앞 ![a](', '', image.slice('![a]('.length) + ' 뒤'),
        DEFAULT_LAYOUT,
      );

      expect(result.text).toBe(`앞 ${image}${LAID} 뒤`);
      expectValidRange(result);
    },
  );

  it('괄호 든 주소 이미지의 기존 표시를 같은 자리에서 바꾼다', async () => {
    const apply = await loadApplyLayout();
    const result = apply(stateOf('![a](/a(b).png){width=25% al', '', 'ign=left}'), {
      width: '75%',
      align: 'right',
    });

    expect(result.text).toBe('![a](/a(b).png){width=75% align=right}');
  });

  it.each([
    ['괄호 든 주소', '![a](/a(b).png)'],
    ['캡션 안 )', '![a](/a.png "cap )")'],
    ['<…> 주소', '![a](</a b).png>)'],
    ['이스케이프한 \\)', '![a](/a\\).png)'],
  ])('[갤러리]는 %s 이미지 줄도 이미지 줄로 보고 감싼다', async (_name, image) => {
    const apply = await loadApply();
    const result = apply('gallery', stateOf('', `${image}\n![b](/b.png)`, ''));

    expect(result.text).toBe(`:::gallery\n${image}\n![b](/b.png)\n:::`);
  });
});

describe('Codex r1 재현: 이스케이프한 중괄호 (판정 4)', () => {
  it('이미지 바로 뒤 \\{…} 는 기존 표시가 아니므로 닫는 ) 바로 뒤에 새 표시를 붙이고 글자는 남긴다', async () => {
    const apply = await loadApplyLayout();
    const result = apply(stateOf('![a](/a', '', '.png)\\{width=25%}'), DEFAULT_LAYOUT);

    expect(result.text).toBe('![a](/a.png){width=50% align=center}\\{width=25%}');
  });
});

describe('Codex r1 재현: 상속 속성 이름 키 보존 (판정 7)', () => {
  it.each(['constructor', '__proto__', 'toString', 'hasOwnProperty'])(
    '{%s=keep} 는 보통 키로 그대로 두고 width·align만 더한다',
    async (key) => {
      const apply = await loadApplyLayout();
      const result = apply(stateOf('![a](/a', '', `.png){${key}=keep}`), DEFAULT_LAYOUT);

      expect(result.text.startsWith('![a](/a.png){')).toBe(true);
      expect(result.text).toContain(`${key}=keep`);
      expect(result.text).not.toContain('native code');
      expect(result.text).toContain('width=50%');
      expect(result.text).toContain('align=center');
    },
  );

  it('{constructor=keep width=25%} 에서 width만 바꾸고 constructor 값은 보존한다', async () => {
    const apply = await loadApplyLayout();
    const result = apply(stateOf('![a](/a.png){constructor=keep wi', '', 'dth=25%}'), {
      width: '75%',
      align: 'left',
    });

    expect(result.text).toContain('constructor=keep');
    expect(result.text).toContain('width=75%');
    expect(result.text).not.toContain('native code');
  });
});

describe('Codex r1 재현: 탭 구분 표시 (판정 6)', () => {
  it('탭으로 구분한 기존 표시의 width·align을 바꾸고 다른 키는 보존한다', async () => {
    const apply = await loadApplyLayout();
    const result = apply(stateOf('![a](/a.png){float=left\twi', '', 'dth=25%\talign=left}'), {
      width: '75%',
      align: 'right',
    });

    expect(pairsOf(result.text.slice('![a](/a.png)'.length))).toEqual({
      float: 'left',
      width: '75%',
      align: 'right',
    });
  });
});

// Codex r2 재현 (오케스트레이터 판정 5): 이미지를 감싼 링크 주소의 괄호도 균형·이스케이프 규칙으로 본다.
describe('Codex r2 재현: 링크로 감싼 이미지 줄의 괄호 주소 (판정 5)', () => {
  it.each([
    ['괄호 든 링크 주소', '[![a](x)](/a(b))'],
    ['이스케이프한 \\) 링크 주소', '[![a](x)](/a\\)b)'],
  ])('[갤러리]는 %s 이미지 줄도 감싼다', async (_name, linked) => {
    const apply = await loadApply();
    const result = apply('gallery', stateOf('', `${linked}\n![b](y)`, ''));

    expect(result.text).toBe(`:::gallery\n${linked}\n![b](y)\n:::`);
  });

  it('괄호 없는 링크 이미지 줄은 지금도 감싼다(회귀 보호)', async () => {
    const apply = await loadApply();
    const result = apply('gallery', stateOf('', '[![a](x)](/a)\n![b](y)', ''));

    expect(result.text).toBe(':::gallery\n[![a](x)](/a)\n![b](y)\n:::');
  });
});

// Codex r3 재현 (오케스트레이터 판정 4): 여러 줄 alt·주소·캡션 이미지는 어느 줄에 커서가 있어도 그 이미지를 고친다.
describe('Codex r3 재현: 여러 줄 이미지의 applyImageLayout (판정 4)', () => {
  const NEW_LAYOUT: Layout = { width: '50%', align: 'center' };
  const NEW_MARKER = '{width=50% align=center}';

  // 커서를 둘 줄별로 (앞, 뒤)로 나눈 원문. 모두 같은 이미지 `![첫\n둘](x\n"caption"){width=25%}` 이다.
  const CURSORS: Array<[string, string, string]> = [
    ['alt 첫 줄', '![', '첫\n둘](x\n"caption")'],
    ['alt 둘째 줄', '![첫\n', '둘](x\n"caption")'],
    ['캡션 줄', '![첫\n둘](x\n"cap', 'tion")'],
  ];

  it.each(CURSORS)('%s 에 커서가 있으면 기존 표시를 바꾼다', async (_name, before, rest) => {
    const apply = await loadApplyLayout();
    const result = apply(stateOf(before, '', `${rest}{width=25%} 뒤`), NEW_LAYOUT);

    expect(result.text).toBe(`![첫\n둘](x\n"caption")${NEW_MARKER} 뒤`);
    expectValidRange(result);
  });

  it.each(CURSORS)(
    '%s 에 커서가 있으면 표시 없는 이미지 뒤에 새 표시를 붙인다',
    async (_name, before, rest) => {
      const apply = await loadApplyLayout();
      const result = apply(stateOf(before, '', `${rest} 뒤`), NEW_LAYOUT);

      expect(result.text).toBe(`![첫\n둘](x\n"caption")${NEW_MARKER} 뒤`);
      expectValidRange(result);
    },
  );
});

// Codex r3 수정 중 판정 2: 문법 밖 {…}는 기존 표시가 아니므로 지우거나 바꾸지 않고 새 표시를 ) 바로 뒤에 넣는다.
describe('applyImageLayout: 문법 밖 {…}가 붙은 이미지', () => {
  it('새 표시를 ) 바로 뒤에 넣고 {foo=*b*}는 그 뒤에 그대로 남긴다', async () => {
    const apply = await loadApplyLayout();
    const result = apply(stateOf('![a](/a', '', '.png){foo=*b*} 뒤'), DEFAULT_LAYOUT);

    expect(result.text).toBe('![a](/a.png){width=50% align=center}{foo=*b*} 뒤');
    expectValidRange(result);
  });
});

// Codex r4 재현 (오케스트레이터 판정 3): alt의 ] 는 CommonMark 규칙을 따른다.
describe('Codex r4 재현: alt 안 대괄호 (판정 3)', () => {
  const ALTS: Array<[string, string]> = [
    ['코드 구간 안 ]', '![`]`](x)'],
    ['이스케이프한 \\]', '![a\\]b](x)'],
    ['짝이 맞는 중첩 [ ]', '![a[b]c](x)'],
  ];
  const LAID = '{width=50% align=center}';

  it.each(ALTS.slice(0, 1))(
    '%s: alt 안에 커서가 있으면 그 이미지 뒤에 표시를 붙인다',
    async (_name, image) => {
      const apply = await loadApplyLayout();
      const result = apply(stateOf('![', '', `${image.slice(2)} 뒤`), DEFAULT_LAYOUT);

      expect(result.text).toBe(`${image}${LAID} 뒤`);
      expectValidRange(result);
    },
  );

  it.each(ALTS.slice(0, 1))(
    '[갤러리]는 %s 이미지 줄도 이미지 줄로 보고 감싼다',
    async (_name, image) => {
      const apply = await loadApply();
      const result = apply('gallery', stateOf('', `${image}\n![b](/b.png)`, ''));

      expect(result.text).toBe(`:::gallery\n${image}\n![b](/b.png)\n:::`);
    },
  );
});

describe('Codex r4 회귀 보호: alt 안 이스케이프·중첩 대괄호 (판정 3, 지금도 통과)', () => {
  const OTHERS: Array<[string, string]> = [
    ['이스케이프한 \\]', '![a\\]b](x)'],
    ['짝이 맞는 중첩 [ ]', '![a[b]c](x)'],
  ];

  it.each(OTHERS)(
    '%s: alt 안에 커서가 있으면 그 이미지 뒤에 표시를 붙인다',
    async (_name, image) => {
      const apply = await loadApplyLayout();
      const result = apply(stateOf('![', '', `${image.slice(2)} 뒤`), DEFAULT_LAYOUT);

      expect(result.text).toBe(`${image}{width=50% align=center} 뒤`);
    },
  );

  it.each(OTHERS)('[갤러리]는 %s 이미지 줄도 감싼다', async (_name, image) => {
    const apply = await loadApply();
    const result = apply('gallery', stateOf('', `${image}\n![b](/b.png)`, ''));

    expect(result.text).toBe(`:::gallery\n${image}\n![b](/b.png)\n:::`);
  });
});

/**
 * M3-12a ① 선작성: 업로드한 이미지를 본문에 넣는 글자 (지시서 규약 8~10).
 * - imageMarkdown(originalName, url): `![<alt>](<url>)`. alt는 originalName 그대로(확장자 유지),
 *   `\`·`[`·`]` 앞에 `\`를 붙이고, 줄바꿈·제어 문자는 공백으로 바꾼다. 비면 `image`.
 * - uploadPlaceholder(n): `![업로드 중...](uploading-<n>)`.
 */
type ImageMarkdown = (originalName: string, url: string) => string;
type UploadPlaceholder = (n: number) => string;

async function loadImageHelpers(): Promise<{
  imageMarkdown: ImageMarkdown;
  uploadPlaceholder: UploadPlaceholder;
}> {
  const path = './markdown-commands';
  const loaded = (await import(/* @vite-ignore */ path)) as {
    imageMarkdown?: ImageMarkdown;
    uploadPlaceholder?: UploadPlaceholder;
  };
  if (!loaded.imageMarkdown) throw new Error('imageMarkdown이 없다');
  if (!loaded.uploadPlaceholder) throw new Error('uploadPlaceholder가 없다');
  return { imageMarkdown: loaded.imageMarkdown, uploadPlaceholder: loaded.uploadPlaceholder };
}

const UPLOAD_URL = '/uploads/2026/12/0b3f.webp';

describe('imageMarkdown: alt 만들기 (규약 9)', () => {
  it('originalName을 확장자까지 그대로 alt로 쓴다', async () => {
    const { imageMarkdown } = await loadImageHelpers();

    expect(imageMarkdown('cat.png', UPLOAD_URL)).toBe(`![cat.png](${UPLOAD_URL})`);
    expect(imageMarkdown('고양이 사진.JPG', UPLOAD_URL)).toBe(`![고양이 사진.JPG](${UPLOAD_URL})`);
  });

  it.each([
    ['대괄호', 'a[1].png', 'a\\[1\\].png'],
    ['역슬래시', 'a\\b.png', 'a\\\\b.png'],
    ['역슬래시 뒤 대괄호', 'a\\[b.png', 'a\\\\\\[b.png'],
  ])('%s는 앞에 \\를 붙인다', async (_name, originalName, alt) => {
    const { imageMarkdown } = await loadImageHelpers();

    expect(imageMarkdown(originalName, UPLOAD_URL)).toBe(`![${alt}](${UPLOAD_URL})`);
  });

  it.each([
    ['줄바꿈', 'a\nb.png', 'a b.png'],
    ['탭', 'a\tb.png', 'a b.png'],
    ['캐리지 리턴', 'a\rb.png', 'a b.png'],
    ['널 문자', 'a\u0000b.png', 'a b.png'],
  ])('%s·제어 문자는 공백으로 바꾼다', async (_name, originalName, alt) => {
    const { imageMarkdown } = await loadImageHelpers();

    expect(imageMarkdown(originalName, UPLOAD_URL)).toBe(`![${alt}](${UPLOAD_URL})`);
  });

  it('이름이 비면 image를 쓴다', async () => {
    const { imageMarkdown } = await loadImageHelpers();

    expect(imageMarkdown('', UPLOAD_URL)).toBe(`![image](${UPLOAD_URL})`);
  });
});

describe('uploadPlaceholder (규약 10)', () => {
  it('![업로드 중...](uploading-<n>) 형식이다', async () => {
    const { uploadPlaceholder } = await loadImageHelpers();

    expect(uploadPlaceholder(1)).toBe('![업로드 중...](uploading-1)');
    expect(uploadPlaceholder(12)).toBe('![업로드 중...](uploading-12)');
  });
});

/**
 * M3-12a Codex r2 재현: shiftRange(range, change) — 비동기 치환으로 본문이 바뀐 뒤 저장해 둔 선택 범위를 보정한다.
 * change는 원래 본문 기준 바뀐 구간 [from, to)과 새로 들어간 글자 수(insertLength). d = insertLength - (to - from).
 * 규칙: 바뀐 구간이 범위 앞(e <= from)이면 from·to에 d를 더한다 / 범위 뒤(s >= to)면 그대로 /
 * 범위 안에 완전히 포함(from <= s, e <= to)이면 to += d / 빈 선택(커서)에서 s == from이면 커서는 그대로(앞의 변경으로 보지 않는다).
 */
type Range = { from: number; to: number };
type Change = { from: number; to: number; insertLength: number };
type ShiftRange = (range: Range, change: Change) => Range;

async function loadShiftRange(): Promise<ShiftRange> {
  const path = './markdown-commands';
  const loaded = (await import(/* @vite-ignore */ path)) as { shiftRange?: ShiftRange };
  if (!loaded.shiftRange) throw new Error('shiftRange가 없다');
  return loaded.shiftRange;
}

describe('shiftRange (Codex r2)', () => {
  const RANGE = { from: 10, to: 16 };

  it.each([
    ['앞에서 글이 늘어남', { from: 0, to: 4, insertLength: 9 }, { from: 15, to: 21 }],
    ['앞에서 글이 줄어듦', { from: 0, to: 8, insertLength: 2 }, { from: 4, to: 10 }],
    ['앞에서 길이 변화 없음', { from: 0, to: 4, insertLength: 4 }, RANGE],
    ['바로 앞(e == from)에서 늘어남', { from: 5, to: 10, insertLength: 12 }, { from: 17, to: 23 }],
    ['바로 앞(e == from)에서 줄어듦', { from: 5, to: 10, insertLength: 0 }, { from: 5, to: 11 }],
  ])('바뀐 구간이 범위 앞: %s', async (_name, change, expected) => {
    const shiftRange = await loadShiftRange();

    expect(shiftRange(RANGE, change)).toEqual(expected);
  });

  it.each([
    ['뒤에서 늘어남', { from: 20, to: 22, insertLength: 30 }],
    ['바로 뒤(s == to)에서 늘어남', { from: 16, to: 18, insertLength: 30 }],
    ['뒤에서 줄어듦', { from: 20, to: 30, insertLength: 0 }],
  ])('바뀐 구간이 범위 뒤: %s 이면 그대로다', async (_name, change) => {
    const shiftRange = await loadShiftRange();

    expect(shiftRange(RANGE, change)).toEqual(RANGE);
  });

  it.each([
    ['범위 안 늘어남', { from: 11, to: 14, insertLength: 10 }, { from: 10, to: 23 }],
    ['범위 안 줄어듦', { from: 11, to: 14, insertLength: 0 }, { from: 10, to: 13 }],
    ['범위와 정확히 같은 구간', { from: 10, to: 16, insertLength: 20 }, { from: 10, to: 30 }],
    ['범위 시작과 같은 곳에서 시작', { from: 10, to: 13, insertLength: 8 }, { from: 10, to: 21 }],
    ['범위 끝과 같은 곳에서 끝남', { from: 13, to: 16, insertLength: 8 }, { from: 10, to: 21 }],
  ])(
    '바뀐 구간이 범위 안에 포함: %s 이면 끝(to)만 d만큼 움직인다',
    async (_name, change, expected) => {
      const shiftRange = await loadShiftRange();

      expect(shiftRange(RANGE, change)).toEqual(expected);
    },
  );

  describe('빈 선택(커서)', () => {
    const CURSOR = { from: 10, to: 10 };

    it('s == from에서 시작하는 변경은 커서 앞의 변경으로 보지 않는다(그대로)', async () => {
      const shiftRange = await loadShiftRange();

      expect(shiftRange(CURSOR, { from: 10, to: 14, insertLength: 30 })).toEqual(CURSOR);
      expect(shiftRange(CURSOR, { from: 10, to: 14, insertLength: 0 })).toEqual(CURSOR);
    });

    it('e == from에서 끝나는(s < from) 변경은 커서 앞의 변경이라 d만큼 움직인다', async () => {
      const shiftRange = await loadShiftRange();

      expect(shiftRange(CURSOR, { from: 4, to: 10, insertLength: 20 })).toEqual({
        from: 24,
        to: 24,
      });
      expect(shiftRange(CURSOR, { from: 4, to: 10, insertLength: 0 })).toEqual({ from: 4, to: 4 });
    });

    it('커서 앞·뒤의 변경은 일반 규칙을 따른다', async () => {
      const shiftRange = await loadShiftRange();

      expect(shiftRange(CURSOR, { from: 0, to: 2, insertLength: 5 })).toEqual({ from: 13, to: 13 });
      expect(shiftRange(CURSOR, { from: 12, to: 14, insertLength: 5 })).toEqual(CURSOR);
    });
  });
});
