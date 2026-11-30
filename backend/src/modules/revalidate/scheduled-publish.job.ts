import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import type { Prisma } from '../../generated/prisma/client';
import {
  REASON_SCHEDULE_DUE,
  SCHEDULED_PUBLISH_FIRST_LOOKBACK_MS,
  SCHEDULED_PUBLISH_JOB_KEY,
  WORKER_TRANSACTION_OPTIONS,
} from './revalidate.constants';
import { RevalidateOutbox } from './revalidate-outbox.service';

// 예약 발행 시각이 지난 글의 캐시를 무효화한다(백엔드 §5.1·§5.7-③, M3-04 규약 6).
// 예약 글은 PUBLISHED + 미래 publishedAt이라 상태 변경이 없다. 시각이 지나는 순간 공개 목록에 나타나므로 이벤트만 남긴다.
@Injectable()
export class ScheduledPublishJob {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: RevalidateOutbox,
  ) {}

  async runOnce(now: Date = new Date()): Promise<{ created: number }> {
    const created = await this.prisma.$transaction(
      (tx) => this.recordDuePosts(tx, now),
      WORKER_TRANSACTION_OPTIONS,
    );
    if (created > 0) this.outbox.notifyCommitted();
    return { created };
  }

  private async recordDuePosts(tx: Prisma.TransactionClient, now: Date): Promise<number> {
    const lastRunAt = await this.lockLastRunAt(tx, now);
    // 잠금을 늦게 얻은 실행의 now가 앞선 실행보다 이를 수 있다. 그대로 진행하면 진행 지점이 과거로 되돌아가
    // 다음 실행이 이미 처리한 글의 이벤트를 다시 만든다. 처리할 구간이 없으니 아무것도 바꾸지 않고 끝낸다.
    if (now <= lastRunAt) return 0;
    const duePosts = await tx.post.findMany({
      where: { status: 'PUBLISHED', publishedAt: { gt: lastRunAt, lte: now } },
      select: { slug: true },
      orderBy: { id: 'asc' },
    });
    for (const { slug } of duePosts) {
      await this.outbox.record(tx, {
        tags: ['posts', `post:${slug}`],
        reason: REASON_SCHEDULE_DUE,
      });
    }
    await tx.jobState.update({ where: { key: SCHEDULED_PUBLISH_JOB_KEY }, data: { value: now } });
    return duePosts.length;
  }

  // 진행 지점 행을 잠가, 동시에 도는 실행이 같은 구간을 두 번 처리하지 못하게 한다(§5.8).
  // 행이 없으면 만든 뒤 잠근다. 동시 생성은 ON CONFLICT로 한쪽만 만들고 나머지는 잠금에서 기다린다.
  private async lockLastRunAt(tx: Prisma.TransactionClient, now: Date): Promise<Date> {
    const firstRunFrom = new Date(now.getTime() - SCHEDULED_PUBLISH_FIRST_LOOKBACK_MS);
    await tx.$executeRaw`
      INSERT INTO "JobState" ("key", "value", "updatedAt")
      VALUES (${SCHEDULED_PUBLISH_JOB_KEY}, ${firstRunFrom}, ${now})
      ON CONFLICT ("key") DO NOTHING`;
    const rows = await tx.$queryRaw<Array<{ value: Date }>>`
      SELECT "value" FROM "JobState" WHERE "key" = ${SCHEDULED_PUBLISH_JOB_KEY} FOR UPDATE`;
    return rows[0]!.value;
  }
}
