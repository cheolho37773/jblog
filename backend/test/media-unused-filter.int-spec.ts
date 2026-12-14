import { randomUUID } from 'node:crypto';
import { expectErrorShape } from './fixtures/error-body';
import { createViaApi, seedPost } from './fixtures/admin-posts-app';
import {
  createMediaHarness,
  imageMarkdown,
  MEDIA_PATH,
  type MediaHarness,
  type MediaListBody,
  mediaPath,
  seedMedia,
  urlOf,
} from './fixtures/media-app';

// M3-12c0 규약 1~5: GET /api/admin/media?unused=true 는 사용처(MediaUsage) 0건인 미디어만 준다.
// 실제 PostgreSQL + 임시 UPLOAD_DIR. 시드는 DB 에 직접 넣는다.

const OK = 200;
const BAD_REQUEST = 400;
const UNAUTHORIZED = 401;
const NO_CONTENT = 204;
const CONFLICT = 409;
const MS_PER_MINUTE = 60_000;

describe('미디어 목록 unused 필터 (실제 PostgreSQL)', () => {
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
  const listBody = async (query = '') => (await list(query)).body as MediaListBody;
  const idsOf = (body: MediaListBody) => body.items.map((item) => item.id);
  const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * MS_PER_MINUTE);

  /** 사용처 행 1건을 직접 넣어 "사용 중"으로 만든다. */
  async function markUsed(mediaId: string): Promise<void> {
    const post = await seedPost(h.prisma);
    await h.prisma.mediaUsage.create({
      data: { mediaId, ownerType: 'post', ownerId: String(post.id) },
    });
  }

  describe('성공', () => {
    it('unused=true 는 사용처 0건만 최신순으로 주고 totalItems·totalPages 도 걸러진 수 기준이다', async () => {
      const usedNewest = await seedMedia(h.prisma, { createdAt: minutesAgo(1) });
      const unusedMiddle = await seedMedia(h.prisma, { createdAt: minutesAgo(10) });
      const unusedNewer = await seedMedia(h.prisma, { createdAt: minutesAgo(5) });
      const unusedOldest = await seedMedia(h.prisma, { createdAt: minutesAgo(30) });
      await markUsed(usedNewest.id);

      const response = await list('?unused=true');

      expect(response.status).toBe(OK);
      const body = response.body as MediaListBody;
      expect(idsOf(body)).toEqual([unusedNewer.id, unusedMiddle.id, unusedOldest.id]);
      expect(body.items.every((item) => item.usageCount === 0)).toBe(true);
      expect(body).toMatchObject({ page: 1, size: 20, totalItems: 3, totalPages: 1 });
    });

    it('unused=true 에 걸리는 미디어가 없으면 빈 페이지다(totalItems 0, totalPages 0)', async () => {
      const used = await seedMedia(h.prisma);
      await markUsed(used.id);

      const body = await listBody('?unused=true');

      expect(body).toEqual({ items: [], page: 1, size: 20, totalItems: 0, totalPages: 0 });
    });

    it('글·작업본 사용처가 둘 다 있어도 하나라도 있으면 unused=true 에서 빠진다', async () => {
      const draftOnly = await seedMedia(h.prisma, { createdAt: minutesAgo(1) });
      const unused = await seedMedia(h.prisma, { createdAt: minutesAgo(2) });
      await h.prisma.mediaUsage.create({
        data: { mediaId: draftOnly.id, ownerType: 'post_draft', ownerId: randomUUID() },
      });

      const body = await listBody('?unused=true');

      expect(idsOf(body)).toEqual([unused.id]);
    });

    it('unused=true&kind=image 는 두 조건을 모두 만족하는 것만 준다', async () => {
      const unusedImage = await seedMedia(h.prisma, { kind: 'IMAGE', createdAt: minutesAgo(1) });
      const usedImage = await seedMedia(h.prisma, { kind: 'IMAGE', createdAt: minutesAgo(2) });
      await seedMedia(h.prisma, {
        kind: 'DOCUMENT',
        path: `docs/${randomUUID()}.pdf`,
        mimeType: 'application/pdf',
        createdAt: minutesAgo(3),
      });
      await markUsed(usedImage.id);

      const body = await listBody('?unused=true&kind=image');

      expect(idsOf(body)).toEqual([unusedImage.id]);
      expect(body.totalItems).toBe(1);
    });

    it('unused=true&kind=document 는 두 조건을 모두 만족하는 것만 준다', async () => {
      const unusedDocument = await seedMedia(h.prisma, {
        kind: 'DOCUMENT',
        path: `docs/${randomUUID()}.pdf`,
        mimeType: 'application/pdf',
        createdAt: minutesAgo(1),
      });
      const usedDocument = await seedMedia(h.prisma, {
        kind: 'DOCUMENT',
        path: `docs/${randomUUID()}.pdf`,
        mimeType: 'application/pdf',
        createdAt: minutesAgo(2),
      });
      await seedMedia(h.prisma, { kind: 'IMAGE', createdAt: minutesAgo(3) });
      await markUsed(usedDocument.id);

      const body = await listBody('?unused=true&kind=document');

      expect(idsOf(body)).toEqual([unusedDocument.id]);
      expect(body.totalItems).toBe(1);
    });

    it('unused=true&page=2&size=2 는 걸러진 목록 기준으로 페이지가 나뉜다', async () => {
      // 최신순: u1(1분) used(2분) u2(3분) u3(4분) used(5분) u4(6분) u5(7분)
      const u1 = await seedMedia(h.prisma, { createdAt: minutesAgo(1) });
      const used1 = await seedMedia(h.prisma, { createdAt: minutesAgo(2) });
      const u2 = await seedMedia(h.prisma, { createdAt: minutesAgo(3) });
      const u3 = await seedMedia(h.prisma, { createdAt: minutesAgo(4) });
      const used2 = await seedMedia(h.prisma, { createdAt: minutesAgo(5) });
      const u4 = await seedMedia(h.prisma, { createdAt: minutesAgo(6) });
      const u5 = await seedMedia(h.prisma, { createdAt: minutesAgo(7) });
      await markUsed(used1.id);
      await markUsed(used2.id);

      const first = await listBody('?unused=true&page=1&size=2');
      const second = await listBody('?unused=true&page=2&size=2');
      const third = await listBody('?unused=true&page=3&size=2');
      const beyond = await listBody('?unused=true&page=4&size=2');

      expect(idsOf(first)).toEqual([u1.id, u2.id]);
      expect(idsOf(second)).toEqual([u3.id, u4.id]);
      expect(idsOf(third)).toEqual([u5.id]);
      expect(beyond.items).toEqual([]);
      expect(second).toMatchObject({ page: 2, size: 2, totalItems: 5, totalPages: 3 });
      expect(beyond.totalItems).toBe(5);
    });

    it('글을 저장해 사용처가 생기면 unused=true 에서 빠지고, 커버를 비우면 다시 나온다', async () => {
      const media = await seedMedia(h.prisma);
      expect(idsOf(await listBody('?unused=true'))).toEqual([media.id]);

      const created = await createViaApi(h, {
        title: '커버 사용',
        coverImageUrl: urlOf(media.path),
      });
      expect(idsOf(await listBody('?unused=true'))).toEqual([]);

      const cleared = await h.patch(`/api/admin/posts/${created.post.id}`, {
        expectedVersion: 1,
        coverImageUrl: null,
      });
      expect(cleared.status).toBe(OK);
      expect(idsOf(await listBody('?unused=true'))).toEqual([media.id]);
    });

    it('본문 이미지로 쓰다가 글을 지우면 다시 unused=true 에 나온다', async () => {
      const media = await seedMedia(h.prisma);
      const created = await createViaApi(h, {
        title: '본문 사용',
        contentMd: imageMarkdown(media.path),
      });
      expect(idsOf(await listBody('?unused=true'))).toEqual([]);

      const removed = await h.del(`/api/admin/posts/${created.post.id}?expectedVersion=1`);

      expect(removed.status).toBe(NO_CONTENT);
      expect(idsOf(await listBody('?unused=true'))).toEqual([media.id]);
    });

    it('본문에 UUID 문자열만 남은 미디어는 unused=true 에 나오지만 DELETE 는 409 다(규약 5)', async () => {
      const uuid = randomUUID();
      const media = await seedMedia(h.prisma, { path: `2026/12/${uuid}.webp` });
      await createViaApi(h, { title: 'UUID 본문', contentMd: `본문에 적힌 파일 ${uuid}` });

      const body = await listBody('?unused=true');
      const removal = await h.del(mediaPath(media.id));

      expect(idsOf(body)).toEqual([media.id]);
      expect(body.items[0]?.usageCount).toBe(0);
      expect(removal.status).toBe(CONFLICT);
      expect(removal.body.code).toBe('MEDIA_IN_USE');
      expect(await h.prisma.media.count()).toBe(1);
    });
  });

  describe('거부', () => {
    it.each(['?unused=1', '?unused=yes', '?unused=', '?unused=TRUE', '?unused=0'])(
      '잘못된 값 %s 는 400 VALIDATION_FAILED 이고 메시지에 unused 가 들어 있다',
      async (query) => {
        const response = await list(query);

        expect(response.status).toBe(BAD_REQUEST);
        expectErrorShape(response.body, {
          statusCode: BAD_REQUEST,
          code: 'VALIDATION_FAILED',
          path: MEDIA_PATH,
        });
        expect(JSON.stringify(response.body.message)).toContain('unused');
        // 쿼리 자체를 모르는 속성으로 거절하는 지금의 메시지가 아니라, 값 검증으로 거절해야 한다.
        expect(JSON.stringify(response.body.message)).not.toContain('should not exist');
      },
    );

    it('쿠키가 없으면 unused=true 도 401 이다', async () => {
      const response = await h.anonymous().get(`${MEDIA_PATH}?unused=true`);

      expect(response.status).toBe(UNAUTHORIZED);
    });
  });

  describe('회귀', () => {
    it('unused=false 는 사용 여부로 거르지 않고 생략과 같은 결과다', async () => {
      const used = await seedMedia(h.prisma, { createdAt: minutesAgo(1) });
      await seedMedia(h.prisma, { createdAt: minutesAgo(2) });
      await markUsed(used.id);

      const omitted = await listBody();
      const explicitFalse = await listBody('?unused=false');

      expect(explicitFalse).toEqual(omitted);
      expect(explicitFalse.totalItems).toBe(2);
      expect(explicitFalse.items.map((item) => item.usageCount)).toEqual([1, 0]);
    });

    it('unused 생략 시 사용처가 있는 미디어도 usageCount 와 함께 나온다', async () => {
      const used = await seedMedia(h.prisma);
      await markUsed(used.id);

      const body = await listBody();

      expect(idsOf(body)).toEqual([used.id]);
      expect(body.items[0]?.usageCount).toBe(1);
    });

    it('unused=false&kind=image 는 kind 필터만 적용한다', async () => {
      const image = await seedMedia(h.prisma, { kind: 'IMAGE', createdAt: minutesAgo(1) });
      await seedMedia(h.prisma, {
        kind: 'DOCUMENT',
        path: `docs/${randomUUID()}.pdf`,
        mimeType: 'application/pdf',
        createdAt: minutesAgo(2),
      });
      await markUsed(image.id);

      const body = await listBody('?unused=false&kind=image');

      expect(idsOf(body)).toEqual([image.id]);
    });
  });
});
