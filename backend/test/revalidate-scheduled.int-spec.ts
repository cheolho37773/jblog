import type { INestApplication } from '@nestjs/common';
import { createPost } from './fixtures/public-read-data';
import {
  createRevalidateApp,
  FakeRevalidateTransport,
  loadServices,
  MS_PER_MINUTE,
  MS_PER_SECOND,
  sleep,
  type RevalidateServices,
} from './fixtures/revalidate-app';
import {
  closeIntegrationDatabase,
  type IntegrationDatabase,
  prepareIntegrationDatabase,
  resetDatabase,
} from './support/integration-db';

// M3-04 예약 발행 cron (지시서 동작 규약 6, 백엔드 §5.1·§5.7-②·§5.8). 실제 PostgreSQL.
// 경계는 runOnce(now)로 시험한다. 구간은 (lastRunAt, now] 다.

const JOB_KEY = 'scheduled_publish';
const SCHEDULE_REASON = 'schedule_due';

describe('예약 발행 cron (실제 PostgreSQL)', () => {
  let db: IntegrationDatabase;
  let app: INestApplication;
  let services: RevalidateServices;

  beforeAll(async () => {
    db = await prepareIntegrationDatabase();
    app = await createRevalidateApp(db.databaseUrl, new FakeRevalidateTransport());
    services = loadServices(app);
  });

  afterAll(async () => {
    await app?.close();
    if (db) await closeIntegrationDatabase(db);
  });

  beforeEach(async () => {
    await resetDatabase(db.prisma);
  });

  const at = (base: Date, offsetMs: number) => new Date(base.getTime() + offsetMs);

  async function setLastRun(value: Date): Promise<void> {
    await db.prisma.jobState.create({ data: { key: JOB_KEY, value } });
  }

  async function lastRun(): Promise<Date | undefined> {
    return (await db.prisma.jobState.findUnique({ where: { key: JOB_KEY } }))?.value;
  }

  function events() {
    return db.prisma.revalidateEvent.findMany({ orderBy: { id: 'asc' } });
  }

  it('(lastRunAt, now] 에 든 PUBLISHED 글만 schedule_due 이벤트(posts·post:slug)를 만들고 JobState 를 now 로 올린다', async () => {
    const lastRunAt = new Date();
    const now = at(lastRunAt, MS_PER_MINUTE);
    await setLastRun(lastRunAt);
    await createPost(db.prisma, { slug: 'at-last-run', title: 'a', publishedAt: lastRunAt });
    await createPost(db.prisma, { slug: 'inside', title: 'b', publishedAt: at(lastRunAt, 30_000) });
    await createPost(db.prisma, { slug: 'at-now', title: 'c', publishedAt: now });
    await createPost(db.prisma, {
      slug: 'future',
      title: 'd',
      publishedAt: at(now, MS_PER_SECOND),
    });
    await createPost(db.prisma, {
      slug: 'draft-in-range',
      title: 'e',
      status: 'DRAFT',
      publishedAt: at(lastRunAt, 30_000),
    });

    const result = await services.scheduledPublish.runOnce(now);

    expect(result.created).toBe(2);
    const rows = await events();
    expect(rows).toHaveLength(2);
    expect(rows.every((row) => row.reason === SCHEDULE_REASON && row.status === 'PENDING')).toBe(
      true,
    );
    const tagSets = rows.map((row) => [...row.tags].sort()).sort();
    expect(tagSets).toEqual([
      ['post:at-now', 'posts'],
      ['post:inside', 'posts'],
    ]);
    expect((await lastRun())?.getTime()).toBe(now.getTime());
  });

  it('같은 now 로 다시 돌면 이벤트가 더 생기지 않는다 (lastRunAt 이 올라갔다)', async () => {
    const lastRunAt = new Date();
    const now = at(lastRunAt, MS_PER_MINUTE);
    await setLastRun(lastRunAt);
    await createPost(db.prisma, { slug: 'once', title: 'a', publishedAt: at(lastRunAt, 1000) });
    await services.scheduledPublish.runOnce(now);

    const second = await services.scheduledPublish.runOnce(now);

    expect(second.created).toBe(0);
    expect(await events()).toHaveLength(1);
  });

  it('미래 예약 글은 아직 이벤트가 없고, 시각이 지난 다음 실행에서 생긴다', async () => {
    const start = new Date();
    await setLastRun(start);
    const dueAt = at(start, 3 * MS_PER_MINUTE);
    await createPost(db.prisma, { slug: 'scheduled', title: 'a', publishedAt: dueAt });

    const early = await services.scheduledPublish.runOnce(at(start, MS_PER_MINUTE));
    expect(early.created).toBe(0);
    expect(await events()).toHaveLength(0);

    const late = await services.scheduledPublish.runOnce(at(dueAt, 1000));
    expect(late.created).toBe(1);
    expect((await events())[0]?.tags.sort()).toEqual(['post:scheduled', 'posts']);
  });

  it('JobState 가 없으면 now-1분을 시작점으로 만들고, 그 구간의 글만 처리한다', async () => {
    const now = new Date();
    await createPost(db.prisma, { slug: 'recent', title: 'a', publishedAt: at(now, -30_000) });
    await createPost(db.prisma, { slug: 'too-old', title: 'b', publishedAt: at(now, -90_000) });

    const result = await services.scheduledPublish.runOnce(now);

    expect(result.created).toBe(1);
    expect((await events())[0]?.tags.sort()).toEqual(['post:recent', 'posts']);
    expect((await lastRun())?.getTime()).toBe(now.getTime());
  });

  it('범위에 글이 없어도 JobState 는 now 로 올라간다', async () => {
    const lastRunAt = new Date();
    const now = at(lastRunAt, MS_PER_MINUTE);
    await setLastRun(lastRunAt);

    const result = await services.scheduledPublish.runOnce(now);

    expect(result.created).toBe(0);
    expect((await lastRun())?.getTime()).toBe(now.getTime());
  });

  it('cron 2개가 동시에 돌아도 같은 글의 이벤트가 중복되지 않는다 (§5.8, JobState 잠금)', async () => {
    const lastRunAt = new Date();
    const now = at(lastRunAt, MS_PER_MINUTE);
    await setLastRun(lastRunAt);
    for (const slug of ['due-1', 'due-2', 'due-3']) {
      await createPost(db.prisma, { slug, title: slug, publishedAt: at(lastRunAt, 10_000) });
    }

    const results = await Promise.all([
      services.scheduledPublish.runOnce(now),
      services.scheduledPublish.runOnce(now),
    ]);

    expect(results[0].created + results[1].created).toBe(3);
    const rows = await events();
    expect(rows).toHaveLength(3);
    const postTags = rows.flatMap((row) => row.tags.filter((tag) => tag.startsWith('post:')));
    expect(postTags.sort()).toEqual(['post:due-1', 'post:due-2', 'post:due-3']);
    expect((await lastRun())?.getTime()).toBe(now.getTime());
  });

  describe('실행 시각 역전 (Codex r1 #2)', () => {
    it('더 늦은 시각의 실행 뒤에 이른 시각으로 실행해도 JobState 가 과거로 돌아가지 않고 이벤트가 중복되지 않는다', async () => {
      const lastRunAt = new Date();
      const late = at(lastRunAt, MS_PER_MINUTE);
      const early = at(lastRunAt, 30_000);
      await setLastRun(lastRunAt);
      await createPost(db.prisma, { slug: 'once', title: 'a', publishedAt: at(lastRunAt, 45_000) });

      const first = await services.scheduledPublish.runOnce(late);
      const stale = await services.scheduledPublish.runOnce(early);
      const next = await services.scheduledPublish.runOnce(at(late, 30_000));

      expect([first.created, stale.created, next.created]).toEqual([1, 0, 0]);
      expect(await events()).toHaveLength(1);
      expect((await lastRun())?.getTime()).toBe(at(late, 30_000).getTime());
    });

    it('이른 시각의 실행이 JobState 를 늦게 잠가도 진행 지점이 뒤로 가지 않는다 (잠금 획득 순서 역전)', async () => {
      const lastRunAt = new Date();
      const late = at(lastRunAt, MS_PER_MINUTE);
      const early = at(lastRunAt, 30_000);
      await setLastRun(lastRunAt);
      await createPost(db.prisma, { slug: 'once', title: 'a', publishedAt: at(lastRunAt, 45_000) });
      let release: () => void = () => undefined;
      const released = new Promise<void>((done) => {
        release = done;
      });
      let locked: () => void = () => undefined;
      const lockHeld = new Promise<void>((done) => {
        locked = done;
      });
      // 별도 트랜잭션이 JobState 를 잠가 두는 동안 늦은 시각의 실행이 먼저, 이른 시각의 실행이 나중에 줄을 선다.
      const holder = db.prisma.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT "value" FROM "JobState" WHERE "key" = ${JOB_KEY} FOR UPDATE`;
          locked();
          await released;
        },
        { timeout: 20_000 },
      );
      await lockHeld;
      const lateRun = services.scheduledPublish.runOnce(late);
      await sleep(300);
      const earlyRun = services.scheduledPublish.runOnce(early);
      await sleep(300);

      release();
      await holder;
      const results = await Promise.all([lateRun, earlyRun]);

      expect(results[0].created + results[1].created).toBe(1);
      expect((await lastRun())?.getTime()).toBe(late.getTime());
      const next = await services.scheduledPublish.runOnce(at(late, 30_000));
      expect(next.created).toBe(0);
      expect(await events()).toHaveLength(1);
    });
  });
});
