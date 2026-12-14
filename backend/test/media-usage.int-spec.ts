import {
  type AdminDetail,
  createViaApi,
  POSTS_PATH,
  postPath,
  withFailingInserts,
} from './fixtures/admin-posts-app';
import {
  createMediaHarness,
  imageMarkdown,
  type MediaHarness,
  seedMedia,
  urlOf,
  usagesOfMedia,
  usedPathsOf,
} from './fixtures/media-app';

// M3-08 규약 6·6-a: 글·작업본 저장 경로의 사용처 추적(media_usages). 실제 PostgreSQL.
// 업로드 변환에 기대지 않도록 Media 행은 DB 에 직접 넣고, 글·작업본은 실제 HTTP 로 저장한다.

const OK = 200;
const CREATED = 201;
const NO_CONTENT = 204;
const SERVER_ERROR = 500;

describe('사용처 추적 media_usages (실제 PostgreSQL)', () => {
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

  const newMedia = () => seedMedia(h.prisma);
  const postUsage = (id: number) => usedPathsOf(h.prisma, 'post', id);
  const draftUsage = (draftId: string) => usedPathsOf(h.prisma, 'post_draft', draftId);
  const usageTotal = () => h.prisma.mediaUsage.count();

  const putDraft = (id: number, version: number, body: Record<string, unknown>) =>
    h.put(`${postPath(id)}/draft`, {
      title: '작업본',
      contentMd: '작업본 본문',
      tags: [],
      expectedPostVersion: version,
      ...body,
    });

  /** 발행 글 + 작업본. 글과 작업본이 서로 다른 미디어를 쓰는 상태. */
  async function publishedWithDraft(postMedia: string, draftMedia: string) {
    // 공개 글의 본문은 직접 수정할 수 없으므로 초안으로 만들어 발행한다(발행 뒤 version 2).
    const created = await createViaApi(h, {
      title: '공개 글',
      contentMd: imageMarkdown(postMedia),
    });
    const published = await h.post(`${postPath(created.post.id)}/publish`, { expectedVersion: 1 });
    expect(published.status).toBe(OK);
    const saved = await putDraft(created.post.id, 2, { contentMd: imageMarkdown(draftMedia) });
    expect(saved.status).toBe(OK);
    const detail = saved.body as AdminDetail;
    return { postId: created.post.id, draftId: detail.draft?.draftId as string, version: 2 };
  }

  describe('글 생성·초안 저장 → post 사용처', () => {
    it('본문의 업로드 URL 을 사용처로 기록한다(ownerId 는 글 id 문자열)', async () => {
      const media = await newMedia();

      const created = await createViaApi(h, {
        title: 'with image',
        contentMd: `앞\n${imageMarkdown(media.path)}\n뒤`,
      });

      expect(await usagesOfMedia(h.prisma, media.id)).toEqual([
        { ownerType: 'post', ownerId: String(created.post.id) },
      ]);
    });

    it('커버 이미지 URL 도 사용처로 기록한다', async () => {
      const media = await newMedia();

      const created = await createViaApi(h, { title: 'cover', coverImageUrl: urlOf(media.path) });

      expect(await postUsage(created.post.id)).toEqual([media.path]);
    });

    it('같은 URL 을 본문에 여러 번, 커버에도 써도 사용처는 1행이다', async () => {
      const media = await newMedia();
      const image = imageMarkdown(media.path);

      const created = await createViaApi(h, {
        title: 'dup',
        contentMd: `${image}\n\n${image}\n\n<img src="${urlOf(media.path)}">`,
        coverImageUrl: urlOf(media.path),
      });

      expect(await usagesOfMedia(h.prisma, media.id)).toHaveLength(1);
      expect(await postUsage(created.post.id)).toEqual([media.path]);
    });

    it('여러 미디어를 쓰면 미디어마다 1행이다', async () => {
      const [first, second] = [await newMedia(), await newMedia()];

      const created = await createViaApi(h, {
        title: 'two',
        contentMd: `${imageMarkdown(first.path)}\n${imageMarkdown(second.path)}`,
      });

      expect(await postUsage(created.post.id)).toEqual([first.path, second.path].sort());
    });

    it('Media 행이 없는 경로·시드 이미지·외부 URL 은 무시하고 저장은 성공한다', async () => {
      const contentMd = [
        imageMarkdown('2026/12/00000000-0000-4000-8000-000000000000.webp'),
        '![seed](/uploads/seed/cover-1.png)',
        '![other](https://example.com/a.png)',
        '![relative](images/a.png)',
      ].join('\n');

      const response = await h.post(POSTS_PATH, {
        title: 'ignored',
        contentMd,
        coverImageUrl: '/uploads/seed/cover-1.png',
        tags: [],
      });

      expect(response.status).toBe(CREATED);
      expect(await usageTotal()).toBe(0);
    });

    it('상대 기준(/uploads)에서는 다른 호스트의 같은 경로도 사용처로 기록한다 (Codex r4 결정: 넉넉한 기록)', async () => {
      const media = await newMedia();

      const created = await createViaApi(h, {
        title: 'other host',
        contentMd: `![external](https://cdn.example.com${urlOf(media.path)})`,
      });

      expect(await postUsage(created.post.id)).toEqual([media.path]);
    });

    it('초안 PATCH 로 본문을 바꾸면 사용처가 전체 교체된다', async () => {
      const [first, second] = [await newMedia(), await newMedia()];
      const created = await createViaApi(h, {
        title: 'swap',
        contentMd: imageMarkdown(first.path),
      });

      const response = await h.patch(postPath(created.post.id), {
        expectedVersion: 1,
        contentMd: imageMarkdown(second.path),
      });

      expect(response.status).toBe(OK);
      expect(await postUsage(created.post.id)).toEqual([second.path]);
      expect(await usagesOfMedia(h.prisma, first.id)).toEqual([]);
    });

    it('본문에서 이미지를 빼면 사용처가 사라진다', async () => {
      const media = await newMedia();
      const created = await createViaApi(h, {
        title: 'drop',
        contentMd: imageMarkdown(media.path),
      });

      await h.patch(postPath(created.post.id), { expectedVersion: 1, contentMd: '이미지 없음' });

      expect(await usageTotal()).toBe(0);
    });

    it('커버를 다른 미디어 URL 로 바꾸면 이전 커버 사용처가 사라진다', async () => {
      const [before, after] = [await newMedia(), await newMedia()];
      const created = await createViaApi(h, {
        title: 'cover swap',
        coverImageUrl: urlOf(before.path),
      });

      const response = await h.patch(postPath(created.post.id), {
        expectedVersion: 1,
        coverImageUrl: urlOf(after.path),
      });

      expect(response.status).toBe(OK);
      expect(await postUsage(created.post.id)).toEqual([after.path]);
    });

    it('커버를 미디어가 아닌 외부 URL 로 바꾸면 사용처가 사라진다', async () => {
      const media = await newMedia();
      const created = await createViaApi(h, {
        title: 'cover external',
        coverImageUrl: urlOf(media.path),
      });

      const response = await h.patch(postPath(created.post.id), {
        expectedVersion: 1,
        coverImageUrl: 'https://example.com/cover.png',
      });

      expect(response.status).toBe(OK);
      expect(await usageTotal()).toBe(0);
    });

    it('커버만 바꿔도 본문 사용처는 유지되고 커버 사용처가 더해진다', async () => {
      const [bodyMedia, coverMedia] = [await newMedia(), await newMedia()];
      const created = await createViaApi(h, {
        title: 'both',
        contentMd: imageMarkdown(bodyMedia.path),
      });

      await h.patch(postPath(created.post.id), {
        expectedVersion: 1,
        coverImageUrl: urlOf(coverMedia.path),
      });

      expect(await postUsage(created.post.id)).toEqual([bodyMedia.path, coverMedia.path].sort());
    });

    it('본문·커버가 요청에 없는 PATCH(제목만)는 사용처를 바꾸지 않는다', async () => {
      const media = await newMedia();
      const created = await createViaApi(h, {
        title: 'keep',
        contentMd: imageMarkdown(media.path),
      });

      const response = await h.patch(postPath(created.post.id), {
        expectedVersion: 1,
        title: '제목만',
      });

      expect(response.status).toBe(OK);
      expect(await postUsage(created.post.id)).toEqual([media.path]);
    });

    it('slug 변경 같은 다른 저장 경로도 사용처를 그대로 둔다', async () => {
      const media = await newMedia();
      const created = await createViaApi(h, {
        title: 'slug',
        contentMd: imageMarkdown(media.path),
      });
      // slug 변경은 발행한 글에만 허용된다(발행 뒤 version 2).
      await h.post(`${postPath(created.post.id)}/publish`, { expectedVersion: 1 });

      const response = await h.post(`${postPath(created.post.id)}/slug`, {
        expectedVersion: 2,
        slug: 'renamed-slug',
      });

      expect(response.status).toBe(OK);
      expect(await postUsage(created.post.id)).toEqual([media.path]);
    });
  });

  describe('작업본 저장 → post_draft 사용처', () => {
    it('최초 저장은 작업본 id(draft.id)로 사용처를 기록하고 글 사용처는 건드리지 않는다', async () => {
      const [postMedia, draftMedia] = [await newMedia(), await newMedia()];
      const { postId, draftId } = await publishedWithDraft(postMedia.path, draftMedia.path);

      expect(await postUsage(postId)).toEqual([postMedia.path]);
      expect(await draftUsage(draftId)).toEqual([draftMedia.path]);
      const row = await h.prisma.postDraft.findUniqueOrThrow({ where: { postId } });
      expect(row.id).toBe(draftId);
    });

    it('재저장은 작업본 사용처를 전체 교체한다', async () => {
      const [postMedia, first, second] = [await newMedia(), await newMedia(), await newMedia()];
      const { postId, draftId } = await publishedWithDraft(postMedia.path, first.path);
      const saved = (await h.prisma.postDraft.findUniqueOrThrow({ where: { postId } })).version;

      const response = await h.put(`${postPath(postId)}/draft`, {
        title: '작업본',
        contentMd: imageMarkdown(second.path),
        coverImageUrl: urlOf(first.path),
        tags: [],
        draftId,
        expectedVersion: saved,
      });

      expect(response.status).toBe(OK);
      expect(await draftUsage(draftId)).toEqual([first.path, second.path].sort());
      expect(await postUsage(postId)).toEqual([postMedia.path]);
    });

    it('작업본에서도 없는 경로·시드·외부 URL 은 무시한다', async () => {
      const created = await createViaApi(h, { title: 'ignored draft' });
      await h.post(`${postPath(created.post.id)}/publish`, { expectedVersion: 1 });

      const response = await putDraft(created.post.id, 2, {
        contentMd: '![seed](/uploads/seed/a.png) ![x](https://example.com/uploads/2026/12/a.webp)',
        coverImageUrl: '/uploads/seed/a.png',
      });

      expect(response.status).toBe(OK);
      expect(await usageTotal()).toBe(0);
    });
  });

  describe('수정사항 발행·폐기·unpublish', () => {
    it('수정사항 발행: 글 사용처를 작업본 내용으로 다시 계산하고 작업본 사용처는 지운다', async () => {
      const [postMedia, draftMedia] = [await newMedia(), await newMedia()];
      const { postId, draftId } = await publishedWithDraft(postMedia.path, draftMedia.path);
      const draftVersion = (await h.prisma.postDraft.findUniqueOrThrow({ where: { postId } }))
        .version;

      const response = await h.post(`${postPath(postId)}/draft/publish`, {
        draftId,
        expectedVersion: draftVersion,
      });

      expect(response.status).toBe(OK);
      expect(await postUsage(postId)).toEqual([draftMedia.path]);
      expect(await draftUsage(draftId)).toEqual([]);
      expect(await usageTotal()).toBe(1);
    });

    it('작업본 폐기: 작업본 사용처만 지우고 글 사용처는 그대로다', async () => {
      const [postMedia, draftMedia] = [await newMedia(), await newMedia()];
      const { postId, draftId } = await publishedWithDraft(postMedia.path, draftMedia.path);
      const draftVersion = (await h.prisma.postDraft.findUniqueOrThrow({ where: { postId } }))
        .version;

      const response = await h.del(
        `${postPath(postId)}/draft?draftId=${draftId}&expectedVersion=${draftVersion}`,
      );

      expect(response.status).toBe(OK);
      expect(await postUsage(postId)).toEqual([postMedia.path]);
      expect(await usageTotal()).toBe(1);
    });

    it('unpublish mergeDraft=true: 글 사용처를 작업본 내용으로 다시 계산하고 작업본 사용처는 지운다', async () => {
      const [postMedia, draftMedia] = [await newMedia(), await newMedia()];
      const { postId, draftId, version } = await publishedWithDraft(
        postMedia.path,
        draftMedia.path,
      );
      const draftVersion = (await h.prisma.postDraft.findUniqueOrThrow({ where: { postId } }))
        .version;

      const response = await h.post(`${postPath(postId)}/unpublish`, {
        expectedVersion: version,
        mergeDraft: true,
        draftId,
        expectedDraftVersion: draftVersion,
      });

      expect(response.status).toBe(OK);
      expect(await postUsage(postId)).toEqual([draftMedia.path]);
      expect(await draftUsage(draftId)).toEqual([]);
      expect(await usageTotal()).toBe(1);
    });

    it('unpublish mergeDraft=false: 글 사용처는 그대로이고 작업본 사용처는 지운다', async () => {
      const [postMedia, draftMedia] = [await newMedia(), await newMedia()];
      const { postId, draftId, version } = await publishedWithDraft(
        postMedia.path,
        draftMedia.path,
      );
      const draftVersion = (await h.prisma.postDraft.findUniqueOrThrow({ where: { postId } }))
        .version;

      const response = await h.post(`${postPath(postId)}/unpublish`, {
        expectedVersion: version,
        mergeDraft: false,
        draftId,
        expectedDraftVersion: draftVersion,
      });

      expect(response.status).toBe(OK);
      expect(await postUsage(postId)).toEqual([postMedia.path]);
      expect(await usageTotal()).toBe(1);
    });

    it('작업본이 없는 글의 unpublish 는 글 사용처를 그대로 둔다', async () => {
      const media = await newMedia();
      const created = await createViaApi(h, {
        title: 'plain',
        contentMd: imageMarkdown(media.path),
      });
      await h.post(`${postPath(created.post.id)}/publish`, { expectedVersion: 1 });

      const response = await h.post(`${postPath(created.post.id)}/unpublish`, {
        expectedVersion: 2,
      });

      expect(response.status).toBe(OK);
      expect(await postUsage(created.post.id)).toEqual([media.path]);
    });
  });

  describe('글 삭제', () => {
    it('글을 지우면 post·post_draft 사용처가 모두 사라진다', async () => {
      const [postMedia, draftMedia] = [await newMedia(), await newMedia()];
      const { postId, version } = await publishedWithDraft(postMedia.path, draftMedia.path);
      expect(await usageTotal()).toBe(2);

      const response = await h.del(`${postPath(postId)}?expectedVersion=${version}`);

      expect(response.status).toBe(NO_CONTENT);
      expect(await usageTotal()).toBe(0);
      expect(await h.prisma.media.count()).toBe(2);
    });

    it('다른 글의 사용처는 지우지 않는다', async () => {
      const shared = await newMedia();
      const first = await createViaApi(h, {
        title: 'first',
        contentMd: imageMarkdown(shared.path),
      });
      const second = await createViaApi(h, {
        title: 'second',
        contentMd: imageMarkdown(shared.path),
      });

      await h.del(`${postPath(first.post.id)}?expectedVersion=1`);

      expect(await usagesOfMedia(h.prisma, shared.id)).toEqual([
        { ownerType: 'post', ownerId: String(second.post.id) },
      ]);
    });
  });

  describe('롤백', () => {
    it('글 저장이 실패하면(태그 저장 오류) 사용처는 저장 전 그대로다', async () => {
      const [before, after] = [await newMedia(), await newMedia()];
      const created = await createViaApi(h, {
        title: 'rollback',
        contentMd: imageMarkdown(before.path),
      });

      const response = await withFailingInserts(h.prisma, 'post_tags', () =>
        h.patch(postPath(created.post.id), {
          expectedVersion: 1,
          contentMd: imageMarkdown(after.path),
          tags: ['새태그'],
        }),
      );

      expect(response.status).toBeGreaterThanOrEqual(SERVER_ERROR);
      expect(await postUsage(created.post.id)).toEqual([before.path]);
      const stored = await h.prisma.post.findUniqueOrThrow({ where: { id: created.post.id } });
      expect(stored.contentMd).toBe(imageMarkdown(before.path));
    });

    it('글 생성이 실패하면 사용처가 남지 않는다', async () => {
      const media = await newMedia();

      const response = await withFailingInserts(h.prisma, 'post_slugs', () =>
        h.post(POSTS_PATH, { title: 'fail', contentMd: imageMarkdown(media.path), tags: [] }),
      );

      expect(response.status).toBeGreaterThanOrEqual(SERVER_ERROR);
      expect(await h.prisma.post.count()).toBe(0);
      expect(await usageTotal()).toBe(0);
    });
  });
});
