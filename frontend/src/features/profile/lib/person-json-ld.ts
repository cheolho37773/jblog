import type { components } from '@/generated/api-types';

type ProfileDto = components['schemas']['ProfileDto'];
type PersonOptions = { siteUrl: string; description: string };

const ABOUT_PATH = '/about';

/**
 * About의 `Person` 구조화 데이터 (프론트엔드 §9).
 * 이메일·이력서 주소는 넣지 않는다: 검색 결과에 필요하지 않고, 기계가 모아 가기만 쉬워진다.
 */
export function buildPersonJsonLd(
  profile: ProfileDto,
  { siteUrl, description }: PersonOptions,
): Record<string, unknown> {
  const sameAs = profile.socialLinks.map((link) => link.url);
  return {
    '@context': 'https://schema.org',
    '@type': 'Person',
    name: profile.name,
    jobTitle: profile.title,
    description,
    url: new URL(ABOUT_PATH, siteUrl).toString(),
    ...(profile.avatarUrl && { image: new URL(profile.avatarUrl, siteUrl).toString() }),
    ...(sameAs.length > 0 && { sameAs }),
  };
}
