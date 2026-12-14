// 구현 파일이 아직 없어도 tsc 가 깨지지 않도록 늦게 불러온다(없으면 테스트가 "구현 없음"으로 실패).
const computeReadingMinutes = (contentMd: string): number =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('./reading-time').computeReadingMinutes(contentMd);

// M3-05 규약 8-①: max(1, ceil(코드 블록을 뺀 본문 글자 수 / 500)). 공백 없는 글자로 세어 공백 처리 해석에 기대지 않는다.
const CHARS_PER_MINUTE = 500;
const text = (length: number): string => '가'.repeat(length);
const fence = (body: string, marker = '```'): string => `${marker}\n${body}\n${marker}`;

describe('computeReadingMinutes', () => {
  it('빈 본문도 최소 1분이다', () => {
    expect(computeReadingMinutes('')).toBe(1);
  });

  it.each([
    [1, 1],
    [CHARS_PER_MINUTE, 1],
    [CHARS_PER_MINUTE + 1, 2],
    [CHARS_PER_MINUTE * 2, 2],
    [CHARS_PER_MINUTE * 2 + 1, 3],
  ])('본문 %i자 → %i분', (length, minutes) => {
    expect(computeReadingMinutes(text(length))).toBe(minutes);
  });

  it('백틱 코드 블록의 글자는 세지 않는다', () => {
    const md = `${text(100)}\n\n${fence('x'.repeat(5000))}\n\n${text(100)}`;
    expect(computeReadingMinutes(md)).toBe(1);
  });

  it('물결표 코드 블록의 글자는 세지 않는다', () => {
    const md = `${text(100)}\n\n${fence('x'.repeat(5000), '~~~')}`;
    expect(computeReadingMinutes(md)).toBe(1);
  });

  it('긴 펜스 안의 짧은 펜스까지 한 블록으로 본다', () => {
    const inner = fence('y'.repeat(5000));
    const md = `${text(100)}\n\n${fence(inner, '````')}\n\n${text(100)}`;
    expect(computeReadingMinutes(md)).toBe(1);
  });

  it('코드 블록 밖의 본문은 그대로 센다', () => {
    const md = `${text(CHARS_PER_MINUTE)}\n\n${fence('x'.repeat(5000))}\n\n${text(CHARS_PER_MINUTE)}`;
    expect(computeReadingMinutes(md)).toBe(2);
  });
});
