// 풀스택 E2E 최소 시드(M3-E 규약 1). 슬러그는 `fs-` 접두사로 다른 데이터와 구분한다.
// 발행일은 항상 과거라 reset 직후 공개 목록에 바로 나타난다.
const DAY_MS = 24 * 60 * 60 * 1000;

export const SEED_CATEGORIES = [
  { name: 'FS 개발', slug: 'fs-dev', sortOrder: 1 },
  { name: 'FS 일상', slug: 'fs-life', sortOrder: 2 },
] as const;

export interface SeedPost {
  slug: string;
  title: string;
  contentMd: string;
  status: 'PUBLISHED' | 'DRAFT';
  categorySlug: (typeof SEED_CATEGORIES)[number]['slug'];
  /** 현재 시각에서 며칠 전에 발행했는지. 초안은 null */
  publishedDaysAgo: number | null;
}

export const SEED_POSTS: readonly SeedPost[] = [
  {
    slug: 'fs-published-first',
    title: 'FS 발행 글 하나',
    contentMd: '# FS 발행 글 하나\n\n풀스택 E2E 시드 본문입니다.',
    status: 'PUBLISHED',
    categorySlug: 'fs-dev',
    publishedDaysAgo: 2,
  },
  {
    slug: 'fs-published-second',
    title: 'FS 발행 글 둘',
    contentMd: '# FS 발행 글 둘\n\n풀스택 E2E 시드 본문입니다.',
    status: 'PUBLISHED',
    categorySlug: 'fs-life',
    publishedDaysAgo: 1,
  },
  {
    slug: 'fs-draft',
    title: 'FS 초안',
    contentMd: '# FS 초안\n\n공개되지 않는 초안입니다.',
    status: 'DRAFT',
    categorySlug: 'fs-dev',
    publishedDaysAgo: null,
  },
];

export function publishedAtFor(post: SeedPost, now: Date): Date | null {
  if (post.publishedDaysAgo === null) return null;
  return new Date(now.getTime() - post.publishedDaysAgo * DAY_MS);
}
