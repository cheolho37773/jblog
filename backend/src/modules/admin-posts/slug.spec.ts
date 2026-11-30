// 구현 파일이 아직 없어도 tsc 가 깨지지 않도록 늦게 불러온다(없으면 테스트가 "구현 없음"으로 실패).
const loadSlugify = (): ((text: string) => string) =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('./slug').slugify;
const slugify = (text: string): string => loadSlugify()(text);

// M3-05 규약 2: 소문자화 → 영문·숫자 아닌 글자 묶음을 하이픈 하나로 → 앞뒤 하이픈 제거. 빈 값은 그대로 돌려준다.
describe('slugify', () => {
  it.each([
    ['Hello World', 'hello-world'],
    ['React 19 정리', 'react-19'],
    ['  Spring Boot -- 3.0!  ', 'spring-boot-3-0'],
    ['already-a-slug', 'already-a-slug'],
    ['snake_case_name', 'snake-case-name'],
    ['한글 abc 한글', 'abc'],
    ['C++ & Rust', 'c-rust'],
    ['ÜNÏCODE', 'n-code'],
    ['---leading and trailing---', 'leading-and-trailing'],
    ['UPPER123', 'upper123'],
  ])('%j → %j', (input, expected) => {
    expect(slugify(input)).toBe(expected);
  });

  it.each(['', '   ', '안녕하세요', '!!!', '---'])('영문·숫자가 없으면 빈 문자열 (%j)', (input) => {
    expect(slugify(input)).toBe('');
  });

  it('연속된 구분 글자는 하이픈 하나가 된다', () => {
    expect(slugify('a   b___c...d')).toBe('a-b-c-d');
  });
});
