// 구현이 바뀌어도 tsc 가 깨지지 않도록 reading-time 은 늦게 불러온다(기존 reading-time.spec.ts 와 같은 방식).
const computeReadingMinutes = (contentMd: string): number =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('./reading-time').computeReadingMinutes(contentMd);

// M3-11b ① 선작성 (지시서 동작 규약 9): 읽기 시간은 이미지 배치 표시 {…}와 :::gallery · ::: 줄을 글자로 세지 않는다.
// 한 분 경계(500자)에 딱 맞춘 본문에 표시를 더해, 표시가 세어지면 2분이 되고 세어지지 않으면 1분이 되게 한다.
// 글자 수는 공백을 뺀 수이므로 길이는 코드로 계산해 맞춘다.
const CHARS_PER_MINUTE = 500;
const text = (length: number): string => '가'.repeat(length);
const IMAGE = '![a](/a.png)';
const IMAGE_B = '![b](/b.png)';
const MARKER = '{width=50% align=left}';

/** 뒤에 올 글자(inline)를 더해 정확히 500자가 되도록 맞춘 앞 글자. */
const filler = (...inline: string[]): string =>
  text(CHARS_PER_MINUTE - inline.join('').replace(/\s/g, '').length);

/** 이미지 문법까지 합쳐 정확히 한 분 경계(500자)가 되도록 앞 글자 수를 맞춘 본문. */
const atLimit = (...inline: string[]): string => `${filler(...inline)}\n\n${inline.join('\n')}`;

describe('computeReadingMinutes: 이미지 배치 표시', () => {
  it('기준: 경계에 맞춘 본문은 1분이다', () => {
    expect(computeReadingMinutes(atLimit(IMAGE))).toBe(1);
  });

  it('이미지 바로 뒤 배치 표시는 글자로 세지 않는다', () => {
    expect(computeReadingMinutes(`${atLimit(IMAGE)}${MARKER}`)).toBe(1);
  });

  it('캡션 이미지 뒤 배치 표시도 세지 않는다', () => {
    const captioned = '![a](/a.png "캡션")';
    expect(computeReadingMinutes(`${atLimit(captioned)}{width=25%}`)).toBe(1);
  });

  it('값이 허용 목록 밖이어도 모양이 규약 1과 같으면 세지 않는다', () => {
    expect(computeReadingMinutes(`${atLimit(IMAGE)}{width=40% float=left}`)).toBe(1);
  });

  it('이미지 뒤라도 규약 1 모양이 아닌 {…}는 글자로 센다', () => {
    expect(computeReadingMinutes(`${atLimit(IMAGE)}{width}`)).toBe(2);
    expect(computeReadingMinutes(`${atLimit(IMAGE)}{}`)).toBe(2);
  });

  it('이미지 뒤에 공백이 있으면 배치 표시가 아니라 글자로 센다', () => {
    expect(computeReadingMinutes(`${atLimit(IMAGE)} ${MARKER}`)).toBe(2);
  });

  it('이미지와 상관없는 {…} 글은 지금처럼 센다', () => {
    expect(computeReadingMinutes(`${atLimit()}\n\n설정은 ${MARKER}`)).toBe(2);
  });
});

describe('computeReadingMinutes: 갤러리 표시 줄', () => {
  it('성립하는 갤러리의 :::gallery · ::: 줄은 세지 않는다', () => {
    const md = `${filler(IMAGE, IMAGE_B)}\n\n:::gallery\n${IMAGE}\n${IMAGE_B}\n:::`;

    expect(computeReadingMinutes(md)).toBe(1);
  });

  it('앞뒤 공백이 있는 표시 줄도 세지 않는다', () => {
    const base = filler(IMAGE, IMAGE_B);
    const md = `${base}\n\n  :::gallery  \n${IMAGE}\n${IMAGE_B}\n  :::  `;

    expect(computeReadingMinutes(md)).toBe(1);
  });

  it('닫는 :::가 없어 성립하지 않아도 :::gallery 줄은 세지 않는다', () => {
    const base = filler(IMAGE);
    expect(computeReadingMinutes(`${base}\n\n:::gallery\n${IMAGE}`)).toBe(1);
  });

  it('한 줄 전체가 :::인 줄은 앞 줄에 붙어 있어도 세지 않는다', () => {
    expect(computeReadingMinutes(`${text(CHARS_PER_MINUTE)}\n:::`)).toBe(1);
  });

  it('줄 중간의 :::는 글자로 센다', () => {
    expect(computeReadingMinutes(`${text(CHARS_PER_MINUTE)} :::`)).toBe(2);
  });

  it('한 줄 전체가 아닌 :::gallery 설명 줄은 글자로 센다', () => {
    expect(computeReadingMinutes(`${text(CHARS_PER_MINUTE)}\n:::gallery 설명`)).toBe(2);
  });

  it('코드 블록 안의 표시는 코드 블록 규칙(세지 않음)을 따른다', () => {
    const md = `${text(CHARS_PER_MINUTE)}\n\n\`\`\`md\n:::gallery\n${IMAGE}${MARKER}\n:::\n\`\`\``;

    expect(computeReadingMinutes(md)).toBe(1);
  });
});

// Codex r1 재현 (오케스트레이터 판정 1·4·5·6): 괄호 주소·캡션, 이스케이프 `\{`, 탭 구분자.
describe('Codex r1 재현: 읽기 시간의 이미지 범위와 배치 표시', () => {
  it('괄호가 든 주소 이미지 뒤 배치 표시는 세지 않는다 (500자 경계, 판정 5)', () => {
    const image = '![a](/a(b).png)';
    expect(computeReadingMinutes(atLimit(image))).toBe(1);
    expect(computeReadingMinutes(`${atLimit(image)}${MARKER}`)).toBe(1);
  });

  it('캡션 안 )가 든 이미지 뒤 배치 표시는 세지 않는다 (500자 경계, 판정 5)', () => {
    const image = '![a](/a.png "caption )")';
    expect(computeReadingMinutes(atLimit(image))).toBe(1);
    expect(computeReadingMinutes(`${atLimit(image)}{width=50%}`)).toBe(1);
  });

  it('<…> 주소 이미지 뒤 배치 표시는 세지 않는다 (500자 경계, 판정 1·5)', () => {
    const image = '![a](</a b).png>)';
    expect(computeReadingMinutes(atLimit(image))).toBe(1);
    expect(computeReadingMinutes(`${atLimit(image)}{width=50%}`)).toBe(1);
  });

  it('탭으로 구분한 배치 표시는 세지 않는다 (판정 6)', () => {
    expect(computeReadingMinutes(`${atLimit(IMAGE)}{width=50%\talign=left}`)).toBe(1);
  });

  it('이스케이프한 \\{ 표시는 글자로 센다 (판정 4)', () => {
    expect(computeReadingMinutes(`${atLimit(IMAGE)}\\{width=50%}`)).toBe(2);
  });
});

// Codex r2 재현 (오케스트레이터 판정 2): 여러 줄 캡션 이미지 뒤 배치 표시는 500자 경계에서도 세지 않는다.
// 수정되면 it.failing을 it으로 바꾼다.
describe('Codex r2 재현: 읽기 시간의 여러 줄 캡션 이미지', () => {
  const MULTILINE_CAPTION = '![a](x\n"caption )")';

  it('기준: 여러 줄 캡션 이미지만 있는 경계 본문은 1분이다', () => {
    expect(computeReadingMinutes(atLimit(MULTILINE_CAPTION))).toBe(1);
  });

  it('여러 줄 캡션 이미지 뒤 배치 표시는 세지 않는다 (500자 경계)', () => {
    expect(computeReadingMinutes(`${atLimit(MULTILINE_CAPTION)}{width=50%}`)).toBe(1);
  });
});

// Codex r3 재현 (오케스트레이터 판정 1): 값에 \·& 가 있으면 배치 표시가 아니라 글자이므로 센다.
describe('Codex r3 재현: 읽기 시간의 엄격한 표시 문법', () => {
  it('값에 이스케이프한 \\% 가 있으면 글자로 센다 (500자 경계, 지금도 통과)', () => {
    expect(computeReadingMinutes(`${atLimit(IMAGE)}{width=50\\% align=left}`)).toBe(2);
  });

  it.each([
    ['&', '{width=50% foo=a&b}'],
    ['값 안의 =', '{width=50%=garbage}'],
  ])('값에 %s 가 있으면 배치 표시가 아니므로 글자로 센다 (500자 경계)', (_name, marker) => {
    expect(computeReadingMinutes(`${atLimit(IMAGE)}${marker}`)).toBe(2);
  });

  it('문법에 맞는 중복 키 표시는 세지 않는다 (500자 경계)', () => {
    expect(computeReadingMinutes(`${atLimit(IMAGE)}{width=50% width=40%}`)).toBe(1);
  });
});

// Codex r5 재현 (오케스트레이터 판정 1): 줄 끝 백슬래시 줄은 표시가 아니므로 센다. 수정되면 it.failing을 it으로 바꾼다.
describe('Codex r5 재현: 읽기 시간의 줄 끝 백슬래시 갤러리 표시 줄', () => {
  it(':::gallery\\ 줄은 글자로 세어 500자 경계에서 2분이다', () => {
    expect(computeReadingMinutes(`${text(498)}\n:::gallery\\\n끝`)).toBe(2);
  });
});

// Codex r5 회귀 보호: 같은 입력 형태의 500자 경계. 글자로 남는 입력은 2분(501자), 표시 줄로 빠지는 입력은 1분(500자).
describe('Codex r5 회귀: 읽기 시간의 백슬래시 줄바꿈 갤러리 표시 줄', () => {
  const count = (value: string): number => value.replace(/\s/g, '').length;
  /** 뺄 글자를 뺀 뒤 정확히 `target`자가 되도록 앞 글자를 맞춘다. */
  const withTarget = (rest: string, removed: string, target: number): string =>
    `${text(target - (count(rest) - count(removed)))}\n\n${rest}`;

  it.each([
    ['코드 안·밖 모두 :::gallery\\ 줄은 글자', '앞 `a\n:::gallery\\\nb` 중\n:::gallery\\\n끝', ''],
    ['여러 줄 alt 이미지 뒤 :::gallery\\ 줄', '앞 ![첫\n둘](/a.png)\n:::gallery\\\n끝', ''],
    ['들여쓴 연속 줄', '앞\n:::gallery\\\n   뒤', ''],
  ])('%s 은 세어 501자면 2분이다', (_name, rest, removed) => {
    expect(computeReadingMinutes(withTarget(rest, removed, 501))).toBe(2);
  });

  it('공백 두 칸 줄은 코드 밖에서만 빠져 500자면 1분이다', () => {
    const rest = '앞 `a\n:::gallery  \nb` 중\n:::gallery  \n끝';
    expect(computeReadingMinutes(withTarget(rest, ':::gallery', 500))).toBe(1);
    expect(computeReadingMinutes(withTarget(rest, ':::gallery', 501))).toBe(2);
  });
});
