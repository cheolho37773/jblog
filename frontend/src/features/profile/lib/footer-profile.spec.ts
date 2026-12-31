import { describe, expect, it } from 'vitest';
import type { components } from '@/generated/api-types';

/**
 * M4-07b ① 선작성: 프로필 → Footer 값 변환 toFooterProfile (지시서 동작 규약 3·4).
 * - null이면 {} (소개 칸·연락처 카드가 모두 빠진다).
 * - about = 프로필 intro, contact.email = 이메일, contact.githubUrl = socialLinks의 첫 번째 github url(없으면 생략).
 * - 다른 소셜(x·linkedin·youtube·website)과 이력서·약력은 Footer에 넘기지 않는다.
 */

type ProfileDto = components['schemas']['ProfileDto'];
type FooterProfile = { about?: string; contact?: { email: string; githubUrl?: string } };

const MODULE_PATH = './footer-profile';

async function convert(profile: ProfileDto | null): Promise<FooterProfile> {
  const mod = (await import(/* @vite-ignore */ MODULE_PATH)) as {
    toFooterProfile: (value: ProfileDto | null) => FooterProfile;
  };
  return mod.toFooterProfile(profile);
}

const PROFILE: ProfileDto = {
  name: 'Dummy Kim',
  title: 'Backend Developer',
  headline: '더미 **헤드라인**',
  intro: '더미 소개 첫째 줄\n더미 소개 둘째 줄',
  bio: '더미 약력은 Footer에 가지 않는다.',
  email: 'dummy@example.com',
  avatarUrl: 'https://img.example.invalid/avatar.png',
  resumeUrl: 'https://resume.example.invalid/dummy.pdf',
  socialLinks: [
    { type: 'x', url: 'https://x.example.invalid/dummy' },
    { type: 'github', url: 'https://github.example.invalid/first' },
    { type: 'github', url: 'https://github.example.invalid/second' },
    { type: 'linkedin', url: 'https://linkedin.example.invalid/in/dummy' },
  ],
};

describe('toFooterProfile', () => {
  it('프로필이 없으면(null) 빈 객체다', async () => {
    expect(await convert(null)).toEqual({});
  });

  it('소개는 intro 그대로(줄바꿈 포함), 연락처는 이메일과 GitHub 주소다', async () => {
    const result = await convert(PROFILE);

    expect(result.about).toBe(PROFILE.intro);
    expect(result.contact?.email).toBe('dummy@example.com');
  });

  it('GitHub가 여럿이면 socialLinks 순서의 첫 번째를 쓴다', async () => {
    const result = await convert(PROFILE);

    expect(result.contact?.githubUrl).toBe('https://github.example.invalid/first');
  });

  it('GitHub가 없으면 githubUrl을 생략한다(다른 소셜 주소로 채우지 않는다)', async () => {
    const result = await convert({
      ...PROFILE,
      socialLinks: PROFILE.socialLinks.filter((link) => link.type !== 'github'),
    });

    expect(result.contact).toEqual({ email: 'dummy@example.com' });
    expect(result.contact?.githubUrl).toBeUndefined();
  });

  it('소셜이 0개여도 이메일 연락처는 남는다', async () => {
    const result = await convert({ ...PROFILE, socialLinks: [] });

    expect(result.contact).toEqual({ email: 'dummy@example.com' });
  });

  it('소개·약력·이력서·아바타·다른 소셜은 연락처에 섞지 않는다', async () => {
    const result = await convert(PROFILE);

    expect(Object.keys(result).sort()).toEqual(['about', 'contact']);
    expect(Object.keys(result.contact ?? {}).sort()).toEqual(['email', 'githubUrl']);
    const text = JSON.stringify(result);
    for (const leaked of [PROFILE.bio, PROFILE.resumeUrl!, PROFILE.avatarUrl!, 'x.example']) {
      expect(text).not.toContain(leaked);
    }
  });

  it('입력 프로필 객체를 바꾸지 않는다', async () => {
    const snapshot = JSON.stringify(PROFILE);

    await convert(PROFILE);

    expect(JSON.stringify(PROFILE)).toBe(snapshot);
  });
});
