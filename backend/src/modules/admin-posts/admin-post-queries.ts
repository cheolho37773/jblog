import type { Prisma } from '../../generated/prisma/client';
import type { AdminPostListStatus } from './dto/admin-post-state';

// 목록 필터(§4.4). 예약 여부는 요청 시각 기준이다.
function statusFilter(status: AdminPostListStatus, now: Date): Prisma.PostWhereInput {
  switch (status) {
    case 'published':
      return { status: 'PUBLISHED', publishedAt: { lte: now } };
    case 'scheduled':
      return { status: 'PUBLISHED', publishedAt: { gt: now } };
    case 'draft':
      return { status: 'DRAFT' };
    case 'editing':
      return { draft: { isNot: null } };
    case 'all':
      return {};
  }
}

// 제목 부분 일치(대소문자 무시). 공백만이면 필터 없음.
function titleFilter(q: string | undefined): Prisma.PostWhereInput {
  const keyword = q?.trim() ?? '';
  if (keyword === '') return {};
  return { title: { contains: keyword, mode: 'insensitive' } };
}

export function buildListWhere(
  query: { status?: AdminPostListStatus; q?: string },
  now: Date,
): Prisma.PostWhereInput {
  return { AND: [statusFilter(query.status ?? 'all', now), titleFilter(query.q)] };
}

// 최근 수정 순. 시각이 같으면 id가 큰 쪽(나중에 만든 글)이 먼저다.
export const ADMIN_LIST_ORDER: Prisma.PostOrderByWithRelationInput[] = [
  { updatedAt: 'desc' },
  { id: 'desc' },
];
