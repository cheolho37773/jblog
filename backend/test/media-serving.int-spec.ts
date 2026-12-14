import type { INestApplication } from '@nestjs/common';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/bootstrap';
import { expectErrorShape } from './fixtures/error-body';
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

// MD1-04: GET·HEAD /uploads/{key} 는 운영·개발 모두 backend 가 응답한다(전역 prefix /api 밖, @Public).
// 키 형식 밖·경로 조작·없는 객체는 저장소를 거치지 않거나 null 이어서 404 MEDIA_NOT_FOUND 다.
// 시드 라우트(/uploads/seed/*)는 개발·테스트에서만 응답한다. 끝 '/' 정규화(M3-08 규약 1)는 그대로다.
// 이 파일은 자기만의 임시 UPLOAD_DIR 을 쓴다.

const OK = 200;
const CREATED = 201;
const NOT_FOUND = 404;
const CACHE_CONTROL_IMMUTABLE = 'public, max-age=31536000, immutable';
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
    expect(uploaded.body.url).toMatch(/^\/uploads\/\d{4}\/\d{2}\/[0-9a-f-]{36}\.webp$/);

    const response = await request(developmentApp.getHttpServer()).get(uploaded.body.url);

    expect(response.status).toBe(OK);
    expect(response.headers['content-type']).toContain('image/webp');
    expect(response.headers['content-disposition'] ?? '').not.toContain('attachment');
  });

  it('GET 응답 헤더: Content-Length 는 객체 크기, 캐시는 immutable 1년, nosniff, 본문은 저장된 바이트다', async () => {
    const uploaded = await upload(developmentApp, 'image');
    expect(uploaded.status).toBe(CREATED);
    const stored = readFileSync(join(uploadDir, uploaded.body.url.slice('/uploads/'.length)));

    const response = await request(developmentApp.getHttpServer()).get(uploaded.body.url);

    expect(response.status).toBe(OK);
    expect(response.headers['content-length']).toBe(String(stored.length));
    expect(response.headers['cache-control']).toBe(CACHE_CONTROL_IMMUTABLE);
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(Buffer.from(response.body).equals(stored)).toBe(true);
  });

  it('HEAD 는 같은 헤더에 본문이 없다', async () => {
    const uploaded = await upload(developmentApp, 'image');
    const stored = readFileSync(join(uploadDir, uploaded.body.url.slice('/uploads/'.length)));

    const response = await request(developmentApp.getHttpServer()).head(uploaded.body.url);

    expect(response.status).toBe(OK);
    expect(response.headers['content-type']).toContain('image/webp');
    expect(response.headers['content-length']).toBe(String(stored.length));
    expect(response.headers['cache-control']).toBe(CACHE_CONTROL_IMMUTABLE);
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.text ?? '').toBe('');
  });

  it('개발: docs/ 아래 PDF 는 application/pdf·Content-Disposition: attachment 로 서빙된다', async () => {
    const uploaded = await upload(developmentApp, 'document');
    expect(uploaded.status).toBe(CREATED);
    expect(uploaded.body.url).toMatch(/^\/uploads\/docs\/[0-9a-f-]{36}\.pdf$/);

    const response = await request(developmentApp.getHttpServer()).get(uploaded.body.url);

    expect(response.status).toBe(OK);
    expect(response.headers['content-type']).toContain('application/pdf');
    expect(response.headers['content-disposition']).toMatch(/^attachment/);
    expect(response.headers['cache-control']).toBe(CACHE_CONTROL_IMMUTABLE);
    expect(response.headers['x-content-type-options']).toBe('nosniff');
  });

  it('PDF 의 HEAD 도 attachment 헤더를 준다', async () => {
    const uploaded = await upload(developmentApp, 'document');

    const response = await request(developmentApp.getHttpServer()).head(uploaded.body.url);

    expect(response.status).toBe(OK);
    expect(response.headers['content-disposition']).toMatch(/^attachment/);
  });

  it('개발: 기존 시드 이미지 라우트(/uploads/seed)는 UPLOAD_DIR 과 상관없이 그대로 서빙된다', async () => {
    const [seedFile] = readdirSync(SEED_ASSETS_DIR).filter((name) => !name.startsWith('.'));

    const response = await request(developmentApp.getHttpServer()).get(`${SEED_UPLOAD}${seedFile}`);

    expect(response.status).toBe(OK);
  });

  it('운영: 시드 라우트(/uploads/seed)는 키 형식 밖이라 404 MEDIA_NOT_FOUND 다', async () => {
    const [seedFile] = readdirSync(SEED_ASSETS_DIR).filter((name) => !name.startsWith('.'));
    const path = `${SEED_UPLOAD}${seedFile}`;

    const response = await request(productionApp.getHttpServer()).get(path);

    expect(response.status).toBe(NOT_FOUND);
    expectErrorShape(response.body, { statusCode: NOT_FOUND, code: 'MEDIA_NOT_FOUND', path });
  });

  it('운영(NODE_ENV=production)에서도 같은 라우트로 이미지·PDF 가 200 과 같은 헤더로 서빙된다', async () => {
    // 운영 앱은 테스트 로그인이 없어 업로드는 개발 앱으로 하고, 같은 UPLOAD_DIR 의 파일을 운영 앱에서 요청한다.
    const image = await upload(developmentApp, 'image');
    const pdf = await upload(developmentApp, 'document');
    expect(image.status).toBe(CREATED);
    expect(pdf.status).toBe(CREATED);

    const imageResponse = await request(productionApp.getHttpServer()).get(image.body.url);
    const pdfResponse = await request(productionApp.getHttpServer()).get(pdf.body.url);
    const head = await request(productionApp.getHttpServer()).head(image.body.url);

    expect(imageResponse.status).toBe(OK);
    expect(imageResponse.headers['content-type']).toContain('image/webp');
    expect(imageResponse.headers['cache-control']).toBe(CACHE_CONTROL_IMMUTABLE);
    expect(imageResponse.headers['x-content-type-options']).toBe('nosniff');
    expect(pdfResponse.status).toBe(OK);
    expect(pdfResponse.headers['content-disposition']).toMatch(/^attachment/);
    expect(head.status).toBe(OK);
  });

  describe('404 MEDIA_NOT_FOUND (공통 오류 형식)', () => {
    const uuid = randomUUID();
    const cases: Array<[string, string]> = [
      ['없는 객체(이미지 키 형식)', `/uploads/2026/12/${uuid}.webp`],
      ['없는 객체(PDF 키 형식)', `/uploads/docs/${uuid}.pdf`],
      ['폴더 목록(/uploads/)', '/uploads/'],
      ['폴더 목록(/uploads/docs/)', '/uploads/docs/'],
      ['허용 확장자가 아닌 키', `/uploads/2026/12/${uuid}.png`],
      ['docs 아래 이미지 확장자', `/uploads/docs/${uuid}.webp`],
      ['연/월 자리 밖 키', `/uploads/26/1/${uuid}.webp`],
      ['..', `/uploads/2026/12/../../package.json`],
      ['인코딩된 %2e%2e', `/uploads/%2e%2e/%2e%2e/package.json`],
      ['인코딩된 슬래시와 ..', '/uploads/..%2f..%2fpackage.json'],
      ['중간 %2e%2e', `/uploads/2026/12/%2e%2e/%2e%2e/${uuid}.webp`],
      ['백슬래시', `/uploads/2026%5C12%5C${uuid}.webp`],
      ['백슬래시 이동', '/uploads/..%5C..%5Cpackage.json'],
      ['이중 인코딩', `/uploads/2026/12/%252e%252e/${uuid}.webp`],
    ];

    it.each(cases)('%s → 404 MEDIA_NOT_FOUND', async (_name, path) => {
      for (const app of [developmentApp, productionApp]) {
        const response = await request(app.getHttpServer()).get(path);

        expect({ path, status: response.status }).toEqual({ path, status: NOT_FOUND });
        expect(response.body.code).toBe('MEDIA_NOT_FOUND');
        expect(Object.keys(response.body).sort()).toEqual([
          'code',
          'message',
          'path',
          'statusCode',
          'timestamp',
        ]);
      }
    });

    it('없는 객체의 오류 본문은 공통 형식이고 path 는 요청 경로다', async () => {
      const path = `/uploads/2026/12/${uuid}.webp`;

      const response = await request(productionApp.getHttpServer()).get(path);

      expectErrorShape(response.body, { statusCode: NOT_FOUND, code: 'MEDIA_NOT_FOUND', path });
    });
  });

  it('PUBLIC_UPLOAD_BASE_URL 끝의 / 는 정규화한다: url 에 // 가 없고 그 주소로 서빙된다', async () => {
    const uploaded = await upload(slashApp, 'image');
    expect(uploaded.status).toBe(CREATED);

    expect(uploaded.body.url).toMatch(/^\/files\/\d{4}\/\d{2}\/[0-9a-f-]{36}\.webp$/);
    // 서빙은 항상 /uploads/{key} 다(D7: 저장소와 관계없이 같은 라우트). 같은 키가 그 주소로 200 이다.
    const key = uploaded.body.url.slice('/files/'.length);
    const response = await request(slashApp.getHttpServer()).get(`/uploads/${key}`);
    expect(response.status).toBe(OK);
  });
});
