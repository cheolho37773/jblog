// 관리자 목록·상세의 글 상태. 공개 상태(PostStatus)와 달리 예약을 따로 나눈다.
// DRAFT = 한 번도 발행 안 함 · SCHEDULED = PUBLISHED + 미래 publishedAt (백엔드 §5.1)
export const ADMIN_POST_STATES = ['DRAFT', 'PUBLISHED', 'SCHEDULED'] as const;
export type AdminPostState = (typeof ADMIN_POST_STATES)[number];

export const ADMIN_POST_STATE_ENUM_NAME = 'AdminPostState';

// 목록 필터. editing = 공개본이 있고 작업본도 있는 글
export const ADMIN_POST_LIST_STATUSES = [
  'all',
  'published',
  'draft',
  'scheduled',
  'editing',
] as const;
export type AdminPostListStatus = (typeof ADMIN_POST_LIST_STATUSES)[number];
