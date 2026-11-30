import type { Prisma } from '../../generated/prisma/client';

// 트랜잭션 단위 advisory lock의 키. Featured 지정 전용이며 다른 잠금과 값이 겹치지 않게 이 용도로만 쓴다.
const FEATURED_SLOT_LOCK_KEY = 5_730_001n;

// "Featured는 한 글만"(§5.1)은 DB 제약이 없어, 서로 다른 글을 동시에 지정하면 둘 다 켜질 수 있다.
// 지정하는 트랜잭션끼리 줄 세워 직렬화한다(커밋·롤백 때 자동 해제).
// 저장 잠금 순서는 Featured → 태그(post-tags.ts) → 글 행이다.
// 교착을 피하려고 반드시 그 트랜잭션의 첫 잠금으로 부른다: 글 행·태그 잠금을 잡은 뒤에 부르면,
// 서로 상대의 글 행을 기다리는 쪽과 이 잠금을 기다리는 쪽이 맞물릴 수 있다. M3-07 featured API도 이 함수를 쓴다.
export async function lockFeaturedSlot(tx: Prisma.TransactionClient): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${FEATURED_SLOT_LOCK_KEY}::bigint)`;
}
