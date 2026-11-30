import type { INestApplication } from '@nestjs/common';
import {
  BACKOFF_MS,
  BATCH_LIMIT,
  eventById,
  FakeRevalidateTransport,
  loadServices,
  MAX_ATTEMPTS,
  MS_PER_DAY,
  MS_PER_SECOND,
  createRevalidateApp,
  seedEvent,
  sleep,
  type RevalidateServices,
} from './fixtures/revalidate-app';
import {
  closeIntegrationDatabase,
  type IntegrationDatabase,
  prepareIntegrationDatabase,
  resetDatabase,
} from './support/integration-db';

// M3-04 캐시 갱신 outbox: 기록·작업자·재시작·정리 (지시서 동작 규약 1~5, 백엔드 §5.7-②③④, §5.8). 실제 PostgreSQL.
// 시간 경계는 runOnce(now)로 시험한다(실제로 기다리지 않는다). 전송은 가짜다.

const CLOCK_TOLERANCE_MS = 5 * MS_PER_SECOND;
const LAST_ERROR_MAX_LENGTH = 500;
const SEVEN_DAYS_MS = 7 * MS_PER_DAY;
const CONCURRENT_EVENTS = BATCH_LIMIT + 5;

describe('캐시 갱신 outbox 기록·작업자 (실제 PostgreSQL)', () => {
  let db: IntegrationDatabase;
  let app: INestApplication;
  let transport: FakeRevalidateTransport;
  let services: RevalidateServices;

  beforeAll(async () => {
    db = await prepareIntegrationDatabase();
    transport = new FakeRevalidateTransport();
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

  const count = () => db.prisma.revalidateEvent.count();

  describe('기록 (규약 1)', () => {
    it('트랜잭션이 커밋되면 PENDING 이벤트가 남고 nextAttemptAt 은 지금이다', async () => {
      const before = Date.now();

      await db.prisma.$transaction((tx) =>
        services.outbox.record(tx, { tags: ['posts', 'post:hello'], reason: 'publish' }),
      );

      const [row] = await db.prisma.revalidateEvent.findMany();
      expect(row?.status).toBe('PENDING');
      expect(row?.tags).toEqual(['posts', 'post:hello']);
      expect(row?.reason).toBe('publish');
      expect(row?.attempts).toBe(0);
      expect(row?.lastError).toBeNull();
      expect(row?.processedAt).toBeNull();
      expect(Math.abs((row?.nextAttemptAt.getTime() ?? 0) - before)).toBeLessThan(
        CLOCK_TOLERANCE_MS,
      );
    });

    it('트랜잭션이 롤백되면 이벤트가 남지 않는다 (콘텐츠 변경과 같은 운명)', async () => {
      const rollback = new Error('콘텐츠 변경 실패');

      await expect(
        db.prisma.$transaction(async (tx) => {
          await services.outbox.record(tx, { tags: ['posts'], reason: 'publish' });
          throw rollback;
        }),
      ).rejects.toBe(rollback);

      expect(await count()).toBe(0);
    });

    it('빈 태그 배열은 거부하고 이벤트를 만들지 않는다', async () => {
      await expect(
        db.prisma.$transaction((tx) => services.outbox.record(tx, { tags: [], reason: 'publish' })),
      ).rejects.toThrow();

      expect(await count()).toBe(0);
    });

    it('notifyCommitted 는 던지지 않는다 (신호 실패는 무시, 주기 처리가 결국 처리한다)', () => {
      expect(() => services.outbox.notifyCommitted()).not.toThrow();
    });
  });

  describe('처리 (규약 2·3)', () => {
    it('기한이 된 PENDING 의 태그를 중복 없이 합쳐 한 번 전송하고 모두 DONE·processedAt 으로 만든다', async () => {
      const ids = [
        await seedEvent(db.prisma, { tags: ['posts', 'post:a'] }),
        await seedEvent(db.prisma, { tags: ['posts', 'post:b'] }),
        await seedEvent(db.prisma, { tags: ['projects', 'post:a'] }),
      ];
      const now = new Date();

      const result = await services.worker.runOnce(now);

      expect(result.processed).toBe(3);
      expect(transport.calls).toHaveLength(1);
      expect([...(transport.calls[0] ?? [])].sort()).toEqual(
        ['post:a', 'post:b', 'posts', 'projects'].sort(),
      );
      for (const id of ids) {
        const row = await eventById(db.prisma, id);
        expect(row.status).toBe('DONE');
        expect(row.processedAt?.getTime()).toBe(now.getTime());
      }
    });

    it('처리할 이벤트가 없으면 전송하지 않고 processed 는 0이다', async () => {
      const result = await services.worker.runOnce();

      expect(result.processed).toBe(0);
      expect(transport.calls).toHaveLength(0);
    });

    it('nextAttemptAt 이 아직 미래인 PENDING 과 DONE·FAILED 는 건드리지 않는다', async () => {
      const now = new Date();
      const later = await seedEvent(db.prisma, {
        tags: ['later'],
        nextAttemptAt: new Date(now.getTime() + MS_PER_SECOND),
      });
      const done = await seedEvent(db.prisma, { tags: ['done'], status: 'DONE' });
      const failed = await seedEvent(db.prisma, {
        tags: ['failed'],
        status: 'FAILED',
        attempts: 5,
      });

      const result = await services.worker.runOnce(now);

      expect(result.processed).toBe(0);
      expect(transport.calls).toHaveLength(0);
      expect((await eventById(db.prisma, later)).status).toBe('PENDING');
      expect((await eventById(db.prisma, done)).status).toBe('DONE');
      expect((await eventById(db.prisma, failed)).status).toBe('FAILED');
    });

    it('nextAttemptAt 이 now 와 정확히 같은 이벤트는 처리한다 (<= now)', async () => {
      const now = new Date();
      await seedEvent(db.prisma, { tags: ['edge'], nextAttemptAt: now });

      const result = await services.worker.runOnce(now);

      expect(result.processed).toBe(1);
    });

    it(`한 번에 id 순으로 최대 ${BATCH_LIMIT}건만 가져온다`, async () => {
      const ids: string[] = [];
      for (let index = 0; index < CONCURRENT_EVENTS; index += 1) {
        ids.push(await seedEvent(db.prisma, { tags: [`post:${index}`] }));
      }

      const first = await services.worker.runOnce();

      expect(first.processed).toBe(BATCH_LIMIT);
      expect(transport.calls).toHaveLength(1);
      const statuses = await Promise.all(
        ids.map(async (id) => (await eventById(db.prisma, id)).status),
      );
      expect(statuses.slice(0, BATCH_LIMIT).every((status) => status === 'DONE')).toBe(true);
      expect(statuses.slice(BATCH_LIMIT).every((status) => status === 'PENDING')).toBe(true);

      const second = await services.worker.runOnce();

      expect(second.processed).toBe(CONCURRENT_EVENTS - BATCH_LIMIT);
    });
  });

  describe('실패·백오프 (규약 2)', () => {
    it('전송이 실패하면 attempts+1, 짧은 lastError, 5초 뒤 재시도로 PENDING 을 유지한다', async () => {
      const id = await seedEvent(db.prisma);
      const now = new Date();
      transport.failure = new Error('x'.repeat(LAST_ERROR_MAX_LENGTH * 10));

      await services.worker.runOnce(now);

      const row = await eventById(db.prisma, id);
      expect(row.status).toBe('PENDING');
      expect(row.attempts).toBe(1);
      expect(row.processedAt).toBeNull();
      expect(row.lastError).not.toBeNull();
      expect((row.lastError ?? '').length).toBeLessThanOrEqual(LAST_ERROR_MAX_LENGTH);
      expect(row.nextAttemptAt.getTime()).toBe(now.getTime() + BACKOFF_MS[0]!);
    });

    it('백오프 5초·30초·2분·10분을 지나고 5번째 실패에 FAILED 가 된다', async () => {
      const id = await seedEvent(db.prisma);
      transport.failure = new Error('web 응답 500');
      let now = new Date();

      for (let attempt = 1; attempt < MAX_ATTEMPTS; attempt += 1) {
        await services.worker.runOnce(now);
        const row = await eventById(db.prisma, id);
        expect({ attempt, status: row.status, attempts: row.attempts }).toEqual({
          attempt,
          status: 'PENDING',
          attempts: attempt,
        });
        const backoff = BACKOFF_MS[attempt - 1]!;
        expect(row.nextAttemptAt.getTime()).toBe(now.getTime() + backoff);

        // 간격이 지나기 직전에는 다시 시도하지 않는다.
        const callsBefore = transport.calls.length;
        await services.worker.runOnce(new Date(now.getTime() + backoff - 1));
        expect(transport.calls).toHaveLength(callsBefore);

        now = new Date(now.getTime() + backoff);
      }

      await services.worker.runOnce(now);

      const failed = await eventById(db.prisma, id);
      expect(failed.status).toBe('FAILED');
      expect(failed.attempts).toBe(MAX_ATTEMPTS);
      expect(failed.lastError).not.toBeNull();
      const callsAfterFail = transport.calls.length;

      // FAILED 는 더 이상 자동으로 처리하지 않는다.
      await services.worker.runOnce(new Date(now.getTime() + SEVEN_DAYS_MS));
      expect(transport.calls).toHaveLength(callsAfterFail);
    });

    it('실패한 뒤 전송이 살아나면 다음 시도에서 DONE 이 된다', async () => {
      const id = await seedEvent(db.prisma);
      const now = new Date();
      transport.failure = new Error('일시 장애');
      await services.worker.runOnce(now);
      transport.failure = null;

      const retryAt = new Date(now.getTime() + BACKOFF_MS[0]!);
      const result = await services.worker.runOnce(retryAt);

      expect(result.processed).toBe(1);
      const row = await eventById(db.prisma, id);
      expect(row.status).toBe('DONE');
      expect(row.processedAt?.getTime()).toBe(retryAt.getTime());
    });

    it('묶음 전송이 실패하면 묶음의 모든 행이 함께 attempts+1 된다', async () => {
      const ids = [
        await seedEvent(db.prisma, { tags: ['a'] }),
        await seedEvent(db.prisma, { tags: ['b'] }),
      ];
      transport.failure = new Error('실패');

      await services.worker.runOnce();

      for (const id of ids) expect((await eventById(db.prisma, id)).attempts).toBe(1);
    });
  });

  describe('재시작 (규약 4)', () => {
    it('앱이 다시 뜨면 남은 PENDING 을 이어서 처리한다', async () => {
      const firstTransport = new FakeRevalidateTransport();
      const firstApp = await createRevalidateApp(db.databaseUrl, firstTransport);
      const id = await seedEvent(db.prisma, { tags: ['posts', 'post:left-over'] });
      await firstApp.close();
      expect(firstTransport.calls).toHaveLength(0);

      const secondTransport = new FakeRevalidateTransport();
      const secondApp = await createRevalidateApp(db.databaseUrl, secondTransport);
      try {
        const result = await loadServices(secondApp).worker.runOnce();

        expect(result.processed).toBe(1);
        expect(secondTransport.sentTags().sort()).toEqual(['post:left-over', 'posts']);
        expect((await eventById(db.prisma, id)).status).toBe('DONE');
      } finally {
        await secondApp.close();
      }
    });

    it('실패 이력(attempts·nextAttemptAt)도 DB에 있어 재시작 뒤 이어진다', async () => {
      const failingTransport = new FakeRevalidateTransport();
      failingTransport.failure = new Error('실패');
      const firstApp = await createRevalidateApp(db.databaseUrl, failingTransport);
      const id = await seedEvent(db.prisma);
      const now = new Date();
      await loadServices(firstApp).worker.runOnce(now);
      await firstApp.close();

      const secondTransport = new FakeRevalidateTransport();
      const secondApp = await createRevalidateApp(db.databaseUrl, secondTransport);
      try {
        const worker = loadServices(secondApp).worker;
        expect((await worker.runOnce(now)).processed).toBe(0);

        const result = await worker.runOnce(new Date(now.getTime() + BACKOFF_MS[0]!));

        expect(result.processed).toBe(1);
        expect((await eventById(db.prisma, id)).status).toBe('DONE');
      } finally {
        await secondApp.close();
      }
    });
  });

  describe('동시 실행 (§5.8, 규약 2)', () => {
    it('같은 프로세스(같은 작업자)의 겹친 runOnce 는 같은 이벤트를 두 번 전송하지 않는다 (진행 중이면 건너뜀)', async () => {
      const ids: string[] = [];
      for (let index = 0; index < CONCURRENT_EVENTS; index += 1) {
        ids.push(await seedEvent(db.prisma, { tags: [`post:${index}`] }));
      }
      transport.delayMs = 100;

      const results = await Promise.all([services.worker.runOnce(), services.worker.runOnce()]);
      // 한도(20건) 때문에 남은 것은 한 번 더 돌려 모두 처리한다.
      let remaining = await db.prisma.revalidateEvent.count({ where: { status: 'PENDING' } });
      let extra = 0;
      while (remaining > 0) {
        extra += (await services.worker.runOnce()).processed;
        remaining = await db.prisma.revalidateEvent.count({ where: { status: 'PENDING' } });
      }

      const sent = transport.sentTags();
      expect(new Set(sent).size).toBe(sent.length);
      expect(sent.sort()).toEqual(ids.map((_, index) => `post:${index}`).sort());
      expect(results[0].processed + results[1].processed + extra).toBe(CONCURRENT_EVENTS);
      expect(await db.prisma.revalidateEvent.count({ where: { status: 'DONE' } })).toBe(
        CONCURRENT_EVENTS,
      );
    });

    it('같은 프로세스에서 겹친 runOnce 는 기다리지 않고 중복 전송도 없다', async () => {
      for (let index = 0; index < 4; index += 1) {
        await seedEvent(db.prisma, { tags: [`post:${index}`] });
      }
      transport.delayMs = 300;

      const startedAt = Date.now();
      await Promise.all([services.worker.runOnce(), services.worker.runOnce()]);

      // 두 번째 실행이 첫 실행의 잠금을 기다렸다 같은 행을 다시 처리하면 전송이 중복된다.
      const sent = transport.sentTags();
      expect(new Set(sent).size).toBe(sent.length);
      expect(Date.now() - startedAt).toBeLessThan(MS_PER_SECOND * 5);
    });
  });

  describe('프로세스 간 동시 실행 (§5.8, SKIP LOCKED, Codex r1 #3)', () => {
    it('같은 DB 를 쓰는 별도 앱의 작업자는 첫 작업자가 잠근 행을 건너뛰고 나머지만 처리한다', async () => {
      const total = BATCH_LIMIT + 5;
      for (let index = 0; index < total; index += 1) {
        await seedEvent(db.prisma, { tags: [`post:${index}`] });
      }
      const slowTransport = new FakeRevalidateTransport();
      slowTransport.delayMs = 1500;
      const otherTransport = new FakeRevalidateTransport();
      const slowApp = await createRevalidateApp(db.databaseUrl, slowTransport);
      const otherApp = await createRevalidateApp(db.databaseUrl, otherTransport);
      try {
        const first = loadServices(slowApp).worker.runOnce();
        // 첫 작업자가 20건을 잠그고 전송 중이 될 때까지 기다린다.
        while (slowTransport.calls.length === 0) await sleep(10);

        const startedAt = Date.now();
        const second = await loadServices(otherApp).worker.runOnce();
        const secondElapsed = Date.now() - startedAt;

        expect(second.processed).toBe(total - BATCH_LIMIT);
        expect(secondElapsed).toBeLessThan(1000);
        expect((await first).processed).toBe(BATCH_LIMIT);
        const all = [...slowTransport.sentTags(), ...otherTransport.sentTags()];
        expect(new Set(all).size).toBe(total);
        expect(all).toHaveLength(total);
        expect(await db.prisma.revalidateEvent.count({ where: { status: 'DONE' } })).toBe(total);
      } finally {
        await slowApp.close();
        await otherApp.close();
      }
    });
  });

  describe('정리 (규약 5)', () => {
    it('processedAt 이 7일 지난 DONE 만 삭제하고 FAILED·PENDING·최근 DONE 은 남긴다', async () => {
      const now = new Date();
      const old = new Date(now.getTime() - SEVEN_DAYS_MS - MS_PER_SECOND);
      const recent = new Date(now.getTime() - SEVEN_DAYS_MS + MS_PER_SECOND);
      const oldDone = await seedEvent(db.prisma, { status: 'DONE', processedAt: old });
      const recentDone = await seedEvent(db.prisma, { status: 'DONE', processedAt: recent });
      const oldFailed = await seedEvent(db.prisma, { status: 'FAILED', attempts: 5 });
      const oldPending = await seedEvent(db.prisma, { status: 'PENDING' });
      await db.prisma.revalidateEvent.updateMany({
        where: { id: { in: [BigInt(oldFailed), BigInt(oldPending)] } },
        data: { createdAt: old },
      });

      const result = await services.cleanup.runOnce(now);

      expect(result.deleted).toBe(1);
      const remaining = (await db.prisma.revalidateEvent.findMany({ select: { id: true } })).map(
        (row) => row.id.toString(),
      );
      expect(remaining.sort()).toEqual([recentDone, oldFailed, oldPending].sort());
      expect(remaining).not.toContain(oldDone);
    });

    it('지울 것이 없으면 deleted 는 0이다', async () => {
      await seedEvent(db.prisma, { status: 'DONE', processedAt: new Date() });

      expect((await services.cleanup.runOnce()).deleted).toBe(0);
    });
  });
});
