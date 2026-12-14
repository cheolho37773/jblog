import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { expectErrorShape } from './fixtures/error-body';
import { createViaApi, seedPost } from './fixtures/admin-posts-app';
import { withAccess } from './fixtures/auth-session';
import {
  createMediaHarness,
  fileExists,
  fileOf,
  imageMarkdown,
  MEDIA_PATH,
  type MediaBody,
  type MediaHarness,
  type MediaListBody,
  mediaPath,
  pathFromUrl,
  seedMedia,
  storedFiles,
} from './fixtures/media-app';
import { makePdf } from './fixtures/media-images';

// M3-08 규약 4·5: 목록 GET /api/admin/media, 삭제 DELETE /api/admin/media/:id. 실제 PostgreSQL + 임시 UPLOAD_DIR.
// 시드는 DB 에 직접 넣는다(업로드 변환에 기대지 않아 sharp 없이도 의도대로 실패·통과를 가른다).

const OK = 200;
const NO_CONTENT = 204;
const BAD_REQUEST = 400;
const UNAUTHORIZED = 401;
const FORBIDDEN = 403;
const NOT_FOUND = 404;
const CONFLICT = 409;
const MS_PER_MINUTE = 60_000;

describe('미디어 목록·삭제 (실제 PostgreSQL)', () => {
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

  const list = (query = '') => h.get(`${MEDIA_PATH}${query}`);
  const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * MS_PER_MINUTE);

  describe('목록 GET', () => {
    it('빈 목록은 빈 페이지 형식이다(page 1, size 20)', async () => {
      const response = await list();

      expect(response.status).toBe(OK);
      expect(response.body).toEqual({ items: [], page: 1, size: 20, totalItems: 0, totalPages: 0 });
    });

    it('createdAt 내림차순으로 정렬하고 MediaDto 필드와 usageCount 를 준다', async () => {
      const oldest = await seedMedia(h.prisma, {
        createdAt: minutesAgo(30),
        originalName: 'old.png',
      });
      const newest = await seedMedia(h.prisma, {
        createdAt: minutesAgo(1),
        originalName: 'new.png',
      });
      const middle = await seedMedia(h.prisma, {
        createdAt: minutesAgo(10),
        originalName: 'mid.png',
      });

      const response = await list();

      expect(response.status).toBe(OK);
      const body = response.body as MediaListBody;
      expect(body.items.map((item) => item.id)).toEqual([newest.id, middle.id, oldest.id]);
      expect(Object.keys(body.items[0] ?? {}).sort()).toEqual([
        'createdAt',
        'height',
        'id',
        'kind',
        'mimeType',
        'originalName',
        'sizeBytes',
        'url',
        'usageCount',
        'width',
      ]);
      expect(body.items[0]).toMatchObject({
        kind: 'IMAGE',
        originalName: 'new.png',
        url: `/uploads/${newest.path}`,
        usageCount: 0,
      });
    });

    it('createdAt 이 같으면 순서가 항상 같다(id 로 안정 정렬)', async () => {
      const sameTime = minutesAgo(5);
      await seedMedia(h.prisma, { createdAt: sameTime });
      await seedMedia(h.prisma, { createdAt: sameTime });
      await seedMedia(h.prisma, { createdAt: sameTime });

      const first = (await list()).body as MediaListBody;
      const second = (await list()).body as MediaListBody;

      expect(first.items.map((item) => item.id)).toEqual(second.items.map((item) => item.id));
      const ids = first.items.map((item) => item.id);
      expect([...ids].sort()).toEqual(ids);
    });

    it('kind 필터(소문자 요청)가 image·document 를 가른다', async () => {
      const image = await seedMedia(h.prisma, { kind: 'IMAGE', createdAt: minutesAgo(2) });
      const document = await seedMedia(h.prisma, {
        kind: 'DOCUMENT',
        path: `docs/${randomUUID()}.pdf`,
        mimeType: 'application/pdf',
        createdAt: minutesAgo(1),
      });

      const images = (await list('?kind=image')).body as MediaListBody;
      const documents = (await list('?kind=document')).body as MediaListBody;
      const all = (await list()).body as MediaListBody;

      expect(images.items.map((item) => item.id)).toEqual([image.id]);
      expect(documents.items.map((item) => item.id)).toEqual([document.id]);
      expect(documents.items[0]).toMatchObject({ kind: 'DOCUMENT', width: null, height: null });
      expect(all.totalItems).toBe(2);
      expect(images.totalItems).toBe(1);
    });

    it('page·size 로 나누고 totalItems·totalPages 를 준다', async () => {
      for (let index = 0; index < 5; index += 1) {
        await seedMedia(h.prisma, { createdAt: minutesAgo(10 - index) });
      }

      const second = (await list('?page=2&size=2')).body as MediaListBody;
      const last = (await list('?page=3&size=2')).body as MediaListBody;
      const beyond = (await list('?page=4&size=2')).body as MediaListBody;

      expect(second).toMatchObject({ page: 2, size: 2, totalItems: 5, totalPages: 3 });
      expect(second.items).toHaveLength(2);
      expect(last.items).toHaveLength(1);
      expect(beyond.items).toEqual([]);
      expect(beyond.totalItems).toBe(5);
    });

    it('usageCount 는 그 미디어를 쓰는 사용처 수다(글·작업본 합산)', async () => {
      const used = await seedMedia(h.prisma, { createdAt: minutesAgo(1) });
      const unused = await seedMedia(h.prisma, { createdAt: minutesAgo(2) });
      const post = await seedPost(h.prisma);
      await h.prisma.mediaUsage.createMany({
        data: [
          { mediaId: used.id, ownerType: 'post', ownerId: String(post.id) },
          { mediaId: used.id, ownerType: 'post_draft', ownerId: randomUUID() },
        ],
      });

      const body = (await list()).body as MediaListBody;

      const counts = Object.fromEntries(body.items.map((item) => [item.id, item.usageCount]));
      expect(counts).toEqual({ [used.id]: 2, [unused.id]: 0 });
    });

    it.each(['?kind=video', '?kind=IMAGE', '?page=0', '?size=0', '?size=51', '?page=abc'])(
      '잘못된 쿼리 %s 는 400 VALIDATION_FAILED 다',
      async (query) => {
        const response = await list(query);

        expect(response.status).toBe(BAD_REQUEST);
        expectErrorShape(response.body, {
          statusCode: BAD_REQUEST,
          code: 'VALIDATION_FAILED',
          path: MEDIA_PATH,
        });
      },
    );

    it('쿠키가 없으면 401 이다', async () => {
      const response = await h.anonymous().get(MEDIA_PATH);

      expect(response.status).toBe(UNAUTHORIZED);
    });
  });

  describe('삭제 DELETE', () => {
    it('사용처가 없으면 204 이고 Media 행과 파일이 모두 지워진다', async () => {
      const media = await seedMedia(h.prisma, { withFile: true });
      expect(fileExists(media.path)).toBe(true);

      const response = await h.del(mediaPath(media.id));

      expect(response.status).toBe(NO_CONTENT);
      expect(response.text).toBe('');
      expect(await h.prisma.media.count()).toBe(0);
      expect(fileExists(media.path)).toBe(false);
    });

    it('업로드한 PDF 도 API 로 지우면 행과 파일이 모두 지워진다', async () => {
      const uploaded = await h.upload({
        file: makePdf(),
        filename: 'cv.pdf',
        contentType: 'application/pdf',
        kind: 'document',
      });
      const body = uploaded.body as MediaBody;
      expect(storedFiles()).toEqual([pathFromUrl(body.url)]);

      const response = await h.del(mediaPath(body.id));

      expect(response.status).toBe(NO_CONTENT);
      expect(storedFiles()).toEqual([]);
      expect(await h.prisma.media.count()).toBe(0);
    });

    it('파일이 이미 없어도 행은 지우고 204 다(파일 삭제 실패는 응답에 영향이 없다)', async () => {
      const media = await seedMedia(h.prisma);
      expect(fileExists(media.path)).toBe(false);

      const response = await h.del(mediaPath(media.id));

      expect(response.status).toBe(NO_CONTENT);
      expect(await h.prisma.media.count()).toBe(0);
    });

    it('파일을 지울 수 없어도(경로가 폴더) 행은 지워지고 204 다', async () => {
      const media = await seedMedia(h.prisma, { path: '2026/12/dir-not-file.webp' });
      await rm(fileOf('2026/12'), { recursive: true, force: true });
      const { mkdir } = await import('node:fs/promises');
      await mkdir(fileOf(media.path), { recursive: true });

      const response = await h.del(mediaPath(media.id));

      expect(response.status).toBe(NO_CONTENT);
      expect(await h.prisma.media.count()).toBe(0);
    });

    it('없는 id 는 404 MEDIA_NOT_FOUND 다', async () => {
      const id = randomUUID();

      const response = await h.del(mediaPath(id));

      expect(response.status).toBe(NOT_FOUND);
      expectErrorShape(response.body, {
        statusCode: NOT_FOUND,
        code: 'MEDIA_NOT_FOUND',
        path: mediaPath(id),
      });
    });

    it('uuid 가 아닌 id 는 400 VALIDATION_FAILED 다', async () => {
      const response = await h.del(`${MEDIA_PATH}/not-a-uuid`);

      expect(response.status).toBe(BAD_REQUEST);
      expect(response.body.code).toBe('VALIDATION_FAILED');
    });

    it('사용 중이면 409 MEDIA_IN_USE 와 사용처 목록을 주고 행·파일은 그대로다', async () => {
      const media = await seedMedia(h.prisma, { withFile: true });
      const created = await createViaApi(h, {
        title: 'uses media',
        contentMd: imageMarkdown(media.path),
      });

      const response = await h.del(mediaPath(media.id));

      expect(response.status).toBe(CONFLICT);
      expectErrorShape(response.body, {
        statusCode: CONFLICT,
        code: 'MEDIA_IN_USE',
        path: mediaPath(media.id),
        extraKeys: ['usages'],
      });
      expect(response.body.usages).toEqual([
        { ownerType: 'post', ownerId: String(created.post.id) },
      ]);
      expect(await h.prisma.media.count()).toBe(1);
      expect(fileExists(media.path)).toBe(true);
    });

    it('글과 작업본이 함께 쓰면 사용처 목록에 둘 다 나온다', async () => {
      const media = await seedMedia(h.prisma);
      const post = await seedPost(h.prisma);
      const draftOwner = randomUUID();
      await h.prisma.mediaUsage.createMany({
        data: [
          { mediaId: media.id, ownerType: 'post', ownerId: String(post.id) },
          { mediaId: media.id, ownerType: 'post_draft', ownerId: draftOwner },
        ],
      });

      const response = await h.del(mediaPath(media.id));

      expect(response.status).toBe(CONFLICT);
      expect(response.body.usages).toHaveLength(2);
      expect(response.body.usages).toEqual(
        expect.arrayContaining([
          { ownerType: 'post', ownerId: String(post.id) },
          { ownerType: 'post_draft', ownerId: draftOwner },
        ]),
      );
    });

    it('사용처가 사라지면(글 삭제) 그 뒤에는 지울 수 있다', async () => {
      const media = await seedMedia(h.prisma, { withFile: true });
      const created = await createViaApi(h, {
        title: 'temp',
        contentMd: imageMarkdown(media.path),
      });
      expect((await h.del(mediaPath(media.id))).status).toBe(CONFLICT);

      const removedPost = await h.del(`/api/admin/posts/${created.post.id}?expectedVersion=1`);
      const response = await h.del(mediaPath(media.id));

      expect(removedPost.status).toBe(NO_CONTENT);
      expect(response.status).toBe(NO_CONTENT);
      expect(fileExists(media.path)).toBe(false);
    });

    it('쿠키가 없으면 401, CSRF 헤더가 없으면 403 이고 지워지지 않는다', async () => {
      const media = await seedMedia(h.prisma);

      const anonymous = await h.anonymous().delete(mediaPath(media.id));
      const noCsrf = await withAccess(h.anonymous().delete(mediaPath(media.id)), h.admin.access);

      expect(anonymous.status).toBe(UNAUTHORIZED);
      expect(noCsrf.status).toBe(FORBIDDEN);
      expect(noCsrf.body.code).toBe('CSRF_REQUIRED');
      expect(await h.prisma.media.count()).toBe(1);
    });
  });
});
