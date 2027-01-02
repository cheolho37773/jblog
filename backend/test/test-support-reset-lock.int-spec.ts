import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { CSRF_HEADER, CSRF_VALUE } from './fixtures/auth-http';
import { createRevalidateApp, FakeRevalidateTransport, sleep } from './fixtures/revalidate-app';
import {
  closeIntegrationDatabase,
  type IntegrationDatabase,
  prepareIntegrationDatabase,
  resetDatabase,
} from './support/integration-db';

// M5-06c(#130): 초기화가 다른 요청의 트랜잭션과 겹쳐도 어느 쪽도 실패하지 않는다.
// 초기화는 모든 테이블을 차례로 배타 잠금하므로, 이미 한 테이블을 읽은 요청이 다음 테이블을 읽으려 하면 서로를 기다린다(교착).

const RESET_PATH = '/api/test-support/reset';
const NO_CONTENT = 204;
const INTERNAL_SERVER_ERROR = 500;
const SEED_POST_COUNT = 3;
const TEST_TIMEOUT_MS = 30_000;
const TRANSACTION_TIMEOUT_MS = 20_000;
const POLL_MS = 10;
// 초기화가 잠금을 기다리는 모습을 지켜보는 상한. 이 안에 보이지 않으면 시험의 전제가 깨진 것이다.
const WAIT_LIMIT_MS = 3_000;

const quoted = (table: string) => `"${table.replaceAll('"', '""')}"`;

describe('초기화와 다른 트랜잭션이 겹칠 때 (실제 PostgreSQL)', () => {
  let db: IntegrationDatabase;
  let app: INestApplication;

  beforeAll(async () => {
    db = await prepareIntegrationDatabase();
    app = await createRevalidateApp(db.databaseUrl, new FakeRevalidateTransport());
  }, TEST_TIMEOUT_MS);

  afterAll(async () => {
    await app?.close();
    if (db) await closeIntegrationDatabase(db);
  });

  beforeEach(async () => {
    await resetDatabase(db.prisma);
  });

  // supertest 요청은 then을 부를 때 나간다. 기다리지 않고 바로 보내려고 async 함수로 감싼다.
  const reset = async () =>
    request(app.getHttpServer()).post(RESET_PATH).set(CSRF_HEADER, CSRF_VALUE);

  // 초기화가 비우는 순서(pg_tables 순서)의 마지막 테이블. 이것을 먼저 읽어 두면 초기화가 앞 테이블을 다 잠근 뒤 여기서 기다린다.
  async function lastTable(): Promise<string> {
    const rows = await db.prisma.$queryRaw<Array<{ tablename: string }>>`
      SELECT tablename FROM pg_tables
      WHERE schemaname = current_schema() AND tablename <> '_prisma_migrations'`;
    return rows.at(-1)!.tablename;
  }

  // 배타 잠금을 기다리는 연결(초기화)이 이미 잠가 둔 테이블 하나를 돌려준다.
  async function tableHeldByWaitingReset(): Promise<string> {
    const deadline = Date.now() + WAIT_LIMIT_MS;
    while (Date.now() < deadline) {
      const rows = await db.prisma.$queryRaw<Array<{ relname: string }>>`
        SELECT c.relname FROM pg_locks held
        JOIN pg_locks waiting ON waiting.pid = held.pid AND NOT waiting.granted
        JOIN pg_class c ON c.oid = held.relation AND c.relkind = 'r'
        WHERE held.granted AND held.mode = 'AccessExclusiveLock'
          AND waiting.mode = 'AccessExclusiveLock'
          AND held.database = (SELECT oid FROM pg_database WHERE datname = current_database())
        LIMIT 1`;
      if (rows[0]) return rows[0].relname;
      await sleep(POLL_MS);
    }
    throw new Error('초기화가 잠금을 기다리는 상태가 되지 않았다');
  }

  it(
    '다른 요청이 읽는 중에 서로 기다리게 돼도 그 요청과 초기화가 모두 성공한다',
    async () => {
      const readFirst = await lastTable();
      let resetting: ReturnType<typeof reset> | undefined;

      const otherRequest = db.prisma.$transaction(
        async (tx) => {
          await tx.$queryRawUnsafe(`SELECT 1 FROM ${quoted(readFirst)} LIMIT 1`);
          resetting = reset();
          const heldByReset = await tableHeldByWaitingReset();
          await tx.$queryRawUnsafe(`SELECT 1 FROM ${quoted(heldByReset)} LIMIT 1`);
        },
        { timeout: TRANSACTION_TIMEOUT_MS },
      );

      await expect(otherRequest).resolves.toBeUndefined();
      expect((await resetting!).status).toBe(NO_CONTENT);
      expect(await db.prisma.post.count()).toBe(SEED_POST_COUNT);
    },
    TEST_TIMEOUT_MS,
  );

  it(
    '다른 트랜잭션이 테이블을 끝까지 놓지 않으면 무한히 기다리지 않고 500 이며, 데이터는 그대로다',
    async () => {
      expect((await reset()).status).toBe(NO_CONTENT);
      const category = await db.prisma.category.create({
        data: { name: '남은 카테고리', slug: 'kept', sortOrder: 99 },
      });
      const held = await lastTable();

      const status = await db.prisma.$transaction(
        async (tx) => {
          await tx.$queryRawUnsafe(`SELECT 1 FROM ${quoted(held)} LIMIT 1`);
          return (await reset()).status;
        },
        { timeout: TRANSACTION_TIMEOUT_MS },
      );

      expect(status).toBe(INTERNAL_SERVER_ERROR);
      expect(await db.prisma.category.count({ where: { id: category.id } })).toBe(1);
      expect((await reset()).status).toBe(NO_CONTENT);
    },
    TEST_TIMEOUT_MS,
  );
});
