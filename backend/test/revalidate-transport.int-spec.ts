import type { INestApplication } from '@nestjs/common';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createLogCollector } from './fixtures/auth-http';
import { DUMMY_REVALIDATE_VALUE } from './fixtures/revalidate-env';
import { createRevalidateApp, eventById, loadServices, seedEvent } from './fixtures/revalidate-app';
import {
  closeIntegrationDatabase,
  type IntegrationDatabase,
  prepareIntegrationDatabase,
  resetDatabase,
} from './support/integration-db';

// M3-04 기본 전송(규약 3)과 로그·lastError 의 비밀 보호(규약 10). 실제 web 이 아니라 이 파일이 띄우는 로컬 HTTP 서버로 받는다.
// 가짜 전송을 주입하지 않은 앱을 쓴다. 타임아웃(5초)은 실제로 기다려야 해서 시험하지 않는다.

const WARN_LEVEL = 40;
const SERVER_ERROR = 500;
const NOT_FOUND = 404;
const NO_CONTENT = 204;
const OK = 200;
const REVALIDATE_PATH = '/internal/revalidate';
const AUTH_HEADER_NAME = 'x-revalidate-secret';

interface Received {
  method: string | undefined;
  url: string | undefined;
  headers: IncomingHttpHeaders;
  body: string;
}

describe('기본 캐시 갱신 전송 (로컬 HTTP 서버)', () => {
  let db: IntegrationDatabase;
  let app: INestApplication;
  let server: Server;
  let otherServer: Server;
  let otherReceived: Received[];
  let redirectTarget: string;
  let received: Received[];
  let responseStatus: number;
  let logs: { output: () => string };

  beforeAll(async () => {
    db = await prepareIntegrationDatabase();
    server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        received.push({
          method: req.method,
          url: req.url,
          headers: req.headers,
          body: Buffer.concat(chunks).toString(),
        });
        res.statusCode = responseStatus;
        if (redirectTarget !== '') res.setHeader('Location', redirectTarget);
        // 비밀 헤더를 응답 본문에 되돌려 보내, 구현이 본문을 lastError·로그에 옮겨도 새지 않는지 본다.
        res.end(`echo ${String(req.headers[AUTH_HEADER_NAME])}`);
      });
    });
    // 리다이렉트 대상이 되는 다른 오리진(포트가 다르다). 여기에 요청이 오면 안 된다.
    otherServer = createServer((req, res) => {
      otherReceived.push({ method: req.method, url: req.url, headers: req.headers, body: '' });
      res.statusCode = OK;
      res.end('other');
    });
    await new Promise<void>((done) => otherServer.listen(0, '127.0.0.1', done));
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const { port } = server.address() as AddressInfo;
    const collector = createLogCollector();
    logs = collector;
    app = await createRevalidateApp(db.databaseUrl, undefined, {
      logStream: collector.stream,
      env: { WEB_REVALIDATE_URL: `http://127.0.0.1:${port}${REVALIDATE_PATH}` },
    });
  });

  afterAll(async () => {
    await app?.close();
    await new Promise<void>((done) => (server ? server.close(() => done()) : done()));
    await new Promise<void>((done) => (otherServer ? otherServer.close(() => done()) : done()));
    if (db) await closeIntegrationDatabase(db);
  });

  beforeEach(async () => {
    received = [];
    otherReceived = [];
    redirectTarget = '';
    responseStatus = OK;
    await resetDatabase(db.prisma);
  });

  it('WEB_REVALIDATE_URL 로 POST {"tags":[...]} 와 x-revalidate-secret 헤더를 보낸다', async () => {
    await seedEvent(db.prisma, { tags: ['posts', 'post:a'] });

    await loadServices(app).worker.runOnce();

    expect(received).toHaveLength(1);
    expect(received[0]?.method).toBe('POST');
    expect(received[0]?.url).toBe(REVALIDATE_PATH);
    expect(received[0]?.headers[AUTH_HEADER_NAME]).toBe(DUMMY_REVALIDATE_VALUE);
    expect(received[0]?.headers['content-type']).toContain('application/json');
    const body = JSON.parse(received[0]?.body ?? '{}') as { tags: string[] };
    expect(Object.keys(body)).toEqual(['tags']);
    expect([...body.tags].sort()).toEqual(['post:a', 'posts']);
  });

  it.each([OK, NO_CONTENT])('응답 %i(2xx)는 성공이라 DONE 이 된다', async (status) => {
    responseStatus = status;
    const id = await seedEvent(db.prisma);

    await loadServices(app).worker.runOnce();

    expect((await eventById(db.prisma, id)).status).toBe('DONE');
  });

  it.each([SERVER_ERROR, NOT_FOUND])(
    '응답 %i 는 실패라 attempts+1 이 되고 lastError·로그에 비밀값이 없다',
    async (status) => {
      responseStatus = status;
      const id = await seedEvent(db.prisma);

      await loadServices(app).worker.runOnce();

      const row = await eventById(db.prisma, id);
      expect(row.status).toBe('PENDING');
      expect(row.attempts).toBe(1);
      expect(row.lastError).not.toBeNull();
      expect(row.lastError).not.toContain(DUMMY_REVALIDATE_VALUE);
      expect(logs.output()).not.toContain(DUMMY_REVALIDATE_VALUE);
    },
  );

  it('전송 실패는 상태 코드를 담은 경고(warn) 로그를 남긴다', async () => {
    responseStatus = SERVER_ERROR;
    await seedEvent(db.prisma, { tags: ['posts', 'post:a'] });

    await loadServices(app).worker.runOnce();

    const warnLines = logs
      .output()
      .split('\n')
      .filter((line) => line.includes(`"level":${WARN_LEVEL}`));
    expect(warnLines.some((line) => line.includes(String(SERVER_ERROR)))).toBe(true);
  });

  it('web 에 연결할 수 없어도 던지지 않고 실패로 기록하며 비밀값을 남기지 않는다', async () => {
    const closedApp = await createRevalidateApp(db.databaseUrl, undefined, {
      env: { WEB_REVALIDATE_URL: 'http://127.0.0.1:9/internal/revalidate' },
    });
    try {
      const id = await seedEvent(db.prisma);

      await loadServices(closedApp).worker.runOnce();

      const row = await eventById(db.prisma, id);
      expect(row.attempts).toBe(1);
      expect(row.lastError).not.toContain(DUMMY_REVALIDATE_VALUE);
    } finally {
      await closedApp.close();
    }
  });

  it.each([301, 302, 307, 308])(
    '응답 %i 로 다른 오리진에 보내도 따라가지 않아 비밀 헤더가 가지 않고 실패로 기록된다 (Codex r1 #1)',
    async (status) => {
      const { port } = otherServer.address() as AddressInfo;
      redirectTarget = `http://127.0.0.1:${port}/elsewhere`;
      responseStatus = status;
      const id = await seedEvent(db.prisma);

      await loadServices(app).worker.runOnce();

      expect(received).toHaveLength(1);
      expect(otherReceived).toHaveLength(0);
      const row = await eventById(db.prisma, id);
      expect(row.status).not.toBe('DONE');
      expect(row.attempts).toBe(1);
      expect(row.lastError).not.toContain(DUMMY_REVALIDATE_VALUE);
    },
  );
});
