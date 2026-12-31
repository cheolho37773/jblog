import { describe, expect, it } from 'vitest';

/**
 * M3-12b2 ① 선작성: 주소(slug) 형식 규칙 (지시서 동작 규약 5, 계약 `^[a-z0-9-]+$`).
 * 영문 소문자·숫자·`-`만, 한 글자 이상. 서버(ChangeSlugDto)와 같은 규칙을 화면이 먼저 검사한다.
 */

type SlugRulesModule = {
  SLUG_PATTERN?: RegExp;
  isValidSlug?: (value: string) => boolean;
};

async function loadRules(): Promise<Required<SlugRulesModule>> {
  const path = './slug-rules';
  const loaded = (await import(/* @vite-ignore */ path)) as SlugRulesModule;
  if (!loaded.SLUG_PATTERN || !loaded.isValidSlug) throw new Error('slug-rules 내보내기가 없다');
  return loaded as Required<SlugRulesModule>;
}

describe('SLUG_PATTERN', () => {
  it('서버 계약과 같은 ^[a-z0-9-]+$ 이다', async () => {
    const { SLUG_PATTERN } = await loadRules();

    expect(SLUG_PATTERN.source).toBe('^[a-z0-9-]+$');
    expect(SLUG_PATTERN.flags).toBe('');
  });
});

describe('isValidSlug', () => {
  it.each(['my-post', 'post-2', '2026', 'a', '-', 'a--b', 'fixture-editor-1001'])(
    '%s 는 쓸 수 있다',
    async (value) => {
      const { isValidSlug } = await loadRules();

      expect(isValidSlug(value)).toBe(true);
    },
  );

  it.each([
    ['빈 문자열', ''],
    ['대문자', 'My-Post'],
    ['공백', 'my post'],
    ['밑줄', 'my_post'],
    ['점', 'my.post'],
    ['슬래시', 'my/post'],
    ['한글', '한글-주소'],
    ['앞뒤 공백', ' my-post '],
    ['끝 줄바꿈', 'my-post\n'],
    ['퍼센트 인코딩', 'my%20post'],
  ])('%s(%j) 는 거부한다', async (_name, value) => {
    const { isValidSlug } = await loadRules();

    expect(isValidSlug(value)).toBe(false);
  });
});
