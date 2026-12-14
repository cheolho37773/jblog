import type { Prisma } from '../../generated/prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import type { RevalidateOutbox, RevalidateRecord } from '../revalidate/revalidate-outbox.service';

export type Tx = Prisma.TransactionClient;
type RecordEvent = (record: RevalidateRecord) => Promise<void>;

// 한 트랜잭션 안에서 쓰는 도구 묶음: DB 클라이언트와 "같은 트랜잭션에 이벤트 남기기"
export interface Scope {
  tx: Tx;
  record: RecordEvent;
}

// 목록·상세 캐시 태그 둘 다 무효화한다(§5.7-③).
export function publicListAndPost(slug: string, reason: string): RevalidateRecord {
  return { tags: ['posts', `post:${slug}`], reason };
}

// 변경과 이벤트를 한 트랜잭션에 묶고, 커밋된 뒤에만 작업자에게 알린다(§5.7-②).
// 글 서비스와 작업본 서비스가 같은 규칙을 쓰도록 한곳에 둔다.
export async function runInTransaction<T>(
  prisma: PrismaService,
  outbox: RevalidateOutbox,
  work: (scope: Scope) => Promise<T>,
): Promise<T> {
  let recorded = false;
  const result = await prisma.$transaction((tx) =>
    work({
      tx,
      record: async (event) => {
        await outbox.record(tx, event);
        recorded = true;
      },
    }),
  );
  if (recorded) outbox.notifyCommitted();
  return result;
}
