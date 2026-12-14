import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import type { Prisma } from '../../generated/prisma/client';
import {
  BACKOFF_MS,
  LAST_ERROR_MAX_LENGTH,
  MAX_ATTEMPTS,
  WORKER_BATCH_LIMIT,
  WORKER_MAX_SENDS_PER_BATCH,
  WORKER_TRANSACTION_OPTIONS,
} from './revalidate.constants';
import { RevalidateSendError, RevalidateTransport } from './revalidate-transport';
import { splitTagsIntoRequests } from './revalidate-tag-chunks';

interface ClaimedEvent {
  id: bigint;
  tags: string[];
  attempts: number;
}

interface SendFailure {
  error: unknown;
  tagCount: number;
  now: Date;
}

// outbox의 PENDING 이벤트를 모아 web에 전송한다(백엔드 §5.7-③, M3-04 규약 2).
// 합친 태그가 수신 한도를 넘으면 묶음으로 나눠 차례로 보낸다(M3-17 Codex r1).
// 누적 전송 시간이 트랜잭션 제한을 넘지 않도록 배치마다 요청 수에 상한을 둔다(M3-17 Codex r2).
@Injectable()
export class RevalidateWorker {
  private readonly logger = new Logger(RevalidateWorker.name);
  // 같은 프로세스에서 실행이 겹치지 않게 한다. 다른 프로세스와는 SKIP LOCKED가 겹침을 막는다.
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly transport: RevalidateTransport,
  ) {}

  async runOnce(now: Date = new Date()): Promise<{ processed: number }> {
    if (this.running) return { processed: 0 };
    this.running = true;
    try {
      const processed = await this.prisma.$transaction(
        (tx) => this.processBatch(tx, now),
        WORKER_TRANSACTION_OPTIONS,
      );
      return { processed };
    } finally {
      this.running = false;
    }
  }

  private async processBatch(tx: Prisma.TransactionClient, now: Date): Promise<number> {
    const claimed = await this.claimDueEvents(tx, now);
    if (claimed.length === 0) return 0;

    // 상한에 들지 않은 이벤트는 갱신하지 않는다. 행 잠금만 잡혔다가 커밋 때 풀려 다음 실행이 처리한다.
    const events = takeEventsWithinSendCap(claimed);
    const tags = uniqueTagsOf(events);
    try {
      await this.sendInChunks(tags);
    } catch (error) {
      // 로그·실패 기록은 이번에 처리한 이벤트 기준이다. 일부 묶음이 이미 전송됐어도 재시도 때 전부 다시 보낸다.
      await this.recordFailure(tx, events, { error, tagCount: tags.length, now });
      return events.length;
    }
    await tx.revalidateEvent.updateMany({
      where: { id: { in: events.map((event) => event.id) } },
      data: { status: 'DONE', processedAt: now },
    });
    return events.length;
  }

  // 앞 묶음이 실패하면 예외가 그대로 올라가 남은 묶음은 보내지 않는다.
  private async sendInChunks(tags: string[]): Promise<void> {
    for (const chunk of splitTagsIntoRequests(tags)) {
      await this.transport.send(chunk);
    }
  }

  // 다른 작업자가 잡은 행은 건너뛰어, 같은 이벤트가 두 번 전송되지 않는다.
  private claimDueEvents(tx: Prisma.TransactionClient, now: Date): Promise<ClaimedEvent[]> {
    return tx.$queryRaw<ClaimedEvent[]>`
      SELECT id, tags, attempts FROM revalidate_events
      WHERE status = 'PENDING' AND next_attempt_at <= ${now}
      ORDER BY id LIMIT ${WORKER_BATCH_LIMIT}
      FOR UPDATE SKIP LOCKED`;
  }

  private async recordFailure(
    tx: Prisma.TransactionClient,
    events: ClaimedEvent[],
    failure: SendFailure,
  ): Promise<void> {
    const { error, tagCount, now } = failure;
    const lastError = describeFailure(error);
    const attemptNumber = Math.max(...events.map((event) => event.attempts)) + 1;
    this.logger.warn(
      `캐시 갱신 전송 실패: 태그 ${tagCount}개, ${attemptNumber}번째 시도, ${describeStatus(error)}`,
    );
    for (const event of events) {
      const attempts = event.attempts + 1;
      const exhausted = attempts >= MAX_ATTEMPTS;
      await tx.revalidateEvent.update({
        where: { id: event.id },
        data: {
          attempts,
          lastError,
          status: exhausted ? 'FAILED' : 'PENDING',
          ...(exhausted
            ? {}
            : { nextAttemptAt: new Date(now.getTime() + BACKOFF_MS[attempts - 1]!) }),
        },
      });
    }
  }
}

// id 순으로 앞에서부터, 합친 고유 태그를 보내는 요청 수가 상한 이하인 만큼만 고른다.
// 첫 이벤트는 항상 넣는다. outbox가 이벤트 1건을 요청 1번 분량으로 저장하므로 상한을 넘지 않는다.
function takeEventsWithinSendCap(events: ClaimedEvent[]): ClaimedEvent[] {
  const [first, ...rest] = events;
  if (first === undefined) return [];
  const taken = [first];
  for (const event of rest) {
    const candidate = [...taken, event];
    if (countRequestsFor(candidate) > WORKER_MAX_SENDS_PER_BATCH) break;
    taken.push(event);
  }
  return taken;
}

function uniqueTagsOf(events: ClaimedEvent[]): string[] {
  return [...new Set(events.flatMap((event) => event.tags))];
}

function countRequestsFor(events: ClaimedEvent[]): number {
  return splitTagsIntoRequests(uniqueTagsOf(events)).length;
}

// lastError는 관리 화면에 보이므로 짧게 자른다. 전송 오류는 비밀값 없이 만들어지지만 길이는 보장되지 않는다.
function describeFailure(error: unknown): string {
  const message = error instanceof Error ? error.message : '알 수 없는 전송 오류';
  return message.slice(0, LAST_ERROR_MAX_LENGTH);
}

function describeStatus(error: unknown): string {
  if (error instanceof RevalidateSendError && error.statusCode !== undefined) {
    return `상태 코드 ${error.statusCode}`;
  }
  return '응답 없음';
}
