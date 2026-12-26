import { describe, expect, it } from 'vitest';

/**
 * M4-09 ① 선작성: 공용 미디어 주소 검사 lib/media/media-url.ts (지시서 동작 규약 16, 테스트 대상 인터페이스).
 * 프로필(profile-form.ts)에서 옮긴 것이다. 규칙은 서버 isAllowedUrl("media")과 같다: http(s) 절대 주소 또는 /uploads/ 경로, 500자 이하.
 * 프로필 쪽 세부 사례는 profile-form.spec.ts가 이미 본다. 여기서는 새 위치의 이름·값·같은 판정과 profile-form의 재내보내기만 본다.
 */

interface MediaUrlModule {
  URL_MAX_LENGTH: number;
  MEDIA_URL_ERROR: string;
  isHttpUrl(value: string): boolean;
  isMediaUrl(value: string): boolean;
  displayableMediaUrl(value: string): string | null;
}

const load = (): Promise<MediaUrlModule> => {
  const path = './media-url';
  return import(/* @vite-ignore */ path) as Promise<MediaUrlModule>;
};

describe('상수', () => {
  it('URL_MAX_LENGTH는 500, MEDIA_URL_ERROR는 규약 10의 문구다', async () => {
    const mod = await load();

    expect(mod.URL_MAX_LENGTH).toBe(500);
    expect(mod.MEDIA_URL_ERROR).toBe('http(s) 주소나 업로드한 파일 주소를 입력해 주세요.');
  });
});

describe('isHttpUrl', () => {
  it.each(['https://example.com', 'http://example.com/a?x=1#h', 'https://example.com:8443/a'])(
    '"%s"는 true',
    async (value) => {
      expect((await load()).isHttpUrl(value)).toBe(true);
    },
  );

  it.each(['', '/uploads/a.png', 'ftp://example.com', 'http:///x', 'https://?', 'example.com'])(
    '"%s"는 false(/uploads/ 경로는 http 주소가 아니다)',
    async (value) => {
      expect((await load()).isHttpUrl(value)).toBe(false);
    },
  );
});

describe('isMediaUrl', () => {
  it.each(['https://example.com/a.png', '/uploads/2026/12/한글.pdf', '  /uploads/a.png  '])(
    '"%s"는 true(앞뒤 공백은 뺀다)',
    async (value) => {
      expect((await load()).isMediaUrl(value)).toBe(true);
    },
  );

  it.each([
    '',
    'javascript:alert(1)',
    '//example.com',
    'HTTP://example.com',
    '/uploads/',
    '/x/uploads/a',
  ])('"%s"는 false', async (value) => {
    expect((await load()).isMediaUrl(value)).toBe(false);
  });
});

describe('displayableMediaUrl', () => {
  it('통과한 값은 앞뒤 공백을 뺀 값으로 돌려준다', async () => {
    expect((await load()).displayableMediaUrl('  https://example.com/a.png ')).toBe(
      'https://example.com/a.png',
    );
  });

  it('모양이 틀리거나 500자를 넘으면 null이다', async () => {
    const mod = await load();

    expect(mod.displayableMediaUrl('ftp://example.com')).toBeNull();
    expect(mod.displayableMediaUrl('')).toBeNull();
    expect(mod.displayableMediaUrl(`https://example.com/${'a'.repeat(481)}`)).toBeNull();
    expect(mod.displayableMediaUrl(`https://example.com/${'a'.repeat(480)}`)).not.toBeNull();
  });
});

describe('profile-form.ts 재내보내기 (규약 16)', () => {
  it('기존 경로로 import해도 같은 함수·값이다', async () => {
    const mod = await load();
    const path = '../../features/admin-profile/lib/profile-form';
    const profile = (await import(/* @vite-ignore */ path)) as Partial<MediaUrlModule>;

    expect(profile.isMediaUrl).toBe(mod.isMediaUrl);
    expect(profile.displayableMediaUrl).toBe(mod.displayableMediaUrl);
    expect(profile.URL_MAX_LENGTH).toBe(mod.URL_MAX_LENGTH);
    expect(profile.MEDIA_URL_ERROR).toBe(mod.MEDIA_URL_ERROR);
  });
});
