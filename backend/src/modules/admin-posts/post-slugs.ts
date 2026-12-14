import type { Prisma } from '../../generated/prisma/client';
import { firstFreeSlugs, slugCandidates } from './slug';

type Db = Prisma.TransactionClient;

const SUGGESTION_COUNT = 3;

// 자동 slug 할당 전용 advisory lock 키. Featured·태그 키(featured-lock.ts, post-tags.ts)와 값이 달라야 한다.
const SLUG_ALLOCATION_LOCK_KEY = 5_730_003n;

// 자동 slug를 고르는 생성끼리 줄 세운다(트랜잭션이 끝나면 자동 해제). 후보 선택과 삽입이 한 덩어리로 직렬화돼
// 자동 요청끼리는 같은 후보를 고르지 않으므로 충돌·재시도가 생기지 않는다.
// 잠금 순서는 Featured → 태그 → slug → 글 행이다. 글 행을 잡은 뒤에는 부르지 않는다.
export async function lockSlugAllocation(db: Db): Promise<void> {
  await db.$executeRaw`SELECT pg_advisory_xact_lock(${SLUG_ALLOCATION_LOCK_KEY}::bigint)`;
}

// base와 base-N 꼴로 이미 예약된 slug. 현재 slug·이전 slug·삭제된 글의 slug를 모두 포함한다(PostSlug가 영구 예약).
async function reservedSlugsLike(db: Db, base: string): Promise<Set<string>> {
  const rows = await db.postSlug.findMany({
    where: { OR: [{ slug: base }, { slug: { startsWith: `${base}-` } }] },
    select: { slug: true },
  });
  return new Set(rows.map((row) => row.slug));
}

export async function isSlugReserved(db: Db, slug: string): Promise<boolean> {
  return (await db.postSlug.findUnique({ where: { slug }, select: { slug: true } })) !== null;
}

/** 직접 적은 slug가 예약돼 있을 때 알려 줄 대안: `<slug>-2`부터 비어 있는 값 3개. */
export async function suggestSlugs(db: Db, slug: string): Promise<string[]> {
  return firstFreeSlugs(slug, await reservedSlugsLike(db, slug), SUGGESTION_COUNT);
}

/** 자동 생성용: base가 비어 있으면 base, 아니면 -2, -3 … 중 첫 빈 값. */
export async function pickFreeSlug(db: Db, base: string): Promise<string> {
  const reserved = await reservedSlugsLike(db, base);
  for (const candidate of slugCandidates(base)) {
    if (!reserved.has(candidate)) return candidate;
  }
  throw new Error('unreachable: slug 후보는 끝나지 않는다');
}

/**
 * 글의 현재 slug를 바꾼다(§5.1). 발행한 적 없으면 이전 slug를 반납(행 삭제)하고,
 * 발행한 적 있으면 이전 slug를 redirect용으로 남긴다(isCurrent=false).
 */
export async function replaceCurrentSlug(
  db: Db,
  post: { id: number; slug: string; publishedAt: Date | null },
  newSlug: string,
): Promise<void> {
  const neverPublished = post.publishedAt === null;
  if (neverPublished) {
    await db.postSlug.delete({ where: { slug: post.slug } });
  } else {
    await db.postSlug.update({ where: { slug: post.slug }, data: { isCurrent: false } });
  }
  await db.postSlug.create({ data: { slug: newSlug, postId: post.id, isCurrent: true } });
}
