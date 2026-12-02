import type { INestApplication } from '@nestjs/common';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import request from 'supertest';
import { createApp } from '../src/bootstrap';
import { createAuthIntegrationEnv } from './fixtures/auth-integration-env';
import { CSRF_HEADER, CSRF_VALUE, discardLogs } from './fixtures/auth-http';
import { createTestSession, withAccess } from './fixtures/auth-session';
import { makeImage, makePdf } from './fixtures/media-images';
import {
  closeIntegrationDatabase,
  type IntegrationDatabase,
  prepareIntegrationDatabase,
  resetDatabase,
} from './support/integration-db';

// M3-08 규약 1·7: 개발 서빙(NODE_ENV≠production 에서 UPLOAD_DIR 을 PUBLIC_UPLOAD_BASE_URL 로 서빙), 끝 '/' 정규화.
// 운영은 Nginx 가 맡으므로 api 에 라우트가 없다(404). 이 파일은 자기만의 임시 UPLOAD_DIR 을 쓴다.

const OK = 200;
const CREATED = 201;
const NOT_FOUND = 404;
const SEED_UPLOAD = '/uploads/seed/';
const SEED_ASSETS_DIR = resolve(__dirname, '../prisma/seed-assets');

describe('업로드 파일 개발 서빙 (실제 PostgreSQL)', () => {
  let db: IntegrationDatabase;
  let uploadDir: string;
  let developmentApp: INestApplication;
  let productionApp: INestApplication;
  let slashApp: INestApplication;

  const envFor = (nodeEnv: string, overrides: Record<string, unknown> = {}) => ({
    ...createAuthIntegrationEnv(db.databaseUrl),
    NODE_ENV: nodeEnv,
    UPLOAD_DIR: uploadDir,
    ...overrides,
  });

  async function start(env: Record<string, unknown>): Promise<INestApplication> {
    const app = await createApp(env, { logStream: discardLogs() });
    await app.init();
    return app;
  }

  async function upload(app: INestApplication, kind: 'image' | 'document') {
    const session = await createTestSession(app);
    const isImage = kind === 'image';
    return withAccess(request(app.getHttpServer()).post('/api/admin/media'), session.access)
      .set(CSRF_HEADER, CSRF_VALUE)
      .field('kind', kind)
      .attach('file', isImage ? await makeImage('png', { width: 80, height: 60 }) : makePdf(), {
        filename: isImage ? 'a.png' : 'cv.pdf',
        contentType: isImage ? 'image/png' : 'application/pdf',
      });
  }

  beforeAll(async () => {
    db = await prepareIntegrationDatabase();
    await resetDatabase(db.prisma);
    uploadDir = mkdtempSync(join(tmpdir(), 'jblog-serving-uploads-'));
    // 테스트 로그인(TestAuthModule)은 NODE_ENV=test 에서만 열린다. test 는 production 이 아니라 개발 서빙 대상이다(규약 7).
    developmentApp = await start(envFor('test'));
    productionApp = await start(envFor('production'));
    slashApp = await start(envFor('test', { PUBLIC_UPLOAD_BASE_URL: '/files/' }));
  });

  afterAll(async () => {
    await developmentApp?.close();
    await productionApp?.close();
    await slashApp?.close();
    if (db) await closeIntegrationDatabase(db);
    if (uploadDir) rmSync(uploadDir, { recursive: true, force: true });
  });

  it('개발: 업로드한 이미지가 응답 url 로 image/webp 로 서빙된다', async () => {
    const uploaded = await upload(developmentApp, 'image');
    expect(uploaded.status).toBe(CREATED);

    const response = await request(developmentApp.getHttpServer()).get(uploaded.body.url);

    expect(response.status).toBe(OK);
    expect(response.headers['content-type']).toContain('image/webp');
    expect(response.headers['content-disposition'] ?? '').not.toContain('attachment');
  });

  it('개발: docs/ 아래 PDF 는 Content-Disposition: attachment 로 서빙된다', async () => {
    const uploaded = await upload(developmentApp, 'document');
    expect(uploaded.status).toBe(CREATED);
    expect(uploaded.body.url).toMatch(/^\/uploads\/docs\/[0-9a-f-]{36}\.pdf$/);

    const response = await request(developmentApp.getHttpServer()).get(uploaded.body.url);

    expect(response.status).toBe(OK);
    expect(response.headers['content-disposition']).toMatch(/^attachment/);
  });

  it('개발: 기존 시드 이미지 라우트(/uploads/seed)는 UPLOAD_DIR 과 상관없이 그대로 서빙된다', async () => {
    const [seedFile] = readdirSync(SEED_ASSETS_DIR).filter((name) => !name.startsWith('.'));

    const response = await request(developmentApp.getHttpServer()).get(`${SEED_UPLOAD}${seedFile}`);

    expect(response.status).toBe(OK);
  });

  it('개발: UPLOAD_DIR 밖으로 나가는 경로와 폴더 목록은 서빙하지 않는다', async () => {
    const traversal = await request(developmentApp.getHttpServer()).get(
      '/uploads/..%2f..%2fpackage.json',
    );
    const listing = await request(developmentApp.getHttpServer()).get('/uploads/');
    const docsListing = await request(developmentApp.getHttpServer()).get('/uploads/docs/');

    expect(traversal.status).toBe(NOT_FOUND);
    expect(listing.status).toBe(NOT_FOUND);
    expect(docsListing.status).toBe(NOT_FOUND);
  });

  it('운영: 업로드 파일을 api 가 서빙하지 않는다(Nginx 담당) → 404', async () => {
    // 운영 앱은 테스트 로그인이 없어 업로드는 개발 앱으로 하고, 같은 UPLOAD_DIR 의 파일을 운영 앱에서 요청한다.
    const uploaded = await upload(developmentApp, 'image');
    expect(uploaded.status).toBe(CREATED);
    const served = await request(developmentApp.getHttpServer()).get(uploaded.body.url);
    expect(served.status).toBe(OK);

    const response = await request(productionApp.getHttpServer()).get(uploaded.body.url);

    expect(response.status).toBe(NOT_FOUND);
  });

  it('PUBLIC_UPLOAD_BASE_URL 끝의 / 는 정규화한다: url 에 // 가 없고 그 주소로 서빙된다', async () => {
    const uploaded = await upload(slashApp, 'image');
    expect(uploaded.status).toBe(CREATED);

    expect(uploaded.body.url).toMatch(/^\/files\/\d{4}\/\d{2}\/[0-9a-f-]{36}\.webp$/);
    const response = await request(slashApp.getHttpServer()).get(uploaded.body.url);
    expect(response.status).toBe(OK);
  });
});
