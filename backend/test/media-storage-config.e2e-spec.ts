import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createApp } from '../src/bootstrap';
import { withAuthEnv } from './fixtures/auth-env';
import { discardLogs } from './fixtures/auth-http';
import { buildUnreachableDatabaseUrl } from './fixtures/database-url';
import { TEST_INTERNAL_KEY } from './fixtures/internal-key';

// MD1-04 설정: MEDIA_STORAGE(local·s3). 생략하면 local, 잘못된 값·s3·(local 인데) UPLOAD_DIR 없음은 부팅 실패.
// DB 없이 확인한다(접속하지 않는 주소).

const APP_TIMEOUT_MS = 20_000;
const NOT_FOUND = 404;
const MISSING_KEY_PATH = '/uploads/2026/12/00000000-0000-4000-8000-000000000000.webp';

function baseEnv(): Record<string, unknown> {
  return withAuthEnv({
    NODE_ENV: 'test',
    API_PORT: '4000',
    DATABASE_URL: buildUnreachableDatabaseUrl(),
    INTERNAL_API_KEY: TEST_INTERNAL_KEY,
  });
}

function withoutNames(env: Record<string, unknown>, ...names: string[]): Record<string, unknown> {
  const copy = { ...env };
  names.forEach((name) => delete copy[name]);
  return copy;
}

async function bootFails(env: Record<string, unknown>): Promise<string> {
  try {
    const app = await createApp(env, { logStream: discardLogs() });
    await app.init();
    await app.close();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error('부팅이 실패해야 하는데 성공했다');
}

describe('MEDIA_STORAGE 설정 (DB 없음)', () => {
  const opened: INestApplication[] = [];
  afterAll(async () => {
    await Promise.all(opened.map((app) => app.close()));
  });

  async function boot(env: Record<string, unknown>): Promise<INestApplication> {
    const app = await createApp(env, { logStream: discardLogs() });
    await app.init();
    opened.push(app);
    return app;
  }

  it(
    'MEDIA_STORAGE 를 생략하면 local 로 정상 부팅하고 /uploads/{key} 가 응답한다',
    async () => {
      const app = await boot(withoutNames(baseEnv(), 'MEDIA_STORAGE'));

      const response = await request(app.getHttpServer()).get(MISSING_KEY_PATH);

      expect(response.status).toBe(NOT_FOUND);
      expect(response.body.code).toBe('MEDIA_NOT_FOUND');
    },
    APP_TIMEOUT_MS,
  );

  it(
    'MEDIA_STORAGE=local 도 정상 부팅한다',
    async () => {
      const app = await boot({ ...baseEnv(), MEDIA_STORAGE: 'local' });

      const response = await request(app.getHttpServer()).get(MISSING_KEY_PATH);

      expect(response.status).toBe(NOT_FOUND);
    },
    APP_TIMEOUT_MS,
  );

  it.each(['gcs', 'LOCAL', 'disk', ''])(
    '잘못된 MEDIA_STORAGE(%j)는 부팅 실패이고 메시지에 이름이 있다',
    async (value) => {
      const message = await bootFails({ ...baseEnv(), MEDIA_STORAGE: value });

      expect(message).toContain('MEDIA_STORAGE');
    },
    APP_TIMEOUT_MS,
  );

  it(
    'MEDIA_STORAGE=s3 는 이 작업에서 구현하지 않아 부팅 실패이고 메시지에 MEDIA_STORAGE 가 있다',
    async () => {
      const message = await bootFails({ ...baseEnv(), MEDIA_STORAGE: 's3' });

      expect(message).toContain('MEDIA_STORAGE');
    },
    APP_TIMEOUT_MS,
  );

  it(
    'MEDIA_STORAGE=local(또는 생략)인데 UPLOAD_DIR 이 없으면 부팅 실패이고 메시지에 UPLOAD_DIR 이 있다',
    async () => {
      const omitted = await bootFails(withoutNames(baseEnv(), 'MEDIA_STORAGE', 'UPLOAD_DIR'));
      const explicit = await bootFails({
        ...withoutNames(baseEnv(), 'UPLOAD_DIR'),
        MEDIA_STORAGE: 'local',
      });

      expect(omitted).toContain('UPLOAD_DIR');
      expect(explicit).toContain('UPLOAD_DIR');
    },
    APP_TIMEOUT_MS,
  );
});
