import type { INestApplication } from '@nestjs/common';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { createApp } from '../src/bootstrap';
import { createViaApi, postPath } from './fixtures/admin-posts-app';
import { CSRF_HEADER, CSRF_VALUE, discardLogs } from './fixtures/auth-http';
import { createAuthIntegrationEnv } from './fixtures/auth-integration-env';
import { createTestSession, withAccess } from './fixtures/auth-session';
import {
  createMediaHarness,
  imageMarkdown,
  mediaPath,
  type MediaBody,
  type MediaHarness,
  seedMedia,
  storedFiles,
  urlOf,
  usedPathsOf,
} from './fixtures/media-app';
import { makeImage, makePdf, makeUndecodablePng } from './fixtures/media-images';
import {
  closeIntegrationDatabase,
  type IntegrationDatabase,
  prepareIntegrationDatabase,
  resetDatabase,
} from './support/integration-db';

// M3-08 독립 검증(보강): 구현 판단(파일 이름 UTF-8 복원, 픽셀 한도, 외부 호스트 URL 오인 방지,
// 글 삭제 잠금 순서, PUBLIC_UPLOAD_BASE_URL 정규화)과 잠금 순서 교착 여부를 확인한다. 실제 PostgreSQL.

const OK = 200;
const CREATED = 201;
const BAD_REQUEST = 400;
const NOT_FOUND = 404;
const SERVER_ERROR = 500;
const ROUNDS = 10;
// 구현 상수(5천만 화소)보다 큰 값: 헤더만 있는 PNG 라 메모리를 쓰지 않는다.
const OVER_PIXEL_LIMIT = { width: 8000, height: 7000 };

describe('M3-08 독립 검증 (실제 PostgreSQL)', () => {
  let h: MediaHarness;

  beforeAll(async () => {
    h = await createMediaHarness();
  });
  afterAll(async () => {
    await h?.close();
  });
  beforeEach(async () => {
    await h.reset();
  });

  describe('파일 이름·픽셀 한도', () => {
    it('한글 파일 이름은 깨지지 않고 그대로 저장된다', async () => {
      const response = await h.upload({
        file: makePdf(),
        filename: '이력서 최종.pdf',
        contentType: 'application/pdf',
        kind: 'document',
      });

      expect(response.status).toBe(CREATED);
      expect((response.body as MediaBody).originalName).toBe('이력서 최종.pdf');
      const row = await h.prisma.media.findFirstOrThrow();
      expect(row.originalName).toBe('이력서 최종.pdf');
    });

    it('파일 이름이 경로 구분자뿐이어도 500 이 아니고 이름에 구분자가 없다', async () => {
      const response = await h.upload({
        file: makePdf(),
        filename: 'dir/',
        contentType: 'application/pdf',
        kind: 'document',
      });

      expect(response.status).toBe(CREATED);
      expect((response.body as MediaBody).originalName).not.toMatch(/[/\\]/);
    });

    it('5천만 화소를 넘는 크기를 선언한 PNG 는 400 MEDIA_INVALID 이고 아무것도 남지 않는다', async () => {
      const response = await h.upload({
        file: makeUndecodablePng(OVER_PIXEL_LIMIT.width, OVER_PIXEL_LIMIT.height),
        filename: 'bomb.png',
        contentType: 'image/png',
        kind: 'image',
      });

      expect(response.status).toBe(BAD_REQUEST);
      expect(response.body.code).toBe('MEDIA_INVALID');
      expect(storedFiles()).toEqual([]);
      expect(await h.prisma.media.count()).toBe(0);
    });

    it('한도 안의 큰 이미지(4000x4000)는 2000x2000 으로 줄어 성공한다', async () => {
      const response = await h.upload({
        file: await makeImage('png', { width: 4000, height: 4000 }),
        filename: 'big.png',
        contentType: 'image/png',
        kind: 'image',
      });

      expect(response.status).toBe(CREATED);
      expect(response.body).toMatchObject({ width: 2000, height: 2000 });
    });
  });

  describe('URL 판별', () => {
    it('쿼리·해시가 붙은 업로드 URL 도 사용처로 기록한다', async () => {
      const media = await seedMedia(h.prisma);
      const created = await createViaApi(h, {
        title: 'query',
        contentMd: `![a](${urlOf(media.path)}?w=100) <img src="${urlOf(media.path)}#x">`,
      });

      expect(await usedPathsOf(h.prisma, 'post', created.post.id)).toEqual([media.path]);
    });

    it('상대 기준(/uploads)에서는 다른 호스트의 같은 경로(https://other.example/uploads/…)도 사용처로 기록한다 (Codex r4 결정: 넉넉한 기록)', async () => {
      const media = await seedMedia(h.prisma);
      const created = await createViaApi(h, {
        title: 'foreign',
        contentMd: `![a](https://other.example${urlOf(media.path)}) 일반 글자${urlOf(media.path)}`,
      });

      expect(await usedPathsOf(h.prisma, 'post', created.post.id)).toEqual([media.path]);
    });

    it('글 id 가 달라도 사용처는 섞이지 않는다(작업본 id 와 글 id 는 구분된다)', async () => {
      const media = await seedMedia(h.prisma);
      const first = await createViaApi(h, { title: 'a', contentMd: imageMarkdown(media.path) });
      await createViaApi(h, { title: 'b', contentMd: '없음' });

      expect(await usedPathsOf(h.prisma, 'post_draft', first.post.id)).toEqual([]);
      expect(await usedPathsOf(h.prisma, 'post', first.post.id)).toEqual([media.path]);
    });
  });

  describe('잠금 순서 (교착 없음)', () => {
    it(`글 삭제·미디어 2개 삭제·그 둘을 쓰는 작업본 저장을 ${ROUNDS}번 겹쳐도 500 이 없다`, async () => {
      for (let round = 0; round < ROUNDS; round += 1) {
        const [first, second] = [
          await seedMedia(h.prisma, { withFile: true }),
          await seedMedia(h.prisma, { withFile: true }),
        ];
        const created = await createViaApi(h, { title: `lock ${round}` });
        await h.post(`${postPath(created.post.id)}/publish`, { expectedVersion: 1 });

        const responses = await Promise.all([
          h.del(mediaPath(second.id)),
          h.del(mediaPath(first.id)),
          h.put(`${postPath(created.post.id)}/draft`, {
            title: '작업본',
            contentMd: `${imageMarkdown(first.path)}\n${imageMarkdown(second.path)}`,
            tags: [],
            expectedPostVersion: 2,
          }),
          h.del(`${postPath(created.post.id)}?expectedVersion=2`),
        ]);

        for (const response of responses) expect(response.status).toBeLessThan(SERVER_ERROR);
        // 어떤 순서든 남은 사용처는 존재하는 Media 만 가리키고(FK), 글이 없으면 사용처도 없다.
        const postStillThere = (await h.prisma.post.count({ where: { id: created.post.id } })) > 0;
        if (!postStillThere) expect(await h.prisma.mediaUsage.count()).toBe(0);
      }
    });

    it(`같은 두 미디어를 쓰는 글 저장 2개와 삭제 2개를 ${ROUNDS}번 겹쳐도 500 이 없다`, async () => {
      for (let round = 0; round < ROUNDS; round += 1) {
        const [first, second] = [await seedMedia(h.prisma), await seedMedia(h.prisma)];
        const [one, two] = [
          await createViaApi(h, { title: `s1-${round}` }),
          await createViaApi(h, { title: `s2-${round}` }),
        ];
        const contentMd = `${imageMarkdown(second.path)}\n${imageMarkdown(first.path)}`;

        const responses = await Promise.all([
          h.patch(postPath(one.post.id), { expectedVersion: 1, contentMd }),
          h.patch(postPath(two.post.id), { expectedVersion: 1, contentMd }),
          h.del(mediaPath(first.id)),
          h.del(mediaPath(second.id)),
        ]);

        for (const response of responses) expect(response.status).toBeLessThan(SERVER_ERROR);
        expect(responses[0]?.status).toBe(OK);
        expect(responses[1]?.status).toBe(OK);
      }
    });
  });

  describe('PUBLIC_UPLOAD_BASE_URL 변형 (외부 호스트 + 끝 슬래시)', () => {
    let db: IntegrationDatabase;
    let uploadDir: string;
    let app: INestApplication;
    const BASE = 'https://cdn.example.com/media';

    beforeAll(async () => {
      db = await prepareIntegrationDatabase();
      uploadDir = mkdtempSync(join(tmpdir(), 'jblog-verify-uploads-'));
      app = await createApp(
        {
          ...createAuthIntegrationEnv(db.databaseUrl),
          UPLOAD_DIR: uploadDir,
          PUBLIC_UPLOAD_BASE_URL: `${BASE}/`,
        },
        { logStream: discardLogs() },
      );
      await app.init();
    });
    afterAll(async () => {
      await app?.close();
      if (db) await closeIntegrationDatabase(db);
      if (uploadDir) rmSync(uploadDir, { recursive: true, force: true });
    });
    beforeEach(async () => {
      await resetDatabase(db.prisma);
    });

    it('응답 url 은 끝 슬래시 없이 이어 붙고, 그 url 을 본문에 쓰면 사용처로 기록되며, api 는 파일을 서빙하지 않는다', async () => {
      const session = await createTestSession(app);
      const uploaded = await withAccess(
        request(app.getHttpServer()).post('/api/admin/media'),
        session.access,
      )
        .set(CSRF_HEADER, CSRF_VALUE)
        .field('kind', 'document')
        .attach('file', makePdf(), { filename: 'a.pdf', contentType: 'application/pdf' });
      expect(uploaded.status).toBe(CREATED);
      const url = uploaded.body.url as string;
      expect(url).toMatch(/^https:\/\/cdn\.example\.com\/media\/docs\/[0-9a-f-]{36}\.pdf$/);

      const created = await withAccess(
        request(app.getHttpServer()).post('/api/admin/posts'),
        session.access,
      )
        .set(CSRF_HEADER, CSRF_VALUE)
        .send({ title: 'cdn', contentMd: `[이력서](${url})`, tags: [] });

      expect(created.status).toBe(CREATED);
      const media = await db.prisma.media.findFirstOrThrow();
      expect(await usedPathsOf(db.prisma, 'post', created.body.post.id)).toEqual([media.path]);
      const served = await request(app.getHttpServer()).get(new URL(url).pathname);
      expect(served.status).toBe(NOT_FOUND);
      const removed = await withAccess(
        request(app.getHttpServer()).delete(mediaPath(media.id)),
        session.access,
      ).set(CSRF_HEADER, CSRF_VALUE);
      expect(removed.status).toBe(409);
    });
  });
});
