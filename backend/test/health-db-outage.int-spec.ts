import { connect, createServer, type AddressInfo, type Server, type Socket } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';
import { createLogCollector } from './fixtures/auth-http';
import { createAuthIntegrationEnv } from './fixtures/auth-integration-env';
import {
  closeIntegrationDatabase,
  type IntegrationDatabase,
  prepareIntegrationDatabase,
} from './support/integration-db';

// M5-08: 잘 동작하던 앱의 DB 연결이 끊기면 ready(/api/health)만 503이고 live는 200이다(플랫폼이 파드를 재시작하지 않게).
// 다시 연결되면 앱을 다시 띄우지 않아도 ready가 200으로 돌아온다. 처음부터 DB가 없는 경우는 health.e2e-spec.ts가 본다.
// 공용 DB를 멈추지 않으려고 앱과 DB 사이에 중계 서버를 두고 그것만 끊는다.
const HEALTH_PATH = '/api/health';
const HEALTH_LIVE_PATH = '/api/health/live';
const LOOPBACK = '127.0.0.1';
const DEFAULT_POSTGRES_PORT = 5432;
const RECOVERY_TIMEOUT_MS = 15_000;
const POLL_INTERVAL_MS = 200;
const TEST_TIMEOUT_MS = 30_000;

class DatabaseRelay {
  private readonly sockets = new Set<Socket>();
  private connected = true;

  private constructor(
    private readonly server: Server,
    readonly port: number,
  ) {}

  static async open(target: URL): Promise<DatabaseRelay> {
    const server = createServer();
    await new Promise<void>((resolve) => server.listen(0, LOOPBACK, resolve));
    const relay = new DatabaseRelay(server, (server.address() as AddressInfo).port);
    server.on('connection', (client) => relay.forward(client, target));
    return relay;
  }

  private forward(client: Socket, target: URL): void {
    this.track(client);
    if (!this.connected) {
      client.destroy();
      return;
    }
    const upstream = connect(Number(target.port || DEFAULT_POSTGRES_PORT), target.hostname);
    this.track(upstream);
    client.pipe(upstream).pipe(client);
    client.on('close', () => upstream.destroy());
    upstream.on('close', () => client.destroy());
  }

  private track(socket: Socket): void {
    this.sockets.add(socket);
    // 일부러 끊는 연결이라 오류는 정상이다. 처리하지 않으면 시험 프로세스가 죽는다.
    socket.on('error', () => undefined);
    socket.on('close', () => this.sockets.delete(socket));
  }

  cut(): void {
    this.connected = false;
    for (const socket of this.sockets) socket.destroy();
  }

  restore(): void {
    this.connected = true;
  }

  async close(): Promise<void> {
    this.cut();
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }
}

describe('동작 중 DB 연결이 끊겼을 때의 헬스체크', () => {
  let db: IntegrationDatabase | undefined;
  let relay: DatabaseRelay | undefined;
  let app: INestApplication | undefined;

  const statusOf = async (path: string) => (await request(app!.getHttpServer()).get(path)).status;

  async function waitForReady(): Promise<number> {
    const deadline = Date.now() + RECOVERY_TIMEOUT_MS;
    let status = await statusOf(HEALTH_PATH);
    while (status !== 200 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
      status = await statusOf(HEALTH_PATH);
    }
    return status;
  }

  beforeAll(async () => {
    db = await prepareIntegrationDatabase();
    const relayedUrl = new URL(db.databaseUrl);
    relay = await DatabaseRelay.open(new URL(db.databaseUrl));
    relayedUrl.hostname = LOOPBACK;
    relayedUrl.port = String(relay.port);
    app = await createApp(createAuthIntegrationEnv(relayedUrl.href), {
      logStream: createLogCollector().stream,
    });
    await app.init();
    await app.get(PrismaService).$queryRaw`SELECT 1`;
  }, TEST_TIMEOUT_MS);

  afterAll(async () => {
    await app?.close();
    await relay?.close();
    if (db) await closeIntegrationDatabase(db);
  });

  it(
    '끊기면 ready 503·live 200, 다시 이어지면 재시작 없이 ready 200이다',
    async () => {
      expect(await waitForReady()).toBe(200);

      relay!.cut();
      expect(await statusOf(HEALTH_PATH)).toBe(503);
      expect(await statusOf(HEALTH_LIVE_PATH)).toBe(200);

      relay!.restore();
      expect(await waitForReady()).toBe(200);
      expect(await statusOf(HEALTH_LIVE_PATH)).toBe(200);
    },
    TEST_TIMEOUT_MS,
  );
});
