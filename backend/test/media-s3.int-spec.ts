import type { INestApplication } from '@nestjs/common';
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import type { AwsClientStub } from 'aws-sdk-client-mock';
import type { S3Client } from '@aws-sdk/client-s3';
import request from 'supertest';
import { createApp } from '../src/bootstrap';
import { createAuthIntegrationEnv } from './fixtures/auth-integration-env';
import { CSRF_HEADER, CSRF_VALUE, createLogCollector, waitForLog } from './fixtures/auth-http';
import { createTestSession, withAccess } from './fixtures/auth-session';
import { expectErrorShape } from './fixtures/error-body';
import { makeImage } from './fixtures/media-images';
import { withFailingMediaInserts } from './fixtures/media-app';
import {
  ALL_CREDENTIAL_STRINGS,
  installFakeBucket,
  mockS3,
  RW_ACCESS_ID,
  RW_CREDENTIAL_VALUE,
  s3Env,
  sdkError,
  TEST_S3_BUCKET,
} from './fixtures/s3-mock';
import {
  closeIntegrationDatabase,
  type IntegrationDatabase,
  prepareIntegrationDatabase,
  resetDatabase,
} from './support/integration-db';

// MD1-05: MEDIA_STORAGE=s3 로 앱을 띄우고(UPLOAD_DIR 없음) SDK 모의 객체 버킷으로 업로드 → 조회 → 삭제를 확인한다.
// 실제 PostgreSQL + 모의 S3. 실제 S3·MinIO·Garage 는 쓰지 않는다.
// 구현자 가정: 보상·일반 삭제 실패는 구조화 로그(warn)의 필드 key(객체 키)와 동작 이름(compensate | delete)을 남기고,
// 오류 원문(message)은 남기지 않는다(오류 이름만). 업로드 중 put 실패 로그에도 오류 원문(자격 정보·서명)을 넣지 않는다.

const OK = 200;
const CREATED = 201;
const NO_CONTENT = 204;
const NOT_FOUND = 404;
const SERVER_ERROR = 500;
const SERVICE_UNAVAILABLE = 503;
const UNAVAILABLE_CODE = 'MEDIA_STORAGE_UNAVAILABLE';
const CACHE_CONTROL_IMMUTABLE = 'public, max-age=31536000, immutable';
const UPLOAD_URL_PREFIX = '/uploads/';
const APP_TIMEOUT_MS = 30_000;
// 오류 원문에 자격 정보·서명이 들어 있는 상황을 흉내 낸다. 로그·응답에 이 문장이 나오면 안 된다.
const LEAKY_MESSAGE = `denied for ${RW_ACCESS_ID} with ${RW_CREDENTIAL_VALUE} X-Amz-Signature=0123456789abcdef`;
const LEAKY_FRAGMENTS = [...ALL_CREDENTIAL_STRINGS, 'X-Amz-Signature', '0123456789abcdef'];
const WARN_LEVEL = /"level":(40|"warn")/;

describe('S3 저장소 미디어 흐름 (실제 PostgreSQL + 모의 S3)', () => {
  let db: IntegrationDatabase;
  let app: INestApplication;
  let access: string;
  let s3Mock: AwsClientStub<S3Client>;
  let bucket: ReturnType<typeof installFakeBucket>;
  const logs = createLogCollector();

  beforeAll(async () => {
    db = await prepareIntegrationDatabase();
    const env: Record<string, unknown> = {
      ...createAuthIntegrationEnv(db.databaseUrl),
      ...s3Env(),
    };
    delete env.UPLOAD_DIR;
    s3Mock = mockS3();
    app = await createApp(env, { logStream: logs.stream });
    await app.init();
  }, APP_TIMEOUT_MS);

  afterAll(async () => {
    await app?.close();
    s3Mock?.restore();
    if (db) await closeIntegrationDatabase(db);
  });

  beforeEach(async () => {
    await resetDatabase(db.prisma);
    s3Mock.reset();
    bucket = installFakeBucket(s3Mock);
    // resetDatabase 가 세션 행도 지우므로 reset 뒤에 세션을 만든다(없으면 업로드가 401 이 된다).
    access = (await createTestSession(app)).access;
  });

  async function upload(): Promise<request.Response> {
    return withAccess(request(app.getHttpServer()).post('/api/admin/media'), access)
      .set(CSRF_HEADER, CSRF_VALUE)
      .field('kind', 'image')
      .attach('file', await makeImage('png', { width: 40, height: 30 }), {
        filename: 'a.png',
        contentType: 'image/png',
      });
  }

  // 성공 업로드가 전제인 테스트용: 401 같은 엉뚱한 이유로 통과하지 않도록 201 과 Put 1회를 먼저 확인한다.
  async function uploadOk(): Promise<request.Response> {
    const response = await upload();
    expect(response.status).toBe(CREATED);
    expect(s3Mock.commandCalls(PutObjectCommand)).toHaveLength(1);
    return response;
  }

  const keyOf = (url: string): string => url.slice(UPLOAD_URL_PREFIX.length);

  it('업로드하면 S3 에 PutObject(버킷·키·image/webp)가 나가고 media 행이 생기며 url 이 /uploads/{key} 다', async () => {
    const response = await uploadOk();

    expect(response.body.url).toMatch(/^\/uploads\/\d{4}\/\d{2}\/[0-9a-f-]{36}\.webp$/);
    const key = keyOf(response.body.url);
    const puts = s3Mock.commandCalls(PutObjectCommand);
    expect(puts).toHaveLength(1);
    expect(puts[0]?.args[0].input).toMatchObject({
      Bucket: TEST_S3_BUCKET,
      Key: key,
      ContentType: 'image/webp',
    });
    expect(bucket.has(key)).toBe(true);
    expect(await db.prisma.media.count({ where: { path: key } })).toBe(1);
  });

  it('업로드한 파일을 /uploads/{key} 로 조회하면 200 이고 저장한 본문과 헤더가 나간다(S3 주소 노출 없음)', async () => {
    const uploaded = await uploadOk();
    const key = keyOf(uploaded.body.url);

    const response = await request(app.getHttpServer()).get(uploaded.body.url).buffer(true);

    expect(response.status).toBe(OK);
    expect(response.headers['content-type']).toContain('image/webp');
    expect(response.headers['cache-control']).toBe(CACHE_CONTROL_IMMUTABLE);
    expect(response.headers['content-length']).toBe(String(bucket.get(key)?.body.length));
    expect(Buffer.from(response.body).equals(bucket.get(key)!.body)).toBe(true);
    expect(s3Mock.commandCalls(GetObjectCommand)[0]?.args[0].input).toEqual({
      Bucket: TEST_S3_BUCKET,
      Key: key,
    });
  });

  it('S3 에 없는 객체(NoSuchKey)는 404 MEDIA_NOT_FOUND 다', async () => {
    const path = '/uploads/2026/12/00000000-0000-4000-8000-000000000009.webp';

    const response = await request(app.getHttpServer()).get(path);

    expect(response.status).toBe(NOT_FOUND);
    expect(response.body.code).toBe('MEDIA_NOT_FOUND');
  });

  it('조회 중 S3 가 실패하면 503 MEDIA_STORAGE_UNAVAILABLE 이고 오류 원문은 응답에 없다', async () => {
    const path = '/uploads/2026/12/00000000-0000-4000-8000-000000000008.webp';
    s3Mock.on(GetObjectCommand).rejects(sdkError('InternalError', SERVER_ERROR, LEAKY_MESSAGE));

    const response = await request(app.getHttpServer()).get(path);

    expect(response.status).toBe(SERVICE_UNAVAILABLE);
    expectErrorShape(response.body, {
      statusCode: SERVICE_UNAVAILABLE,
      code: UNAVAILABLE_CODE,
      path,
    });
    LEAKY_FRAGMENTS.forEach((text) => expect(JSON.stringify(response.body)).not.toContain(text));
  });

  it('삭제하면 행이 지워지고 S3 에 DeleteObject 가 같은 키로 나가며 이후 조회는 404 다', async () => {
    const uploaded = await uploadOk();
    const key = keyOf(uploaded.body.url);

    const deleted = await withAccess(
      request(app.getHttpServer()).delete(`/api/admin/media/${uploaded.body.id}`),
      access,
    ).set(CSRF_HEADER, CSRF_VALUE);

    expect(deleted.status).toBe(NO_CONTENT);
    expect(s3Mock.commandCalls(DeleteObjectCommand)[0]?.args[0].input).toEqual({
      Bucket: TEST_S3_BUCKET,
      Key: key,
    });
    expect(bucket.has(key)).toBe(false);
    expect(await db.prisma.media.count()).toBe(0);
    expect((await request(app.getHttpServer()).get(uploaded.body.url)).status).toBe(NOT_FOUND);
  });

  it('업로드 중 S3 put 이 실패하면 503 이고 media 행이 없으며 삭제 명령도 나가지 않는다', async () => {
    s3Mock.on(PutObjectCommand).rejects(sdkError('InternalError', SERVER_ERROR, LEAKY_MESSAGE));

    const response = await upload();

    expect(response.status).toBe(SERVICE_UNAVAILABLE);
    expect(s3Mock.commandCalls(PutObjectCommand)).toHaveLength(1);
    expectErrorShape(response.body, {
      statusCode: SERVICE_UNAVAILABLE,
      code: UNAVAILABLE_CODE,
      path: '/api/admin/media',
    });
    LEAKY_FRAGMENTS.forEach((text) => expect(JSON.stringify(response.body)).not.toContain(text));
    expect(await db.prisma.media.count()).toBe(0);
    expect(s3Mock.commandCalls(DeleteObjectCommand)).toHaveLength(0);
  });

  it('put 실패 로그에도 오류 원문의 자격 정보·서명이 없다', async () => {
    s3Mock.on(PutObjectCommand).rejects(sdkError('InternalError', SERVER_ERROR, LEAKY_MESSAGE));

    const response = await upload();

    expect(response.status).toBe(SERVICE_UNAVAILABLE);
    expect(s3Mock.commandCalls(PutObjectCommand)).toHaveLength(1);
    LEAKY_FRAGMENTS.forEach((text) => expect(logs.output()).not.toContain(text));
  });

  it('DB 기록이 실패하면 방금 올린 객체를 보상 DeleteObject 로 지운다', async () => {
    const response = await withFailingMediaInserts(db.prisma, upload);

    expect(response.status).toBeGreaterThanOrEqual(SERVER_ERROR);
    const puts = s3Mock.commandCalls(PutObjectCommand);
    const deletes = s3Mock.commandCalls(DeleteObjectCommand);
    expect(puts).toHaveLength(1);
    expect(deletes).toHaveLength(1);
    expect(deletes[0]?.args[0].input).toEqual({
      Bucket: TEST_S3_BUCKET,
      Key: puts[0]?.args[0].input.Key,
    });
    expect(bucket.size).toBe(0);
    expect(await db.prisma.media.count()).toBe(0);
  });

  it('보상 삭제까지 실패하면 요청 오류는 그대로이고, 구조화 경고 로그에 key 와 compensate 가 남으며 자격 정보는 없다', async () => {
    s3Mock.on(DeleteObjectCommand).rejects(sdkError('AccessDenied', 403, LEAKY_MESSAGE));
    const before = logs.output().length;

    const response = await withFailingMediaInserts(db.prisma, upload);

    expect(response.status).toBeGreaterThanOrEqual(SERVER_ERROR);
    expect(s3Mock.commandCalls(PutObjectCommand)).toHaveLength(1);
    expect(s3Mock.commandCalls(DeleteObjectCommand)).toHaveLength(1);
    const key = String(s3Mock.commandCalls(PutObjectCommand)[0]?.args[0].input.Key);
    const written = (await waitForLog(logs.output, `"key":"${key}"`)).slice(before);
    const line = written.split('\n').find((entry) => entry.includes(`"key":"${key}"`)) ?? '';
    expect(line).not.toBe('');
    expect(line).toMatch(WARN_LEVEL);
    expect(line).toContain('compensate');
    expect(line).toContain('AccessDenied');
    LEAKY_FRAGMENTS.forEach((text) => expect(written).not.toContain(text));
  });

  it('일반 삭제 중 S3 삭제가 실패해도 204 이고, 구조화 경고 로그에 key 와 delete 가 남으며 자격 정보는 없다', async () => {
    const uploaded = await uploadOk();
    const key = keyOf(uploaded.body.url);
    s3Mock.on(DeleteObjectCommand).rejects(sdkError('AccessDenied', 403, LEAKY_MESSAGE));
    const before = logs.output().length;

    const deleted = await withAccess(
      request(app.getHttpServer()).delete(`/api/admin/media/${uploaded.body.id}`),
      access,
    ).set(CSRF_HEADER, CSRF_VALUE);

    expect(deleted.status).toBe(NO_CONTENT);
    expect(await db.prisma.media.count()).toBe(0);
    const written = (await waitForLog(logs.output, `"key":"${key}"`)).slice(before);
    const line = written.split('\n').find((entry) => entry.includes(`"key":"${key}"`)) ?? '';
    expect(line).not.toBe('');
    expect(line).toMatch(WARN_LEVEL);
    expect(line).toContain('delete');
    expect(line).toContain('AccessDenied');
    LEAKY_FRAGMENTS.forEach((text) => expect(written).not.toContain(text));
  });
});
