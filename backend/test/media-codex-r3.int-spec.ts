import type { INestApplication } from '@nestjs/common';
import { mkdtempSync, rmSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { createApp } from '../src/bootstrap';
import { POSTS_PATH } from './fixtures/admin-posts-app';
import { CSRF_HEADER, CSRF_VALUE, discardLogs } from './fixtures/auth-http';
import { createAuthIntegrationEnv } from './fixtures/auth-integration-env';
import { createTestSession, withAccess } from './fixtures/auth-session';
import { createMediaHarness, mediaPath, type MediaHarness, seedMedia } from './fixtures/media-app';
import { type IntegrationDatabase, resetDatabase } from './support/integration-db';

// M3-08 Codex r3 재현: GFM 자동 링크는 URL 끝의 문장부호(. , : ; ! ? * _ ~ 와 짝 없는 ))를 링크에서 뗀다.
// 본문에 `첨부: <url>.` 처럼 쓰면 프론트는 문장부호 없는 URL 을 링크로 만들므로, 백엔드도 같은 Media 의 사용처로 기록해야 한다.
// 실제 PostgreSQL.

const CREATED = 201;
const CONFLICT = 409;
const EXTERNAL_BASE = 'https://cdn.example.com/uploads';
const RELATIVE_BASE = '/uploads';

// 끝에서 떼는 문장부호(단독·여러 개 연달아).
const TRAILING = [
  '.',
  ',',
  ':',
  ';',
  '!',
  '?',
  '*',
  '_',
  '~',
  ')',
  '..',
  '...',
  '.,',
  ',.',
  '?!',
  '.)',
  '!!!',
  '*_~',
  ').',
];

interface Scenario {
  label: string;
  base: string;
}
const SCENARIOS: Scenario[] = [
  { label: '외부 호스트 기준', base: EXTERNAL_BASE },
  { label: '기본 상대 기준(/uploads, 텍스트로 붙은 경우도 넉넉히 기록)', base: RELATIVE_BASE },
];

describe('Codex r3 재현: 자동 링크 끝 문장부호 (실제 PostgreSQL)', () => {
  let db: IntegrationDatabase;
  let uploadDir: string;
  let h: MediaHarness;
  const apps = new Map<string, INestApplication>();
  const sessions = new Map<string, string>();

  async function startApp(base: string): Promise<INestApplication> {
    const app = await createApp(
      {
        ...createAuthIntegrationEnv(db.databaseUrl),
        UPLOAD_DIR: uploadDir,
        PUBLIC_UPLOAD_BASE_URL: base,
      },
      { logStream: discardLogs() },
    );
    await app.init();
    return app;
  }

  beforeAll(async () => {
    h = await createMediaHarness();
    db = h.db;
    uploadDir = mkdtempSync(join(tmpdir(), 'jblog-r3-uploads-'));
    for (const { base } of SCENARIOS) apps.set(base, await startApp(base));
  });
  afterAll(async () => {
    for (const app of apps.values()) await app.close();
    await h?.close();
    if (uploadDir) rmSync(uploadDir, { recursive: true, force: true });
  });
  beforeEach(async () => {
    await resetDatabase(db.prisma);
    for (const [base, app] of apps) sessions.set(base, (await createTestSession(app)).access);
  });

  const savePost = async (base: string, contentMd: string) => {
    const app = apps.get(base) as INestApplication;
    const response = await withAccess(
      request(app.getHttpServer()).post(POSTS_PATH),
      sessions.get(base) as string,
    )
      .set(CSRF_HEADER, CSRF_VALUE)
      .send({ title: 'autolink', contentMd, tags: [] });
    expect(response.status).toBe(CREATED);
    return response.body.post.id as number;
  };
  const removeMedia = async (base: string, id: string) => {
    const app = apps.get(base) as INestApplication;
    return withAccess(
      request(app.getHttpServer()).delete(mediaPath(id)),
      sessions.get(base) as string,
    ).set(CSRF_HEADER, CSRF_VALUE);
  };
  const usedMediaIds = async (postId: number) =>
    (await db.prisma.mediaUsage.findMany({ where: { ownerType: 'post', ownerId: String(postId) } }))
      .map((row) => row.mediaId)
      .sort();

  describe.each(SCENARIOS)('$label', ({ base }) => {
    const newDocument = () =>
      seedMedia(db.prisma, {
        path: `docs/${randomUUID()}.pdf`,
        kind: 'DOCUMENT',
        mimeType: 'application/pdf',
      });

    it.each(TRAILING)(
      'URL 뒤에 문장부호 %j 가 붙어도 사용처로 기록되고 삭제는 409 다',
      async (suffix) => {
        const media = await newDocument();

        const postId = await savePost(
          base,
          `첨부: ${base}/${media.path}${suffix} 다음 문장입니다.`,
        );

        expect(await usedMediaIds(postId)).toEqual([media.id]);
        const removed = await removeMedia(base, media.id);
        expect(removed.status).toBe(CONFLICT);
        expect(removed.body.code).toBe('MEDIA_IN_USE');
      },
    );

    it('문장 끝(줄 끝)에 마침표가 붙은 URL 도 기록한다', async () => {
      const media = await newDocument();

      const postId = await savePost(base, `자세한 내용은 ${base}/${media.path}.`);

      expect(await usedMediaIds(postId)).toEqual([media.id]);
    });

    it('문장부호가 붙은 URL 두 개가 한 문장에 있어도 둘 다 기록한다', async () => {
      const [first, second] = [await newDocument(), await newDocument()];

      const postId = await savePost(base, `${base}/${first.path}, 그리고 ${base}/${second.path}.`);

      expect(await usedMediaIds(postId)).toEqual([first.id, second.id].sort());
    });

    it('회귀: 문장부호가 없는 URL', async () => {
      const media = await newDocument();

      const postId = await savePost(base, `첨부: ${base}/${media.path} 끝`);

      expect(await usedMediaIds(postId)).toEqual([media.id]);
    });

    it('회귀: 파일 이름 안의 마침표(.pdf·.webp)는 그대로 인식한다', async () => {
      const image = await seedMedia(db.prisma, { path: `2026/12/${randomUUID()}.webp` });

      const postId = await savePost(base, `![](${base}/${image.path}) 와 ${base}/${image.path}.`);

      expect(await usedMediaIds(postId)).toEqual([image.id]);
    });

    it('회귀: 괄호로 감싼 이미지·링크 목적지', async () => {
      const media = await newDocument();

      const postId = await savePost(base, `[이력서](${base}/${media.path})`);

      expect(await usedMediaIds(postId)).toEqual([media.id]);
    });
  });
});
