import { createViaApi, POSTS_PATH, postPath } from './fixtures/admin-posts-app';
import {
  createMediaHarness,
  fileExists,
  imageMarkdown,
  mediaPath,
  type MediaBody,
  type MediaHarness,
  seedMedia,
  storedFiles,
  usagesOfMedia,
} from './fixtures/media-app';
import { makeImage } from './fixtures/media-images';

// M3-08 규약 6-b·필수 검증(동시): 삭제와 그 미디어를 참조하는 저장이 겹쳐도 500 이 없고 결과는 둘 중 하나다.
//  - 삭제가 먼저: 저장은 그 URL 을 사용처로 기록하지 않고 성공, 미디어는 사라진다.
//  - 저장이 먼저: 삭제는 409 MEDIA_IN_USE, 미디어·파일·사용처가 남는다.
// 실제 병렬 요청(무작위 순서)과, 행 잠금을 직접 잡아 순서를 고정한 결정적 테스트를 함께 쓴다.

const OK = 200;
const CREATED = 201;
const NO_CONTENT = 204;
const NOT_FOUND = 404;
const CONFLICT = 409;
const SERVER_ERROR = 500;
const ROUNDS = 8;
const PARALLEL_UPLOADS = 4;
const WAIT_FOR_BLOCK_MS = 400;
const TX_TIMEOUT_MS = 20_000;

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

describe('미디어 삭제와 저장의 동시 실행 (실제 PostgreSQL)', () => {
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

  /** 삭제 결과가 204 면 미디어가 사라지고 사용처가 없다, 409 면 미디어·파일·사용처가 남는다. */
  async function expectOneOfOutcomes(
    removed: { status: number; body: Record<string, unknown> },
    media: { id: string; path: string },
    owner: { ownerType: string; ownerId: string },
  ) {
    const deleteStatus = removed.status;
    const { ownerType, ownerId } = owner;
    const body = removed.body;
    expect([NO_CONTENT, CONFLICT]).toContain(deleteStatus);
    if (deleteStatus === NO_CONTENT) {
      expect(await h.prisma.media.count({ where: { id: media.id } })).toBe(0);
      expect(fileExists(media.path)).toBe(false);
      expect(await usagesOfMedia(h.prisma, media.id)).toEqual([]);
      return;
    }
    expect(await h.prisma.media.count({ where: { id: media.id } })).toBe(1);
    expect(fileExists(media.path)).toBe(true);
    expect(await usagesOfMedia(h.prisma, media.id)).toEqual([{ ownerType, ownerId }]);
    expect(body.usages).toEqual([{ ownerType, ownerId }]);
  }

  describe('실제 병렬 요청', () => {
    it(`삭제와 글 초안 저장을 ${ROUNDS}번 겹쳐도 500 이 없고 결과는 둘 중 하나다`, async () => {
      for (let round = 0; round < ROUNDS; round += 1) {
        const media = await seedMedia(h.prisma, { withFile: true });
        const created = await createViaApi(h, { title: `race ${round}` });

        const [removed, saved] = await Promise.all([
          h.del(mediaPath(media.id)),
          h.patch(postPath(created.post.id), {
            expectedVersion: 1,
            contentMd: imageMarkdown(media.path),
          }),
        ]);

        expect(removed.status).toBeLessThan(SERVER_ERROR);
        expect(saved.status).toBe(OK);
        await expectOneOfOutcomes(removed, media, {
          ownerType: 'post',
          ownerId: String(created.post.id),
        });
      }
    });

    it(`삭제와 작업본 저장을 ${ROUNDS}번 겹쳐도 500 이 없고 결과는 둘 중 하나다`, async () => {
      for (let round = 0; round < ROUNDS; round += 1) {
        const media = await seedMedia(h.prisma, { withFile: true });
        const created = await createViaApi(h, { title: `draft race ${round}` });
        await h.post(`${postPath(created.post.id)}/publish`, { expectedVersion: 1 });

        const [removed, saved] = await Promise.all([
          h.del(mediaPath(media.id)),
          h.put(`${postPath(created.post.id)}/draft`, {
            title: '작업본',
            contentMd: imageMarkdown(media.path),
            tags: [],
            expectedPostVersion: 2,
          }),
        ]);

        expect(removed.status).toBeLessThan(SERVER_ERROR);
        expect(saved.status).toBe(OK);
        const draft = await h.prisma.postDraft.findUniqueOrThrow({
          where: { postId: created.post.id },
        });
        await expectOneOfOutcomes(removed, media, { ownerType: 'post_draft', ownerId: draft.id });
      }
    });

    it(`삭제와 글 생성을 ${ROUNDS}번 겹쳐도 500 이 없고 결과는 둘 중 하나다`, async () => {
      for (let round = 0; round < ROUNDS; round += 1) {
        await h.prisma.post.deleteMany();
        const media = await seedMedia(h.prisma, { withFile: true });

        const [removed, created] = await Promise.all([
          h.del(mediaPath(media.id)),
          h.post(POSTS_PATH, {
            title: `create race ${round}`,
            contentMd: imageMarkdown(media.path),
            tags: [],
          }),
        ]);

        expect(removed.status).toBeLessThan(SERVER_ERROR);
        expect(created.status).toBe(CREATED);
        await expectOneOfOutcomes(removed, media, {
          ownerType: 'post',
          ownerId: String((created.body as { post: { id: number } }).post.id),
        });
      }
    });

    it('같은 미디어 삭제 2개를 동시에 보내면 204 와 404 MEDIA_NOT_FOUND 하나씩이다', async () => {
      const media = await seedMedia(h.prisma, { withFile: true });

      const responses = await Promise.all([h.del(mediaPath(media.id)), h.del(mediaPath(media.id))]);

      expect(responses.map((response) => response.status).sort()).toEqual([NO_CONTENT, NOT_FOUND]);
      expect(await h.prisma.media.count()).toBe(0);
      expect(fileExists(media.path)).toBe(false);
    });

    it('업로드를 동시에 여러 개 보내도 모두 성공하고 경로가 서로 다르다', async () => {
      const file = await makeImage('png', { width: 100, height: 80 });

      const responses = await Promise.all(
        Array.from({ length: PARALLEL_UPLOADS }, (_, index) =>
          h.upload({ file, filename: `p${index}.png`, contentType: 'image/png', kind: 'image' }),
        ),
      );

      expect(responses.map((response) => response.status)).toEqual(
        Array(PARALLEL_UPLOADS).fill(CREATED),
      );
      const urls = responses.map((response) => (response.body as MediaBody).url);
      expect(new Set(urls).size).toBe(PARALLEL_UPLOADS);
      expect(storedFiles()).toHaveLength(PARALLEL_UPLOADS);
      expect(await h.prisma.media.count()).toBe(PARALLEL_UPLOADS);
    });
  });

  describe('순서를 고정한 경합 (Media 행 잠금, 규약 5·6-b)', () => {
    it('삭제가 먼저 Media 행을 잠그고 있으면 저장은 기다렸다가 그 URL 을 기록하지 않고 성공한다', async () => {
      const media = await seedMedia(h.prisma, { withFile: true });
      const created = await createViaApi(h, { title: 'blocked save' });
      let saveSettled = false;

      let pendingSave: PromiseLike<{ status: number }> | undefined;

      await h.prisma.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM media WHERE id = ${media.id}::uuid FOR UPDATE`;
          pendingSave = h
            .patch(postPath(created.post.id), {
              expectedVersion: 1,
              contentMd: imageMarkdown(media.path),
            })
            .then((response) => {
              saveSettled = true;
              return response;
            });
          await sleep(WAIT_FOR_BLOCK_MS);
          expect(saveSettled).toBe(false);
          await tx.media.delete({ where: { id: media.id } });
        },
        { timeout: TX_TIMEOUT_MS },
      );
      // 트랜잭션이 커밋된 뒤에야 기다리던 저장이 진행한다.
      const saved = await pendingSave;

      expect(saved?.status).toBe(OK);
      expect(await h.prisma.media.count()).toBe(0);
      expect(await h.prisma.mediaUsage.count()).toBe(0);
      const stored = await h.prisma.post.findUniqueOrThrow({ where: { id: created.post.id } });
      expect(stored.contentMd).toBe(imageMarkdown(media.path));
    });

    it('저장이 먼저 Media 행을 읽는 잠금을 잡고 있으면 삭제는 기다렸다가 409 MEDIA_IN_USE 다', async () => {
      const media = await seedMedia(h.prisma, { withFile: true });
      const created = await createViaApi(h, { title: 'blocked delete' });
      let deleteSettled = false;

      let pendingDelete: PromiseLike<{ status: number; body: Record<string, unknown> }> | undefined;

      await h.prisma.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM media WHERE id = ${media.id}::uuid FOR KEY SHARE`;
          await tx.mediaUsage.create({
            data: { mediaId: media.id, ownerType: 'post', ownerId: String(created.post.id) },
          });
          pendingDelete = h.del(mediaPath(media.id)).then((response) => {
            deleteSettled = true;
            return response;
          });
          await sleep(WAIT_FOR_BLOCK_MS);
          expect(deleteSettled).toBe(false);
        },
        { timeout: TX_TIMEOUT_MS },
      );
      const removed = (await pendingDelete) as { status: number; body: Record<string, unknown> };

      expect(removed.status).toBe(CONFLICT);
      expect(removed.body.code).toBe('MEDIA_IN_USE');
      expect(removed.body.usages).toEqual([
        { ownerType: 'post', ownerId: String(created.post.id) },
      ]);
      expect(await h.prisma.media.count()).toBe(1);
      expect(fileExists(media.path)).toBe(true);
    });
  });
});
