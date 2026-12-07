import type { Prisma } from '../../generated/prisma/client';
import type { Scope } from './admin-post-transaction';

export const REASON_FEATURED_CHANGED = 'featured_changed';

// 트랜잭션 단위 advisory lock의 키. Featured 지정 전용이며 다른 잠금과 값이 겹치지 않게 이 용도로만 쓴다.
const FEATURED_SLOT_LOCK_KEY = 5_730_001n;

// "Featured는 한 글만"(§5.1)은 DB 제약이 없어, 서로 다른 글을 동시에 지정하면 둘 다 켜질 수 있다.
// 지정하는 트랜잭션끼리 줄 세워 직렬화한다(커밋·롤백 때 자동 해제).
// 저장 잠금 순서는 Featured → 태그(post-tags.ts) → 글 행이다. 카테고리 삭제도 이 잠금을 첫 잠금으로 잡는다
// (advisory: Featured → 카테고리 구조 → 글 행 → 카테고리 행, category-deletion.ts). Featured 해제는 다른 글 행을
// 잠그므로, 삭제가 id 순으로 잡는 글 행과 순서가 엇갈려 교착하지 않게 둘을 이 잠금으로 줄 세운다.
// 교착을 피하려고 반드시 그 트랜잭션의 첫 잠금으로 부른다: 글 행·태그 잠금을 잡은 뒤에 부르면,
// 서로 상대의 글 행을 기다리는 쪽과 이 잠금을 기다리는 쪽이 맞물릴 수 있다. M3-07 featured API도 이 함수를 쓴다.
export async function lockFeaturedSlot(tx: Prisma.TransactionClient): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${FEATURED_SLOT_LOCK_KEY}::bigint)`;
}

// Featured는 한 글만 가진다(§5.1). 해제된 글이 공개 중이면 공개 Featured가 바뀐 것이므로
// 그 글의 version을 올리고 목록 캐시를 무효화한다.
// 상태 판정과 version 증가를 한 UPDATE로 한다: 미리 읽은 status는 그 사이 발행으로 낡을 수 있다.
// 행 잠금을 얻은 뒤의 최신 행으로 판정·반환하므로 RETURNING의 status가 실제로 갱신된 상태다.
export async function releaseOtherFeatured({ tx, record }: Scope, keepId: number): Promise<void> {
  const released = await tx.$queryRaw<Array<{ id: number; status: string }>>`
    UPDATE posts
    SET is_featured = false,
        version = version + CASE WHEN status = 'PUBLISHED' THEN 1 ELSE 0 END,
        updated_at = now()
    WHERE is_featured AND id <> ${keepId}
    RETURNING id, status::text AS status`;
  if (released.some((post) => post.status === 'PUBLISHED')) {
    await record({ tags: ['posts'], reason: REASON_FEATURED_CHANGED });
  }
}
