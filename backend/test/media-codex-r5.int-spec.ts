import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { createApp } from '../src/bootstrap';
import { POSTS_PATH, seedDraftOf, seedPost } from './fixtures/admin-posts-app';
import { CSRF_HEADER, CSRF_VALUE, discardLogs } from './fixtures/auth-http';
import { createAuthIntegrationEnv } from './fixtures/auth-integration-env';
import { createTestSession, withAccess } from './fixtures/auth-session';
import {
  createMediaHarness,
  fileExists,
  mediaPath,
  type MediaHarness,
  seedMedia,
} from './fixtures/media-app';
import { type IntegrationDatabase, resetDatabase } from './support/integration-db';

// M3-08 Codex r5 재현: (1) 기준 URL 을 URL 로 통째 파싱해 비교(대소문자 호스트·기본 포트·./·x/../)한다,
// (2) 사용처가 없어도 글·작업본의 본문·커버에 파일 UUID 가 있으면 삭제는 409 다(백엔드 v0.3.5 §5.5). 실제 PostgreSQL.

const CREATED = 201;
const NO_CONTENT = 204;
const CONFLICT = 409;
const EXTERNAL_BASE = 'https://cdn.example.com/uploads';

describe('Codex r5 재현 (실제 PostgreSQL)', () => {
  let h: MediaHarness;
  let db: IntegrationDatabase;
  let uploadDir: string;
  let externalApp: INestApplication;
  let externalAccess: string;

  beforeAll(async () => {
    h = await createMediaHarness();
    db = h.db;
    uploadDir = mkdtempSync(join(tmpdir(), 'jblog-r5-uploads-'));
    externalApp = await createApp(
      {
        ...createAuthIntegrationEnv(db.databaseUrl),
        UPLOAD_DIR: uploadDir,
        PUBLIC_UPLOAD_BASE_URL: EXTERNAL_BASE,
      },
      { logStream: discardLogs() },
    );
    await externalApp.init();
  });
  afterAll(async () => {
    await externalApp?.close();
    await h?.close();
    if (uploadDir) rmSync(uploadDir, { recursive: true, force: true });
  });
  beforeEach(async () => {
    await h.reset();
    await resetDatabase(db.prisma);
    externalAccess = (await createTestSession(externalApp)).access;
    h.admin = await createTestSession(h.app);
  });

  const newDocument = (path?: string) =>
    seedMedia(db.prisma, {
      path: path ?? `docs/${randomUUID()}.pdf`,
      kind: 'DOCUMENT',
      mimeType: 'application/pdf',
      withFile: true,
    });
  const uuidOf = (path: string) => /[0-9a-f-]{36}/.exec(path)?.[0] as string;

  describe('외부 호스트 기준: URL 을 통째로 파싱해 비교한다', () => {
    const external = (build: (path: string) => string) => build;
    const SAME: Array<[string, (path: string) => string]> = [
      ['대문자 호스트', external((p) => `https://CDN.EXAMPLE.COM/uploads/${p}`)],
      ['기본 포트(:443)', external((p) => `https://cdn.example.com:443/uploads/${p}`)],
      ['호스트 뒤 ./', external((p) => `https://cdn.example.com/./uploads/${p}`)],
      ['호스트 뒤 /x/../', external((p) => `https://cdn.example.com/x/../uploads/${p}`)],
      ['대문자 호스트 + 포트 + ./', external((p) => `https://CDN.example.com:443/./uploads/${p}`)],
    ];
    const OTHER: Array<[string, (path: string) => string]> = [
      ['http 스킴', external((p) => `http://cdn.example.com/uploads/${p}`)],
      ['다른 포트(:8443)', external((p) => `https://cdn.example.com:8443/uploads/${p}`)],
      ['다른 호스트', external((p) => `https://other.example.com/uploads/${p}`)],
      ['하위 도메인', external((p) => `https://img.cdn.example.com/uploads/${p}`)],
      ['기준 경로 밖(/other/)', external((p) => `https://cdn.example.com/other/${p}`)],
      ['기준 경로 밖(uploads/..)', external((p) => `https://cdn.example.com/uploads/../${p}`)],
      ['기준 경로 밖(/x/../../)', external((p) => `https://cdn.example.com/x/../../${p}`)],
    ];

    const savePost = async (body: Record<string, unknown>) => {
      const response = await withAccess(
        request(externalApp.getHttpServer()).post(POSTS_PATH),
        externalAccess,
      )
        .set(CSRF_HEADER, CSRF_VALUE)
        .send({ title: 'r5', contentMd: '본문', tags: [], ...body });
      expect(response.status).toBe(CREATED);
      return response.body.post.id as number;
    };
    const usageIds = async (postId: number) =>
      (await db.prisma.mediaUsage.findMany({ where: { ownerId: String(postId) } })).map(
        (row) => row.mediaId,
      );

    describe.each([
      ['본문 링크', (url: string) => ({ contentMd: `[첨부](${url})` })],
      ['커버', (url: string) => ({ coverImageUrl: url })],
    ])('%s', (_where, toBody) => {
      it.each(SAME)(
        '%s 변형은 같은 Media 의 사용처다 (usage 행 기록, 삭제 409)',
        async (_name, vary) => {
          const media = await newDocument();

          const postId = await savePost(toBody(vary(media.path)));

          expect(await usageIds(postId)).toEqual([media.id]);
          const removed = await withAccess(
            request(externalApp.getHttpServer()).delete(mediaPath(media.id)),
            externalAccess,
          ).set(CSRF_HEADER, CSRF_VALUE);
          expect(removed.status).toBe(CONFLICT);
          expect(removed.body.code).toBe('MEDIA_IN_USE');
        },
      );

      it.each(OTHER)('%s 는 사용처로 기록하지 않는다', async (_name, vary) => {
        const media = await newDocument();

        const postId = await savePost(toBody(vary(media.path)));

        expect(await usageIds(postId)).toEqual([]);
      });
    });
  });

  describe('UUID 안전장치: 사용처가 없어도 글·작업본에 파일 UUID 가 있으면 삭제는 409', () => {
    const removeMedia = (id: string) => h.del(mediaPath(id));
    const expectInUse = (
      response: { status: number; body: { code?: string; usages?: unknown[] } },
      expected: Array<{ ownerType: string; ownerId: string }>,
    ) => {
      expect(response.status).toBe(CONFLICT);
      expect(response.body.code).toBe('MEDIA_IN_USE');
      expect(response.body.usages).toHaveLength(expected.length);
      expect(response.body.usages).toEqual(expect.arrayContaining(expected));
    };

    it('백틱 코드 안에 UUID 파일명만 있는 글 본문 → 409, usages 에 그 글 (MediaUsage 행 없음)', async () => {
      const media = await newDocument();
      const post = await seedPost(db.prisma, {
        contentMd: `파일 이름은 \`${uuidOf(media.path)}.pdf\` 입니다.`,
      });
      expect(await db.prisma.mediaUsage.count()).toBe(0);

      const response = await removeMedia(media.id);

      expectInUse(response, [{ ownerType: 'post', ownerId: String(post.id) }]);
      expect(await db.prisma.media.count()).toBe(1);
      expect(fileExists(media.path)).toBe(true);
    });

    it('posts.content_md 를 직접 UPDATE 로 넣어도 409 다', async () => {
      const media = await newDocument();
      const post = await seedPost(db.prisma);
      await db.prisma
        .$executeRaw`UPDATE posts SET content_md = ${`참조 ${uuidOf(media.path)} 끝`} WHERE id = ${post.id}`;

      expectInUse(await removeMedia(media.id), [{ ownerType: 'post', ownerId: String(post.id) }]);
    });

    it('UUID 대소문자는 구분하지 않는다(대문자 표기)', async () => {
      const media = await newDocument();
      const post = await seedPost(db.prisma, { contentMd: uuidOf(media.path).toUpperCase() });

      expectInUse(await removeMedia(media.id), [{ ownerType: 'post', ownerId: String(post.id) }]);
    });

    it('글 커버(cover_image_url)에 UUID 가 있으면 409 다', async () => {
      const media = await newDocument();
      const post = await seedPost(db.prisma);
      await db.prisma
        .$executeRaw`UPDATE posts SET cover_image_url = ${`https://img.example.net/c/${uuidOf(media.path)}.pdf`} WHERE id = ${post.id}`;

      expectInUse(await removeMedia(media.id), [{ ownerType: 'post', ownerId: String(post.id) }]);
    });

    it('작업본 본문에 UUID 가 있으면 409, usages 에 post_draft 와 작업본 id', async () => {
      const media = await newDocument();
      const post = await seedPost(db.prisma, { status: 'PUBLISHED' });
      const draft = await seedDraftOf(db.prisma, post.id, {
        contentMd: `\`${uuidOf(media.path)}\``,
      });

      expectInUse(await removeMedia(media.id), [{ ownerType: 'post_draft', ownerId: draft.id }]);
    });

    it('작업본 커버에 UUID 가 있으면 409 다(대문자 표기)', async () => {
      const media = await newDocument();
      const post = await seedPost(db.prisma, { status: 'PUBLISHED' });
      const draft = await seedDraftOf(db.prisma, post.id, {
        coverImageUrl: `/somewhere/${uuidOf(media.path).toUpperCase()}.pdf`,
      });

      expectInUse(await removeMedia(media.id), [{ ownerType: 'post_draft', ownerId: draft.id }]);
    });

    it('글과 작업본이 모두 참조하면 둘 다 usages 에 있고, 글마다 중복이 없다', async () => {
      const media = await newDocument();
      const post = await seedPost(db.prisma, {
        status: 'PUBLISHED',
        contentMd: uuidOf(media.path),
      });
      await db.prisma
        .$executeRaw`UPDATE posts SET cover_image_url = ${uuidOf(media.path)} WHERE id = ${post.id}`;
      const draft = await seedDraftOf(db.prisma, post.id, {
        contentMd: uuidOf(media.path),
        coverImageUrl: uuidOf(media.path),
      });

      expectInUse(await removeMedia(media.id), [
        { ownerType: 'post', ownerId: String(post.id) },
        { ownerType: 'post_draft', ownerId: draft.id },
      ]);
    });

    it('여러 글이 참조하면 글마다 1건씩 usages 에 있다', async () => {
      const media = await newDocument();
      const [first, second] = [
        await seedPost(db.prisma, { contentMd: uuidOf(media.path) }),
        await seedPost(db.prisma, { contentMd: `x ${uuidOf(media.path)}` }),
      ];
      await seedPost(db.prisma, { contentMd: '관계 없는 글' });

      expectInUse(await removeMedia(media.id), [
        { ownerType: 'post', ownerId: String(first.id) },
        { ownerType: 'post', ownerId: String(second.id) },
      ]);
    });

    it('추적된 사용처와 UUID 검사가 같은 글을 가리키면 한 번만 나온다', async () => {
      const media = await newDocument();
      const post = await seedPost(db.prisma, { contentMd: `[x](/uploads/${media.path})` });
      await db.prisma.mediaUsage.create({
        data: { mediaId: media.id, ownerType: 'post', ownerId: String(post.id) },
      });

      expectInUse(await removeMedia(media.id), [{ ownerType: 'post', ownerId: String(post.id) }]);
    });

    it('회귀: UUID 가 어디에도 없으면 204 로 삭제된다(다른 UUID 만 있어도)', async () => {
      const media = await newDocument();
      await seedPost(db.prisma, { contentMd: `다른 파일 ${randomUUID()}` });

      const response = await removeMedia(media.id);

      expect(response.status).toBe(NO_CONTENT);
      expect(await db.prisma.media.count()).toBe(0);
      expect(fileExists(media.path)).toBe(false);
    });

    it('글에서 UUID 를 지우면(저장 후) 그 뒤에는 삭제할 수 있다', async () => {
      const media = await newDocument();
      const post = await seedPost(db.prisma, { contentMd: uuidOf(media.path) });
      expect((await removeMedia(media.id)).status).toBe(CONFLICT);
      await db.prisma.$executeRaw`UPDATE posts SET content_md = '지움' WHERE id = ${post.id}`;

      expect((await removeMedia(media.id)).status).toBe(NO_CONTENT);
    });
  });
});
