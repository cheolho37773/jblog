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

// M3-08 Codex r4 재현: 강조·기울임·취소선 안의 자동 링크, 임의 문자 바로 뒤의 기준 URL 도 사용처로 기록한다.
// 끝 문장부호 떼기·정규화(기준 경로 안만)·존재하는 Media 만 기록은 그대로다. 실제 PostgreSQL.

const CREATED = 201;
const CONFLICT = 409;
const EXTERNAL_BASE = 'https://cdn.example.com/uploads';
const RELATIVE_BASE = '/uploads';

// 앞 문자와 상관없이 기준 URL 이 나오는 모든 위치를 후보로 잡는다(Codex r4 결정).
const WRAPPERS: Array<[string, (url: string) => string]> = [
  ['굵게(**)', (url) => `**${url}**`],
  ['기울임(*)', (url) => `*${url}*`],
  ['밑줄 기울임(_)', (url) => `_${url}_`],
  ['밑줄 굵게(__)', (url) => `__${url}__`],
  ['취소선(~~)', (url) => `~~${url}~~`],
  ['굵게+기울임(***)', (url) => `***${url}***`],
  ['임의 문자 x 바로 뒤', (url) => `x${url}`],
  ['한글 바로 뒤', (url) => `주소${url}`],
  ['여는 괄호 바로 뒤', (url) => `(${url})`],
  ['여는 대괄호 바로 뒤', (url) => `[${url}]`],
  ['큰따옴표 바로 뒤', (url) => `"${url}"`],
  ['작은따옴표 바로 뒤', (url) => `'${url}'`],
  ['백틱(인라인 코드) 바로 뒤', (url) => `\`${url}\``],
  ['콜론 바로 뒤', (url) => `src:${url}`],
  ['슬래시 바로 뒤', (url) => `a/${url}`],
];

interface Scenario {
  label: string;
  base: string;
}
const SCENARIOS: Scenario[] = [
  { label: '외부 호스트 기준', base: EXTERNAL_BASE },
  { label: '기본 상대 기준(/uploads, 텍스트로 붙은 경우도 넉넉히 기록)', base: RELATIVE_BASE },
];

describe('Codex r4 재현: 경계 제한 제거 (실제 PostgreSQL)', () => {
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

    it.each(WRAPPERS)(
      'URL 이 %s 안/뒤에 있어도 사용처로 기록되고 삭제는 409 다',
      async (_name, wrap) => {
        const media = await newDocument();

        const postId = await savePost(base, `첨부 ${wrap(`${base}/${media.path}`)} 끝`);

        expect(await usedMediaIds(postId)).toEqual([media.id]);
        const removed = await removeMedia(base, media.id);
        expect(removed.status).toBe(CONFLICT);
        expect(removed.body.code).toBe('MEDIA_IN_USE');
      },
    );

    it('회귀: 끝 문장부호 떼기는 강조 안에서도 그대로 적용된다', async () => {
      const media = await newDocument();

      const postId = await savePost(
        base,
        `**${base}/${media.path}**. 그리고 _${base}/${media.path}_,`,
      );

      expect(await usedMediaIds(postId)).toEqual([media.id]);
    });

    it('기준 경로 밖으로 나가는 URL 은 강조 안에서도 무시한다', async () => {
      const media = await newDocument();

      await savePost(base, `**${base}/../${media.path}** *${base}/%2e%2e/${media.path}*`);

      expect(await db.prisma.mediaUsage.count()).toBe(0);
    });

    it('없는 Media 경로는 강조 안에서도 무시하고 저장은 성공한다', async () => {
      await savePost(base, `**${base}/docs/${randomUUID()}.pdf**`);

      expect(await db.prisma.mediaUsage.count()).toBe(0);
    });
  });

  describe('호스트 처리', () => {
    const newDocument = () =>
      seedMedia(db.prisma, {
        path: `docs/${randomUUID()}.pdf`,
        kind: 'DOCUMENT',
        mimeType: 'application/pdf',
      });

    it('상대 기준(/uploads)에서는 다른 호스트의 같은 경로도 사용처로 기록한다 (개발자 수용)', async () => {
      const media = await newDocument();

      const postId = await savePost(
        RELATIVE_BASE,
        `https://evil.example.com${RELATIVE_BASE}/${media.path}`,
      );

      expect(await usedMediaIds(postId)).toEqual([media.id]);
    });

    it('외부 호스트 기준에서 다른 호스트(evil.example.com)의 같은 경로는 사용처가 아니다', async () => {
      const media = await newDocument();

      await savePost(
        EXTERNAL_BASE,
        `[x](https://evil.example.com/uploads/${media.path}) **https://evil.example.com/uploads/${media.path}**`,
      );

      expect(await db.prisma.mediaUsage.count()).toBe(0);
    });

    it('외부 호스트 기준에서 기준 URL 이 통째로 들어 있으면(쿼리 안) 기록돼도 된다: 기록해도 삭제 보호가 안전하다', async () => {
      const media = await newDocument();

      const postId = await savePost(
        EXTERNAL_BASE,
        `https://evil.example.com/x?u=${EXTERNAL_BASE}/${media.path}`,
      );

      // 넉넉한 기록: 기록되든 안 되든 저장은 성공하고 사용처는 이 Media 뿐이다.
      expect((await usedMediaIds(postId)).every((id) => id === media.id)).toBe(true);
    });
  });
});
