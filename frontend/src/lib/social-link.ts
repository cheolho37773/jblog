import type { components } from '@/generated/api-types';

export type SocialType = components['schemas']['SocialLinkDto']['type'];

type SocialLinkView = {
  /** 링크의 접근 가능한 이름(새 탭 안내는 링크가 덧붙인다) */
  label: string;
  /** `Icon`에 넘기는 이름 */
  icon: string;
};

// X의 아이콘 이름은 닫기(lucide `x`)와 겹치지 않게 `social-x`로 둔다. LinkedIn은 Icon에 직접 그린 모양이 있다.
const SOCIAL_LINK_VIEWS: Record<SocialType, SocialLinkView> = {
  github: { label: 'GitHub', icon: 'github' },
  linkedin: { label: 'LinkedIn', icon: 'linkedin' },
  x: { label: 'X', icon: 'social-x' },
  youtube: { label: 'YouTube', icon: 'youtube' },
  website: { label: '웹사이트', icon: 'globe' },
};

/** 소셜 링크 종류를 보여 줄 순서(관리자 선택 상자). */
export const SOCIAL_TYPES = Object.keys(SOCIAL_LINK_VIEWS) as SocialType[];

/** 소셜 링크 종류별 이름과 아이콘 (규약 8·9). */
export function describeSocialLink(type: SocialType): SocialLinkView {
  return SOCIAL_LINK_VIEWS[type];
}
