import type { MediaUsageItem } from '@/lib/media/media-api';

const DELETED_NAME = '삭제된 항목';
const PROFILE_NAME = '프로필';

type OwnerType = MediaUsageItem['ownerType'];

const KIND_LABELS: Record<Exclude<OwnerType, 'profile'>, string> = {
  post: '글',
  post_draft: '수정본',
  project: '프로젝트',
  experience: '경력',
};

export type UsageTarget = {
  /** 종류 표시. 프로필은 없다. */
  kind: string | null;
  name: string;
  /** 이동 주소. 없어진 대상은 null(링크로 만들지 않는다). */
  href: string | null;
};

/** 글·수정본은 ownerId가 작업본 ID일 수 있어 글 ID(postId)로, 프로젝트는 ownerId로 간다. */
function hrefOf(usage: MediaUsageItem): string | null {
  switch (usage.ownerType) {
    case 'post':
    case 'post_draft':
      return usage.postId === null ? null : `/admin/posts/${usage.postId}`;
    case 'project':
      return `/admin/projects/${encodeURIComponent(usage.ownerId)}`;
    case 'experience':
      return '/admin/experiences';
    case 'profile':
      return '/admin/profile';
  }
}

/** 사용처 하나를 화면에 쓸 값(종류 표시·이름·이동 주소)으로 바꾼다. */
export function usageTargetOf(usage: MediaUsageItem): UsageTarget {
  if (usage.ownerType === 'profile') {
    return { kind: null, name: PROFILE_NAME, href: hrefOf(usage) };
  }
  const kind = KIND_LABELS[usage.ownerType];
  // 글·작업본·프로젝트·경력은 제목이 없으면 이미 지워진 대상이다.
  if (usage.title === null) return { kind, name: DELETED_NAME, href: null };
  return { kind, name: usage.title, href: hrefOf(usage) };
}
