import { isPossibleRowId } from '../../common/db/int4';
import { ERROR_CODES } from '../../common/errors/error-codes';
import type { PrismaService } from '../../prisma/prisma.service';
import { postConflict, postNotFound } from './admin-post-errors';
import { ADMIN_POST_INCLUDE, toAdminDetail } from './admin-post-mapper';
import type { Tx } from './admin-post-transaction';
import type { AdminPostDetailDto } from './dto/admin-post-response.dto';

export type ConflictCode =
  | typeof ERROR_CODES.VERSION_CONFLICT
  | typeof ERROR_CODES.POST_PUBLISHED_USE_DRAFT
  | typeof ERROR_CODES.POST_ALREADY_PUBLISHED
  | typeof ERROR_CODES.POST_NOT_PUBLISHED
  | typeof ERROR_CODES.POST_NOT_SCHEDULED
  | typeof ERROR_CODES.POST_CHANGED
  | typeof ERROR_CODES.DRAFT_EXISTS
  | typeof ERROR_CODES.DRAFT_REPLACED
  | typeof ERROR_CODES.DRAFT_BASE_OUTDATED;

const CONFLICT_MESSAGES: Record<ConflictCode, string> = {
  VERSION_CONFLICT: 'The post was changed by someone else',
  POST_PUBLISHED_USE_DRAFT: 'A published post must be edited through its draft',
  POST_ALREADY_PUBLISHED: 'The post is already published',
  POST_NOT_PUBLISHED: 'The post is not published',
  POST_NOT_SCHEDULED: 'The post is not scheduled',
  POST_CHANGED: 'The published post changed after editing started',
  DRAFT_EXISTS: 'The post has a draft',
  DRAFT_REPLACED: 'The draft was discarded or replaced',
  DRAFT_BASE_OUTDATED: 'The published post changed after the draft was created',
};

// 상태 판정(예약 여부)은 읽는 시각 기준이다.
export async function loadDetailOrThrow(
  db: Tx | PrismaService,
  id: number,
): Promise<AdminPostDetailDto> {
  if (!isPossibleRowId(id)) throw postNotFound();
  const row = await db.post.findUnique({ where: { id }, include: ADMIN_POST_INCLUDE });
  if (row === null) throw postNotFound();
  return toAdminDetail(row, new Date());
}

// 409에는 그 시점의 공개본·작업본(latest)을 실어 클라이언트가 비교·재시도하게 한다(§5.1).
export async function conflictWithLatest(tx: Tx, id: number, code: ConflictCode) {
  return postConflict(code, CONFLICT_MESSAGES[code], await loadDetailOrThrow(tx, id));
}
