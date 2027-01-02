import { isPossibleRowId } from '../../common/db/int4';
import type { Tx } from './admin-post-transaction';
import { postNotFound } from './admin-post-errors';

export interface LockedPost {
  id: number;
  slug: string;
  status: 'DRAFT' | 'PUBLISHED';
  publishedAt: Date | null;
  version: number;
}

// 작업본을 다루는 요청(생성·재저장·발행·폐기·비공개)은 모두 이 잠금을 먼저 잡아 같은 글의 작업본 동작을
// 직렬화한다(§5.8). PostDraft를 행 잠금으로 막을 수 없는 "아직 없는 작업본"의 동시 생성도 이 잠금으로 막는다.
// advisory 잠금(Featured·태그)보다 뒤에 잡는다: 잠금 순서는 advisory → 글 행 → 작업본(featured-lock.ts 참고).
// 잠금을 얻은 뒤 읽은 값은 커밋 전까지 바뀌지 않으므로, 이 값으로 상태·버전을 판정해도 된다.
export async function lockPostRow(tx: Tx, id: number): Promise<LockedPost> {
  if (!isPossibleRowId(id)) throw postNotFound();
  const rows = await tx.$queryRaw<LockedPost[]>`
    SELECT id, slug, status::text AS status, published_at AS "publishedAt", version
    FROM posts WHERE id = ${id}
    FOR UPDATE`;
  const post = rows[0];
  if (post === undefined) throw postNotFound();
  return post;
}
