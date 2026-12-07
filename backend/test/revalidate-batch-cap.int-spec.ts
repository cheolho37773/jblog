import type { INestApplication } from '@nestjs/common';
import {
  BACKOFF_MS,
  createRevalidateApp,
  eventById,
  FakeRevalidateTransport,
  loadServices,
  seedEvent,
  type RevalidateServices,
} from './fixtures/revalidate-app';
import {
  closeIntegrationDatabase,
  type IntegrationDatabase,
  prepareIntegrationDatabase,
  resetDatabase,
} from './support/integration-db';

// M3-17 Codex r2 지적 1: 작업자는 트랜잭션 하나(제한 20초) 안에서 태그 묶음을 차례로 보낸다. 요청 1번의 제한은
// 5초인데 묶음 수에 상한이 없으면 누적 전송 시간이 트랜잭션 제한을 넘어 DONE·실패 기록이 모두 저장되지 않는다.
// 고정할 동작 (r2 대응 기록):
//  ① outbox record 는 태그가 수신 한도(50)를 넘는 이벤트를 50개 이하 이벤트 여러 건으로 나눠 저장한다(같은 reason).
//  ② 작업자는 가져온 이벤트 중 앞(id 순)에서부터, 합친 고유 태그를 보내는 요청 수가 배치당 상한 이하인 만큼만 처리한다.
//     첫 이벤트는 항상 포함한다. 처리하지 않은 이벤트는 PENDING 그대로, attempts·nextAttemptAt 도 바꾸지 않는다.
//  ③ 상한 = ⌊(트랜잭션 제한 − 여유) ÷ 요청 1번 제한⌋ 이고 revalidate.constants.ts 에 이름 있는 상수로 둔다.

/** 수신 API(frontend/src/app/internal/revalidate/route.ts)의 MAX_TAGS 와 같은 값. D25 로 import 하지 않는다. */
const RECEIVER_MAX_TAGS_PER_REQUEST = 50;
/** 지연 시뮬레이션에서 요청 1번에 거는 시간. 실제 제한(5초)을 기다리지 않으려고 작게 둔다. */
const SIMULATED_SEND_DELAY_MS = 30;

interface RevalidateTimingConstants {
  maxSendsPerBatch: number;
  sendTimeoutMs: number;
  transactionTimeoutMs: number;
}

/**
 * 구현 상수를 늦게 불러온다. WORKER_MAX_SENDS_PER_BATCH·REVALIDATE_SEND_TIMEOUT_MS 는 r2 수정에서 export 될 예정이라
 * 정적 import 하면 tsc 가 깨진다(fixtures/revalidate-app.ts 의 loadServices 와 같은 방식). 없으면 여기서 던져
 * 테스트가 "상수 없음"으로 실패한다.
 */
function loadTimingConstants(): RevalidateTimingConstants {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- 아직 없는 export 를 늦게 읽는다
  const constants = require('../src/modules/revalidate/revalidate.constants') as Record<
    string,
    unknown
  >;
  const maxSendsPerBatch = constants.WORKER_MAX_SENDS_PER_BATCH;
  const sendTimeoutMs = constants.REVALIDATE_SEND_TIMEOUT_MS;
  const options = constants.WORKER_TRANSACTION_OPTIONS as { timeout?: unknown } | undefined;
  const transactionTimeoutMs = options?.timeout;
  if (typeof maxSendsPerBatch !== 'number') {
    throw new Error('revalidate.constants 에 WORKER_MAX_SENDS_PER_BATCH(number) export 가 없다');
  }
  if (typeof sendTimeoutMs !== 'number') {
    throw new Error('revalidate.constants 에 REVALIDATE_SEND_TIMEOUT_MS(number) export 가 없다');
  }
  if (typeof transactionTimeoutMs !== 'number') {
    throw new Error(
      'revalidate.constants 의 WORKER_TRANSACTION_OPTIONS.timeout 이 number 가 아니다',
    );
  }
  return { maxSendsPerBatch, sendTimeoutMs, transactionTimeoutMs };
}

/** n번째 호출(1부터)에서만 실패하는 가짜 전송. */
class FailOnCallTransport extends FakeRevalidateTransport {
  failOnCall: number | null = null;

  override async send(tags: string[]): Promise<void> {
    await super.send(tags);
    if (this.calls.length === this.failOnCall) throw new Error('web 응답 500 (묶음 실패)');
  }

  override reset(): void {
    super.reset();
    this.failOnCall = null;
  }
}

const tagsOf = (count: number, prefix: string): string[] =>
  Array.from({ length: count }, (_, index) => `${prefix}-${index}`);

const requestsFor = (uniqueTags: number): number =>
  Math.ceil(uniqueTags / RECEIVER_MAX_TAGS_PER_REQUEST);

/** 서로 겹치지 않는 태그 perEvent 개짜리 이벤트를 count 건 넣는다. id 순으로 돌려준다. */
async function seedDisjointEvents(
  db: IntegrationDatabase,
  count: number,
  perEvent: number,
): Promise<{ ids: string[]; tags: string[][] }> {
  const ids: string[] = [];
  const tags: string[][] = [];
  for (let event = 0; event < count; event += 1) {
    const own = tagsOf(perEvent, `post:cap-e${event}`);
    tags.push(own);
    ids.push(await seedEvent(db.prisma, { tags: own }));
  }
  return { ids, tags };
}

/** 처리 대상이 아니었던 이벤트가 넣은 그대로인지(상태·시도 횟수·다음 시도 시각·오류·처리 시각). */
async function expectUntouched(
  db: IntegrationDatabase,
  id: string,
  before: { nextAttemptAt: Date },
): Promise<void> {
  const row = await eventById(db.prisma, id);
  expect({
    id,
    status: row.status,
    attempts: row.attempts,
    nextAttemptAt: row.nextAttemptAt.getTime(),
    lastError: row.lastError,
    processedAt: row.processedAt,
  }).toEqual({
    id,
    status: 'PENDING',
    attempts: 0,
    nextAttemptAt: before.nextAttemptAt.getTime(),
    lastError: null,
    processedAt: null,
  });
}

describe('캐시 갱신: 배치당 요청 수 상한과 큰 이벤트 분할 저장 (M3-17 Codex r2 #1, 실제 PostgreSQL)', () => {
  let db: IntegrationDatabase;
  let app: INestApplication;
  let transport: FailOnCallTransport;
  let services: RevalidateServices;

  beforeAll(async () => {
    db = await prepareIntegrationDatabase();
    transport = new FailOnCallTransport();
    app = await createRevalidateApp(db.databaseUrl, transport);
    services = loadServices(app);
  });

  afterAll(async () => {
    await app?.close();
    if (db) await closeIntegrationDatabase(db);
  });

  beforeEach(async () => {
    transport.reset();
    await resetDatabase(db.prisma);
  });

  describe('상수: 한 배치의 최악 전송 시간이 트랜잭션 제한 안에 든다', () => {
    it('배치당 요청 상한은 1 이상이고, 상한 x 요청 1번 제한 < 작업자 트랜잭션 제한이다', () => {
      const { maxSendsPerBatch, sendTimeoutMs, transactionTimeoutMs } = loadTimingConstants();

      expect(Number.isInteger(maxSendsPerBatch)).toBe(true);
      expect(maxSendsPerBatch).toBeGreaterThanOrEqual(1);
      expect(maxSendsPerBatch * sendTimeoutMs).toBeLessThan(transactionTimeoutMs);
    });

    it('상한은 트랜잭션 제한을 요청 1번 제한으로 나눈 몫보다 작다(여유를 뺀 몫)', () => {
      const { maxSendsPerBatch, sendTimeoutMs, transactionTimeoutMs } = loadTimingConstants();

      expect(maxSendsPerBatch).toBeLessThan(transactionTimeoutMs / sendTimeoutMs);
    });
  });

  describe('outbox 기록: 수신 한도를 넘는 태그는 이벤트 여러 건으로 나눠 저장한다', () => {
    const REASON = 'cap_split_check';

    it.each([
      ['한도', RECEIVER_MAX_TAGS_PER_REQUEST, 1],
      ['한도 + 1', RECEIVER_MAX_TAGS_PER_REQUEST + 1, 2],
      ['한도 x 2 + 1', RECEIVER_MAX_TAGS_PER_REQUEST * 2 + 1, 3],
    ])(
      '태그 %s(%i개)를 record 하면 이벤트 %i건, 건마다 한도 이하·같은 reason·합집합 동일',
      async (_label, tagCount, expectedEvents) => {
        const tags = tagsOf(tagCount, 'post:record');

        await db.prisma.$transaction((tx) => services.outbox.record(tx, { tags, reason: REASON }));

        const events = await db.prisma.revalidateEvent.findMany({ orderBy: { id: 'asc' } });
        expect(events).toHaveLength(expectedEvents);
        for (const event of events) {
          expect(event.reason).toBe(REASON);
          expect(event.status).toBe('PENDING');
          expect(event.tags.length).toBeGreaterThanOrEqual(1);
          expect(event.tags.length).toBeLessThanOrEqual(RECEIVER_MAX_TAGS_PER_REQUEST);
        }
        const union = new Set(events.flatMap((event) => event.tags));
        expect([...union].sort()).toEqual([...tags].sort());
      },
    );

    it('분할 저장도 호출자 트랜잭션 안이라 롤백되면 나눈 이벤트가 모두 사라진다', async () => {
      const tags = tagsOf(RECEIVER_MAX_TAGS_PER_REQUEST * 2 + 1, 'post:rollback');

      await expect(
        db.prisma.$transaction(async (tx) => {
          await services.outbox.record(tx, { tags, reason: REASON });
          throw new Error('콘텐츠 변경 실패');
        }),
      ).rejects.toThrow('콘텐츠 변경 실패');

      expect(await db.prisma.revalidateEvent.count()).toBe(0);
    });
  });

  describe('작업자: 한 번의 runOnce 는 요청 수 상한 안의 앞쪽 이벤트만 처리한다', () => {
    it('태그 한도개짜리 이벤트(서로 겹치지 않음)가 상한보다 많으면 첫 runOnce 는 상한만큼만 보내고 그 이벤트만 DONE, 나머지는 그대로다', async () => {
      const { maxSendsPerBatch } = loadTimingConstants();
      const total = maxSendsPerBatch + 2;
      const { ids } = await seedDisjointEvents(db, total, RECEIVER_MAX_TAGS_PER_REQUEST);
      const seeded = await Promise.all(ids.map((id) => eventById(db.prisma, id)));
      const now = new Date();

      const result = await services.worker.runOnce(now);

      // 이벤트마다 요청 1번이 필요하므로 처리 수 = 요청 수 = 상한.
      expect(transport.calls.length).toBeLessThanOrEqual(maxSendsPerBatch);
      expect(transport.calls).toHaveLength(maxSendsPerBatch);
      expect(result.processed).toBe(maxSendsPerBatch);
      for (const call of transport.calls) {
        expect(call.length).toBeLessThanOrEqual(RECEIVER_MAX_TAGS_PER_REQUEST);
      }
      for (const id of ids.slice(0, maxSendsPerBatch)) {
        const row = await eventById(db.prisma, id);
        expect(row.status).toBe('DONE');
        expect(row.processedAt?.getTime()).toBe(now.getTime());
      }
      for (const [index, id] of ids.entries()) {
        if (index < maxSendsPerBatch) continue;
        await expectUntouched(db, id, seeded[index]!);
      }
    });

    it('runOnce 를 반복하면 모든 이벤트가 DONE 이 되고 매번 요청 수는 상한 이하, 태그는 빠짐없이 한 번씩 보낸다', async () => {
      const { maxSendsPerBatch } = loadTimingConstants();
      const total = maxSendsPerBatch + 2;
      const { ids, tags } = await seedDisjointEvents(db, total, RECEIVER_MAX_TAGS_PER_REQUEST);
      const sentPerRun: number[] = [];
      const allSent: string[] = [];

      // 무한 반복을 막는 안전 한도. 정상이면 ⌈total / 상한⌉ 번에 끝난다.
      const runLimit = total + 1;
      for (let run = 0; run < runLimit; run += 1) {
        transport.reset();
        const result = await services.worker.runOnce();
        if (result.processed === 0) break;
        sentPerRun.push(transport.calls.length);
        allSent.push(...transport.sentTags());
      }

      expect(sentPerRun).toHaveLength(Math.ceil(total / maxSendsPerBatch));
      for (const sent of sentPerRun) expect(sent).toBeLessThanOrEqual(maxSendsPerBatch);
      for (const id of ids) expect((await eventById(db.prisma, id)).status).toBe('DONE');
      expect([...allSent].sort()).toEqual(tags.flat().sort());
    });

    it('상한은 이벤트 수가 아니라 합친 고유 태그의 요청 수로 센다(작은 이벤트는 한 요청에 여러 건)', async () => {
      const { maxSendsPerBatch } = loadTimingConstants();
      // 이벤트당 고유 태그 30개: 이벤트 k건의 요청 수 = ⌈30k / 50⌉. 상한 안에 드는 최대 k 를 구한다.
      const perEvent = 30;
      const total = 20;
      let fitting = 1;
      while (fitting < total && requestsFor(perEvent * (fitting + 1)) <= maxSendsPerBatch) {
        fitting += 1;
      }
      expect(fitting).toBeGreaterThan(maxSendsPerBatch);
      const { ids } = await seedDisjointEvents(db, total, perEvent);

      const result = await services.worker.runOnce();

      expect(result.processed).toBe(fitting);
      expect(transport.calls.length).toBeLessThanOrEqual(maxSendsPerBatch);
      for (const [index, id] of ids.entries()) {
        const status = (await eventById(db.prisma, id)).status;
        expect({ index, status }).toEqual({ index, status: index < fitting ? 'DONE' : 'PENDING' });
      }
    });

    it('겹치는 태그는 중복을 빼고 세므로 같은 태그 한도개짜리 이벤트는 배치 한도까지 한 요청으로 모두 처리한다', async () => {
      const shared = tagsOf(RECEIVER_MAX_TAGS_PER_REQUEST, 'post:shared');
      const ids: string[] = [];
      for (let event = 0; event < 5; event += 1)
        ids.push(await seedEvent(db.prisma, { tags: shared }));

      const result = await services.worker.runOnce();

      expect(result.processed).toBe(ids.length);
      expect(transport.calls).toHaveLength(1);
      for (const id of ids) expect((await eventById(db.prisma, id)).status).toBe('DONE');
    });
  });

  describe('처리 지연 시뮬레이션: 한 배치의 누적 전송 시간', () => {
    it('요청마다 지연이 있어도 한 배치의 요청 수는 상한 이하이고, 최악(요청 1번 제한 x 요청 수)도 트랜잭션 제한 안이다', async () => {
      const { maxSendsPerBatch, sendTimeoutMs, transactionTimeoutMs } = loadTimingConstants();
      // r2 지적 예: PUBLISHED 글 200개 삭제 → 태그 201개. 분할 저장 뒤 이벤트 5건(한도 4건 + 1).
      const tags = ['posts', ...tagsOf(200, 'post:bulk')];
      await db.prisma.$transaction((tx) =>
        services.outbox.record(tx, { tags, reason: 'category_deleted' }),
      );
      transport.delayMs = SIMULATED_SEND_DELAY_MS;

      const sendsPerRun: number[] = [];
      for (let run = 0; run < tags.length; run += 1) {
        transport.calls.length = 0;
        const result = await services.worker.runOnce();
        if (result.processed === 0) break;
        sendsPerRun.push(transport.calls.length);
      }

      expect(sendsPerRun.length).toBeGreaterThan(1);
      for (const sends of sendsPerRun) {
        expect(sends).toBeLessThanOrEqual(maxSendsPerBatch);
        expect(sends * sendTimeoutMs).toBeLessThan(transactionTimeoutMs);
      }
      const statuses = await db.prisma.revalidateEvent.findMany({ select: { status: true } });
      expect(statuses.every(({ status }) => status === 'DONE')).toBe(true);
    });
  });

  describe('상한에 걸리는 배치에서 묶음이 실패하면', () => {
    it('처리 대상 이벤트만 attempts+1·백오프로 PENDING 이 되고, 대상이 아닌 이벤트는 그대로다', async () => {
      const { maxSendsPerBatch } = loadTimingConstants();
      const total = maxSendsPerBatch + 2;
      const { ids } = await seedDisjointEvents(db, total, RECEIVER_MAX_TAGS_PER_REQUEST);
      const seeded = await Promise.all(ids.map((id) => eventById(db.prisma, id)));
      // 상한 2 이상이면 두 번째 묶음에서, 1이면 첫 묶음에서 실패시킨다.
      transport.failOnCall = Math.min(2, maxSendsPerBatch);
      const now = new Date();

      await services.worker.runOnce(now);

      expect(transport.calls.length).toBeLessThanOrEqual(maxSendsPerBatch);
      for (const id of ids.slice(0, maxSendsPerBatch)) {
        const row = await eventById(db.prisma, id);
        expect(row.status).toBe('PENDING');
        expect(row.attempts).toBe(1);
        expect(row.lastError).not.toBeNull();
        expect(row.processedAt).toBeNull();
        expect(row.nextAttemptAt.getTime()).toBe(now.getTime() + BACKOFF_MS[0]!);
      }
      for (const [index, id] of ids.entries()) {
        if (index < maxSendsPerBatch) continue;
        await expectUntouched(db, id, seeded[index]!);
      }
    });

    it('실패 뒤 같은 시각의 다음 runOnce 는 백오프 중인 이벤트를 건너뛰고 대상이 아니던 이벤트를 처리한다', async () => {
      const { maxSendsPerBatch } = loadTimingConstants();
      const total = maxSendsPerBatch + 2;
      const { ids } = await seedDisjointEvents(db, total, RECEIVER_MAX_TAGS_PER_REQUEST);
      transport.failOnCall = 1;
      const now = new Date();
      await services.worker.runOnce(now);
      transport.reset();

      const result = await services.worker.runOnce(now);

      expect(result.processed).toBe(total - maxSendsPerBatch);
      for (const id of ids.slice(maxSendsPerBatch)) {
        expect((await eventById(db.prisma, id)).status).toBe('DONE');
      }
      for (const id of ids.slice(0, maxSendsPerBatch)) {
        const row = await eventById(db.prisma, id);
        expect(row.status).toBe('PENDING');
        expect(row.attempts).toBe(1);
      }
    });
  });
});
