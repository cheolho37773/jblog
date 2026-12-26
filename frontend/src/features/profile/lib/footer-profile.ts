import type { components } from '@/generated/api-types';

type ProfileDto = components['schemas']['ProfileDto'];

type FooterProfile = {
  about?: string;
  contact?: { email: string; githubUrl?: string };
};

/**
 * 프로필을 Footer 값으로 바꾼다 (UI §5.9). 소개 칸은 intro, 연락처 카드는 이메일 + 첫 GitHub 링크뿐이다.
 * 프로필이 없으면 빈 객체라 Footer가 해당 칸을 통째로 숨긴다.
 */
export function toFooterProfile(profile: ProfileDto | null): FooterProfile {
  if (!profile) return {};
  const github = profile.socialLinks.find((link) => link.type === 'github');
  return {
    about: profile.intro,
    contact: github ? { email: profile.email, githubUrl: github.url } : { email: profile.email },
  };
}
