import { describe, expect, it } from 'vitest';

/**
 * M4-05c ① 선작성: 헤드라인 해석 parseHeadline (지시서 동작 규약 7).
 * - 줄바꿈(\n·\r\n)마다 줄을 나누고 빈 줄은 버린다.
 * - `**글자**`는 강조 조각, 한 줄 안에서 여러 개 가능. 짝 없는 `**`와 빈 `****`는 적은 그대로. HTML은 해석하지 않는다.
 * 조각을 어떻게 쪼갰는지(인접한 일반 글자를 합치는지)는 구현 자유이므로, 줄마다 이어 붙인 글자와 강조 글자로 확인한다.
 */

type HeadlinePart = { text: string; isEmphasis: boolean };

const MODULE_PATH = './headline';

async function parse(headline: string): Promise<HeadlinePart[][]> {
  const mod = (await import(/* @vite-ignore */ MODULE_PATH)) as {
    parseHeadline: (value: string) => HeadlinePart[][];
  };
  return mod.parseHeadline(headline);
}

const lineText = (line: HeadlinePart[]) => line.map((part) => part.text).join('');
const emphasisOf = (line: HeadlinePart[]) =>
  line.filter((part) => part.isEmphasis).map((part) => part.text);
const textsOf = (lines: HeadlinePart[][]) => lines.map(lineText);

describe('parseHeadline: 줄 나누기', () => {
  it('줄바꿈이 없으면 한 줄이다', async () => {
    expect(textsOf(await parse('안녕하세요'))).toEqual(['안녕하세요']);
  });

  it('\\n마다 줄을 나눈다', async () => {
    expect(textsOf(await parse('첫째\n둘째\n셋째'))).toEqual(['첫째', '둘째', '셋째']);
  });

  it('\\r\\n도 줄바꿈이다(캐리지 리턴이 글자에 남지 않는다)', async () => {
    const lines = await parse('첫째\r\n둘째');

    expect(textsOf(lines)).toEqual(['첫째', '둘째']);
    expect(lines.flat().some((part) => part.text.includes('\r'))).toBe(false);
  });

  it('빈 줄은 버린다', async () => {
    expect(textsOf(await parse('첫째\n\n\n둘째\n'))).toEqual(['첫째', '둘째']);
  });

  it('빈 문자열이면 줄이 없다', async () => {
    expect(await parse('')).toEqual([]);
  });

  it('줄바꿈뿐이면 줄이 없다', async () => {
    expect(await parse('\n\r\n\n')).toEqual([]);
  });

  it('강조가 없는 줄은 강조 조각이 없다', async () => {
    const [line] = await parse('그냥 글자');

    expect(emphasisOf(line!)).toEqual([]);
  });
});

describe('parseHeadline: **강조**', () => {
  it('`**글자**`는 별표 없이 강조 조각이 된다', async () => {
    const [line] = await parse('**강조**');

    expect(lineText(line!)).toBe('강조');
    expect(emphasisOf(line!)).toEqual(['강조']);
  });

  it('앞뒤 일반 글자는 강조가 아니다', async () => {
    const [line] = await parse('나는 **백엔드** 개발자');

    expect(lineText(line!)).toBe('나는 백엔드 개발자');
    expect(emphasisOf(line!)).toEqual(['백엔드']);
  });

  it('한 줄에 강조가 여러 개 있을 수 있다', async () => {
    const [line] = await parse('**하나** 그리고 **둘** 그리고 셋');

    expect(lineText(line!)).toBe('하나 그리고 둘 그리고 셋');
    expect(emphasisOf(line!)).toEqual(['하나', '둘']);
  });

  it('줄마다 따로 해석한다', async () => {
    const lines = await parse('앞 **강조1**\n**강조2** 뒤');

    expect(textsOf(lines)).toEqual(['앞 강조1', '강조2 뒤']);
    expect(emphasisOf(lines[0]!)).toEqual(['강조1']);
    expect(emphasisOf(lines[1]!)).toEqual(['강조2']);
  });

  it('줄을 넘나드는 강조는 만들지 않는다(각 줄의 짝 없는 **는 그대로)', async () => {
    const lines = await parse('**앞줄\n뒷줄**');

    expect(textsOf(lines)).toEqual(['**앞줄', '뒷줄**']);
    expect(lines.flat().some((part) => part.isEmphasis)).toBe(false);
  });
});

describe('parseHeadline: 짝 없는 **와 빈 ****는 적은 그대로 (거부)', () => {
  it('짝 없는 **는 글자로 남고 강조가 없다', async () => {
    const [line] = await parse('열고만 ** 닫지 않음');

    expect(lineText(line!)).toBe('열고만 ** 닫지 않음');
    expect(emphasisOf(line!)).toEqual([]);
  });

  it('여는 ** 뒤에 닫는 **가 없으면 뒤쪽 글자도 강조가 아니다', async () => {
    const [line] = await parse('**끝까지 열림');

    expect(lineText(line!)).toBe('**끝까지 열림');
    expect(emphasisOf(line!)).toEqual([]);
  });

  it('빈 ****는 적은 그대로이고 강조가 아니다', async () => {
    const [line] = await parse('****');

    expect(lineText(line!)).toBe('****');
    expect(emphasisOf(line!)).toEqual([]);
  });

  it('빈 ****가 다른 글자 사이에 있어도 그대로 남는다', async () => {
    const [line] = await parse('앞 **** 뒤');

    expect(lineText(line!)).toBe('앞 **** 뒤');
    expect(emphasisOf(line!)).toEqual([]);
  });

  it('짝이 맞는 강조 옆의 짝 없는 **는 글자로 남는다', async () => {
    const [line] = await parse('**짝** 그리고 ** 홀로');

    expect(emphasisOf(line!)).toEqual(['짝']);
    expect(lineText(line!)).toBe('짝 그리고 ** 홀로');
  });
});

describe('parseHeadline: 빈 ****는 통째로 글자이고 그 뒤 강조는 따로 해석한다 (Codex r1 회귀)', () => {
  it('빈 **** 뒤의 강조는 강조만 강조이고 앞 글자는 그대로다', async () => {
    const [line] = await parse('**** 그리고 **강조**');

    expect(emphasisOf(line!)).toEqual(['강조']);
    expect(lineText(line!)).toBe('**** 그리고 강조');
    expect(
      line!
        .filter((part) => !part.isEmphasis)
        .map((part) => part.text)
        .join(''),
    ).toBe('**** 그리고 ');
  });

  it('강조 뒤의 빈 ****는 뒤 글자 그대로이고 강조는 앞의 것뿐이다', async () => {
    const [line] = await parse('**강조** 그리고 ****');

    expect(emphasisOf(line!)).toEqual(['강조']);
    expect(lineText(line!)).toBe('강조 그리고 ****');
    expect(
      line!
        .filter((part) => !part.isEmphasis)
        .map((part) => part.text)
        .join(''),
    ).toBe(' 그리고 ****');
  });

  it('두 강조 사이의 빈 ****는 글자로 남고 두 강조는 각각 강조이다', async () => {
    const [line] = await parse('**가** **** **나**');

    expect(emphasisOf(line!)).toEqual(['가', '나']);
    expect(lineText(line!)).toBe('가 **** 나');
  });

  it('붙어 있는 두 강조 **가****나**는 빈 강조가 아니라 가·나 두 강조이고 별표가 남지 않는다', async () => {
    const [line] = await parse('**가****나**');

    expect(emphasisOf(line!)).toEqual(['가', '나']);
    expect(lineText(line!)).toBe('가나');
    expect(lineText(line!)).not.toContain('*');
  });
});

describe('parseHeadline: HTML은 해석하지 않는다', () => {
  it('태그는 글자 그대로 남는다', async () => {
    const [line] = await parse('<script>alert(1)</script> <b>굵게</b>');

    expect(lineText(line!)).toBe('<script>alert(1)</script> <b>굵게</b>');
    expect(emphasisOf(line!)).toEqual([]);
  });

  it('강조 안의 태그도 글자 그대로이다', async () => {
    const [line] = await parse('**<img src=x onerror=alert(1)>**');

    expect(emphasisOf(line!)).toEqual(['<img src=x onerror=alert(1)>']);
  });
});
