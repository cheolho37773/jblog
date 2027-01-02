import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { CSRF_HEADER, CSRF_VALUE } from './fixtures/auth-http';
import { createTestSession, withAccess } from './fixtures/auth-session';
import { createPost } from './fixtures/public-read-data';
import {
  createRevalidateApp,
  eventById,
  FakeRevalidateTransport,
  loadServices,
  MS_PER_MINUTE,
  MS_PER_SECOND,
  seedEvent,
  sleep,
} from './fixtures/revalidate-app';
import {
  closeIntegrationDatabase,
  type IntegrationDatabase,
  prepareIntegrationDatabase,
  resetDatabase,
} from './support/integration-db';

// M3-04 ③ 독립 검증이 찾은 빈틈: 작업자와 관리 API의 경합, 예약 cron의 slug·상태 변경, JobState 동시 최초 생성,
// 개발 환경의 타이머·신호 즉시 처리. 구현 수정 없이 현재 동작을 고정한다.

const NOT_FOUND = 404;
const SEND_MS = 500;
const SIGNAL_WAIT_MS = 3000;
const POLL_MS = 25;
const PERIODIC_MS = [5 * MS_PER_SECOND, MS_PER_MINUTE, 60 * MS_PER_MINUTE];
// 조회 기록 정리(M6-01)도 1시간마다 돈다. 캐시 갱신 정리와 간격이 같아 함께 잡힌다.
const VIEW_LOG_CLEANUP_MS = 60 * MS_PER_MINUTE;
const ALL_PERIODIC_MS = [...PERIODIC_MS, VIEW_LOG_CLEANUP_MS];

describe('캐시 갱신 outbox 빈틈 보강 (실제 PostgreSQL)', () => {
  let db: IntegrationDatabase;
  let app: INestApplication;
  let transport: FakeRevalidateTransport;

  beforeAll(async () => {
    db = await prepareIntegrationDatabase();
    transport = new FakeRevalidateTransport();
    app = await createRevalidateApp(db.databaseUrl, transport);
  });

  afterAll(async () => {
    await app?.close();
    if (db) await closeIntegrationDatabase(db);
  });

  beforeEach(async () => {
    transport.reset();
    await resetDatabase(db.prisma);
  });

  describe('작업자가 행 잠금을 쥐고 전송하는 동안 관리 API', () => {
    it('같은 PENDING 행의 retry 는 기다리지 않고 404 이며 작업자는 정상 완료한다', async () => {
      const id = await seedEvent(db.prisma, { tags: ['post:busy'] });
      transport.delayMs = SEND_MS;
      const admin = await createTestSession(app);
      const running = loadServices(app).worker.runOnce();
      await sleep(SEND_MS / 5);

      const startedAt = Date.now();
      const response = await withAccess(
        request(app.getHttpServer()).post(`/api/admin/revalidate/events/${id}/retry`),
        admin.access,
      ).set(CSRF_HEADER, CSRF_VALUE);
      const elapsed = Date.now() - startedAt;

      expect(response.status).toBe(NOT_FOUND);
      expect(elapsed).toBeLessThan(SEND_MS);
      expect((await running).processed).toBe(1);
      expect((await eventById(db.prisma, id)).status).toBe('DONE');
    });

    it('전송 중에도 목록 조회는 막히지 않는다', async () => {
      await seedEvent(db.prisma);
      transport.delayMs = SEND_MS;
      const admin = await createTestSession(app);
      const running = loadServices(app).worker.runOnce();
      await sleep(SEND_MS / 5);

      const startedAt = Date.now();
      const response = await withAccess(
        request(app.getHttpServer()).get('/api/admin/revalidate/events'),
        admin.access,
      );

      expect(response.status).toBe(200);
      expect(Date.now() - startedAt).toBeLessThan(SEND_MS);
      await running;
    });

    it('같은 앱에서 겹친 runOnce 는 두 번째가 0 을 돌려주고 같은 이벤트를 다시 전송하지 않는다', async () => {
      await seedEvent(db.prisma, { tags: ['post:once'] });
      transport.delayMs = SEND_MS;
      const { worker } = loadServices(app);

      const [first, second] = await Promise.all([worker.runOnce(), worker.runOnce()]);

      expect(first.processed + second.processed).toBe(1);
      expect(transport.sentTags()).toEqual(['post:once']);
    });
  });

  describe('전송 성공 뒤 상태 갱신 전에 처리가 중단되면 (재전송 허용)', () => {
    it('전송 뒤 갱신이 실패해 트랜잭션이 되돌려지면 행은 PENDING 으로 남아 다음 처리에서 다시 전송된다', async () => {
      const id = await seedEvent(db.prisma, { tags: ['post:resend'] });
      const { worker } = loadServices(app);
      // 전송은 성공했지만 직후 DB 연결이 끊긴 상황을 흉내 낸다: 전송이 끝나면 오류를 던져 트랜잭션을 롤백시킨다.
      const crashAfterSend = new FakeRevalidateTransport();
      const crashed = await createRevalidateApp(db.databaseUrl, crashAfterSend);
      const originalSend = crashAfterSend.send.bind(crashAfterSend);
      crashAfterSend.send = async (tags: string[]) => {
        await originalSend(tags);
        throw new Error('전송 직후 프로세스 중단');
      };
      try {
        await loadServices(crashed).worker.runOnce();
      } finally {
        await crashed.close();
      }
      // 중단이 "실패"로 기록됐든(attempts+1) 안 됐든 행은 DONE 이 아니다. 같은 태그가 한 번 더 전송될 수 있다.
      expect((await eventById(db.prisma, id)).status).not.toBe('DONE');
      expect(crashAfterSend.calls).toHaveLength(1);

      await worker.runOnce(new Date(Date.now() + 10 * MS_PER_MINUTE));

      expect(transport.sentTags()).toEqual(['post:resend']);
      expect((await eventById(db.prisma, id)).status).toBe('DONE');
    });
  });

  describe('예약 발행 cron 의 글 상태·slug 변경', () => {
    it('예약 시각 전에 slug 가 바뀐 글은 지금(현재) slug 로 이벤트를 만든다', async () => {
      const lastRunAt = new Date();
      await db.prisma.jobState.create({ data: { key: 'scheduled_publish', value: lastRunAt } });
      const postId = await createPost(db.prisma, {
        slug: 'old-name',
        title: 't',
        publishedAt: new Date(lastRunAt.getTime() + 1000),
      });
      await db.prisma.post.update({ where: { id: postId }, data: { slug: 'new-name' } });
      await db.prisma.postSlug.updateMany({ where: { postId }, data: { isCurrent: false } });
      await db.prisma.postSlug.create({ data: { postId, slug: 'new-name', isCurrent: true } });

      await loadServices(app).scheduledPublish.runOnce(
        new Date(lastRunAt.getTime() + MS_PER_MINUTE),
      );

      const [row] = await db.prisma.revalidateEvent.findMany();
      expect([...(row?.tags ?? [])].sort()).toEqual(['post:new-name', 'posts']);
    });

    it('예약을 취소(비공개 DRAFT 전환)한 글은 시각이 지나도 이벤트가 없다', async () => {
      const lastRunAt = new Date();
      await db.prisma.jobState.create({ data: { key: 'scheduled_publish', value: lastRunAt } });
      const postId = await createPost(db.prisma, {
        slug: 'cancelled',
        title: 't',
        publishedAt: new Date(lastRunAt.getTime() + 1000),
      });
      await db.prisma.post.update({ where: { id: postId }, data: { status: 'DRAFT' } });

      const result = await loadServices(app).scheduledPublish.runOnce(
        new Date(lastRunAt.getTime() + MS_PER_MINUTE),
      );

      expect(result.created).toBe(0);
      expect(await db.prisma.revalidateEvent.count()).toBe(0);
    });

    it('JobState 가 없는 상태에서 cron 2개가 동시에 시작해도 오류 없이 이벤트가 중복되지 않는다', async () => {
      const now = new Date();
      await createPost(db.prisma, {
        slug: 'first-run',
        title: 't',
        publishedAt: new Date(now.getTime() - 10_000),
      });
      const { scheduledPublish } = loadServices(app);

      const results = await Promise.all([
        scheduledPublish.runOnce(now),
        scheduledPublish.runOnce(now),
      ]);

      expect(results[0].created + results[1].created).toBe(1);
      expect(await db.prisma.revalidateEvent.count()).toBe(1);
      expect(await db.prisma.jobState.count({ where: { key: 'scheduled_publish' } })).toBe(1);
    });
  });

  describe('태그 합치기', () => {
    it('한 이벤트 안에서 반복된 태그도 한 번만 보낸다', async () => {
      await seedEvent(db.prisma, { tags: ['posts', 'posts', 'post:a', 'post:a'] });

      await loadServices(app).worker.runOnce();

      expect([...(transport.calls[0] ?? [])].sort()).toEqual(['post:a', 'posts']);
    });
  });

  describe('개발 환경(NODE_ENV=development)의 타이머와 신호', () => {
    it('주기 타이머 4개(캐시 갱신 3개, 조회 기록 정리 1개)를 unref 로 만들고, 신호가 오면 주기를 기다리지 않고 처리하며, 종료 때 타이머를 지운다', async () => {
      const devTransport = new FakeRevalidateTransport();
      const intervals = jest.spyOn(global, 'setInterval');
      const clears = jest.spyOn(global, 'clearInterval');
      const devApp = await createRevalidateApp(db.databaseUrl, devTransport, {
        env: { NODE_ENV: 'development' },
      });
      try {
        const periodic = intervals.mock.results
          .map((result, index) => ({
            delay: intervals.mock.calls[index]?.[1],
            timer: result.value as NodeJS.Timeout,
          }))
          .filter(({ delay }) => PERIODIC_MS.includes(delay as number));
        expect(periodic.map(({ delay }) => delay).sort((a, b) => Number(a) - Number(b))).toEqual(
          [...ALL_PERIODIC_MS].sort((a, b) => a - b),
        );
        expect(periodic.every(({ timer }) => timer.hasRef() === false)).toBe(true);

        const id = await seedEvent(db.prisma, { tags: ['post:signal'] });
        loadServices(devApp).outbox.notifyCommitted();
        const deadline = Date.now() + SIGNAL_WAIT_MS;
        while (devTransport.calls.length === 0 && Date.now() < deadline) await sleep(POLL_MS);

        expect(devTransport.sentTags()).toEqual(['post:signal']);
        await sleep(100);
        expect((await eventById(db.prisma, id)).status).toBe('DONE');

        const timers = periodic.map(({ timer }) => timer);
        await devApp.close();
        for (const timer of timers) expect(clears).toHaveBeenCalledWith(timer);
      } finally {
        jest.restoreAllMocks();
        await devApp.close().catch(() => undefined);
      }
    }, 30_000);
  });
});
