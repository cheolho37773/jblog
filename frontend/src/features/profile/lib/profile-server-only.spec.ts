// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * M4-07a ① 선작성: 새 클라이언트 코드 없음, 조회 모듈은 server-only (지시서 규약 16·테스트 대상 인터페이스).
 * 이 작업이 새로 만드는 파일에는 'use client'가 없다(복사 버튼은 기존 CopyTextButton 재사용). 프로필 조회는 한 곳(profile-api)이고 Home도 그것을 쓴다.
 */

const SRC = path.resolve(__dirname, '../../..');
const NEW_FILES = [
  'features/profile/lib/profile-api.ts',
  'features/profile/lib/social-link.ts',
  'features/profile/components/SocialLinks.tsx',
  'features/profile/components/AuthorInfoBox.tsx',
  'features/profile/components/ExperienceSection.tsx',
  'features/profile/components/ContactSection.tsx',
  'app/(site)/about/page.tsx',
];
const USE_CLIENT = /^\s*['"]use client['"]/m;
const read = (file: string) => readFileSync(path.join(SRC, file), 'utf8');

describe('About이 새로 만든 파일', () => {
  it.each(NEW_FILES)("%s 에는 'use client'가 없다", (file) => {
    expect(read(file)).not.toMatch(USE_CLIENT);
  });

  it('조회 모듈 profile-api.ts는 server-only를 불러온다(브라우저 번들에 들어갈 수 없다)', () => {
    expect(read('features/profile/lib/profile-api.ts')).toMatch(/^import ['"]server-only['"];?$/m);
  });
});

describe('Home 프로필 조회는 profile-api를 쓴다 (동작은 그대로)', () => {
  it('load-home-portfolio.ts는 profile-api의 loadProfile을 쓰고 /api/profile을 직접 부르지 않는다', () => {
    const source = read('app/(site)/_home/load-home-portfolio.ts');

    expect(source).toMatch(/profile-api/);
    expect(source).not.toContain('/api/profile');
  });

  it('profile-api.ts가 프로필 없음(404 + PROFILE_NOT_FOUND) 판정을 가진다', () => {
    const source = read('features/profile/lib/profile-api.ts');

    expect(source).toContain('PROFILE_NOT_FOUND');
  });
});
