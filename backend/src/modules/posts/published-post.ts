import { PostStatus, Prisma } from '../../generated/prisma/client';

// 공개 조건의 단일 정의(백엔드 §5.1-a): PUBLISHED 이면서 발행 시각이 지났고, 카테고리가 없거나 활성인 글만 공개한다.
// 초안·예약(미래 publishedAt)·비활성 카테고리의 글은 목록·상세·카운트·검색·이전/다음·관련 글 어디에도 나오면 안 되므로,
// 공개 조회는 반드시 이 조건을 거친다. 같은 조건을 Prisma 쿼리용과 raw SQL용으로 나란히 둔다.
//
// asOf(공개 기준 시각)는 요청당 한 번 정해 그 요청의 모든 조회에 같은 값을 넘긴다.
// 조회마다 시각을 새로 읽으면 예약 글의 발행 시각이 요청 도중 지나가, 같은 응답 안에서
// 목록·카운트·이웃 글이 서로 어긋난다. 누락을 막으려고 기본값 없는 필수 인자로 둔다.

// 카테고리 조건은 OR라서 AND 배열 안에 넣는다. 호출부가 이 객체를 펼친 뒤 같은 수준에 자기 OR를 더해도
// (예: 이전/다음 글의 시각 비교) 키가 겹쳐 한쪽 조건이 사라지는 일이 없다.
const IN_VISIBLE_CATEGORY: Prisma.PostWhereInput = {
  OR: [{ categoryId: null }, { category: { is: { isActive: true } } }],
};

export function publishedPostWhere(asOf: Date): Prisma.PostWhereInput {
  return { status: PostStatus.PUBLISHED, publishedAt: { lte: asOf }, AND: [IN_VISIBLE_CATEGORY] };
}

// 검색(raw SQL) 전용. FROM posts(별칭 없음)에 붙는 조건이다. asOf는 바인딩 파라미터다.
export function publishedPostSql(asOf: Date): Prisma.Sql {
  return Prisma.sql`status = 'PUBLISHED' AND published_at <= ${asOf}
    AND (category_id IS NULL
      OR EXISTS (SELECT 1 FROM categories WHERE categories.id = posts.category_id AND categories.is_active))`;
}

// 목록·이전/다음 글의 정렬. 같은 시각에 발행된 글은 id가 큰 쪽이 더 최근이다.
export const NEWEST_FIRST: Prisma.PostOrderByWithRelationInput[] = [
  { publishedAt: 'desc' },
  { id: 'desc' },
];
