import { isPossibleVersion } from '../../common/db/int4';
import { clearMediaUsages, draftOwner, postOwner } from '../media/media-usage.service';
import type { Tx } from './admin-post-transaction';
import { findDraftOf } from './post-drafts';

// 지울 글과 (있으면) 지킬 조건. expectedVersion을 주면 그 버전일 때만 지운다(조건을 DELETE 자체에 둔다, §5.8).
export interface PostDeletion {
  id: number;
  expectedVersion?: number;
}

// 글 하나를 지운다(§5.1 삭제). 글 삭제(remove)와 카테고리 삭제의 DELETE_POSTS가 같은 처리를 쓴다.
// - 작업본·태그 연결·조회 통계는 외래 키(Cascade)로 함께 지워진다.
// - slug 예약은 PostSlug.postId가 null이 되어(SetNull) 계속 남는다.
// - 미디어 사용처 표는 외래 키가 없어 글과 작업본 몫을 직접 지운다(M3-08 규약 6-a).
// 호출자는 글 행 잠금을 쥐고 있어야 한다. 그래야 지울 작업본의 ID가 이 사이에 바뀌지 않는다.
// 지웠으면 true, 조건(글 없음·버전 불일치)에 맞지 않아 지우지 않았으면 false.
export async function deletePost(tx: Tx, { id, expectedVersion }: PostDeletion): Promise<boolean> {
  if (expectedVersion !== undefined && !isPossibleVersion(expectedVersion)) return false;
  const draft = await findDraftOf(tx, id);
  const deleted = await tx.post.deleteMany({
    where: { id, ...(expectedVersion !== undefined && { version: expectedVersion }) },
  });
  if (deleted.count === 0) return false;
  await clearMediaUsages(tx, postOwner(id));
  if (draft !== null) await clearMediaUsages(tx, draftOwner(draft.id));
  return true;
}
