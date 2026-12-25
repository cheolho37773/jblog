import { createViaApi, withFailingInserts } from './fixtures/admin-posts-app';
import {
  createMediaHarness,
  fileExists,
  imageMarkdown,
  MEDIA_PATH,
  type MediaHarness,
  type MediaListBody,
  mediaPath,
  seedMedia,
  urlOf,
  usagesOfMedia,
  usedPathsOf,
} from './fixtures/media-app';
import { expectApiError } from './fixtures/portfolio';
import {
  ADMIN_PROJECTS_PATH,
  type AdminProjectBody,
  adminProjectPath,
  projectState,
} from './fixtures/projects';

// M4-03 동작 규약 4절(M1·M2): 프로젝트의 미디어 사용처(media_usages)와 삭제 보호 (백엔드 §5.5). 실제 PostgreSQL.
// Media 행은 DB 에 직접 넣고, 프로젝트는 실제 HTTP 로 저장한다.

const OK = 200;
const CREATED = 201;
const NO_CONTENT = 204;
const CONFLICT = 409;
const UNPROCESSABLE = 422;
const SERVER_ERROR = 500;
const OWNER_PROJECT = 'project';
const BASE = { title: 'Portfolio Project', summary: '한 줄 소개' };

describe('프로젝트 미디어 사용처와 삭제 보호 (실제 PostgreSQL)', () => {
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

  const newImage = () => seedMedia(h.prisma);
  const usedBy = (id: number) => usedPathsOf(h.prisma, OWNER_PROJECT, id);
  const ownerOf = (id: number) => ({ ownerType: OWNER_PROJECT, ownerId: String(id) });

  async function createOk(body: Record<string, unknown> = {}): Promise<number> {
    const response = await h.post(ADMIN_PROJECTS_PATH, { ...BASE, ...body });
    expect({ status: response.status, body: response.body }).toMatchObject({ status: CREATED });
    return (response.body as AdminProjectBody).id;
  }
  async function updateOk(id: number, body: Record<string, unknown>): Promise<void> {
    const response = await h.patch(adminProjectPath(id), body);
    expect({ status: response.status, body: response.body }).toMatchObject({ status: OK });
  }

  describe('기록과 교체 (M1)', () => {
    it.each([true, false])(
      '썸네일과 본문의 업로드 파일을 ownerType project, ownerId 프로젝트 id 로 기록한다(공개 %s)',
      async (isPublished) => {
        const [thumbnail, inBody, linked] = [await newImage(), await newImage(), await newImage()];

        const id = await createOk({
          thumbnailUrl: urlOf(thumbnail.path),
          contentMd: `${imageMarkdown(inBody.path)}\n\n[파일](${urlOf(linked.path)})`,
          isPublished,
        });

        for (const media of [thumbnail, inBody, linked]) {
          expect(await usagesOfMedia(h.prisma, media.id)).toEqual([ownerOf(id)]);
        }
      },
    );

    it('썸네일과 본문이 같은 파일이면 사용처는 1건이다', async () => {
      const media = await newImage();

      await createOk({ thumbnailUrl: urlOf(media.path), contentMd: imageMarkdown(media.path) });

      expect(await usagesOfMedia(h.prisma, media.id)).toHaveLength(1);
    });

    it('외부 URL·Media 행이 없는 경로는 저장은 되고 사용처는 남지 않는다', async () => {
      const missing = '2026/12/00000000-0000-4000-8000-000000000000.webp';

      await createOk({
        thumbnailUrl: 'https://example.com/a.png',
        contentMd: imageMarkdown(missing),
      });

      expect(await h.prisma.mediaUsage.count()).toBe(0);
    });

    it('썸네일·본문 중 하나만 바꾸면 그쪽만 교체되고 나머지 사용처는 유지된다', async () => {
      const [oldThumb, newThumb, oldBody, newBody] = [
        await newImage(),
        await newImage(),
        await newImage(),
        await newImage(),
      ];
      const id = await createOk({
        thumbnailUrl: urlOf(oldThumb.path),
        contentMd: imageMarkdown(oldBody.path),
      });

      await updateOk(id, { thumbnailUrl: urlOf(newThumb.path) });
      const afterThumbnail = await usedBy(id);
      await updateOk(id, { contentMd: imageMarkdown(newBody.path) });

      expect(afterThumbnail).toEqual([newThumb.path, oldBody.path].sort());
      expect(await usedBy(id)).toEqual([newThumb.path, newBody.path].sort());
    });

    it('미디어와 무관한 수정은 사용처를 유지하고, 둘 다 null 로 비우면 모두 사라진다', async () => {
      const [thumbnail, inBody] = [await newImage(), await newImage()];
      const id = await createOk({
        thumbnailUrl: urlOf(thumbnail.path),
        contentMd: imageMarkdown(inBody.path),
      });

      await updateOk(id, { title: '바뀜', techStackIds: [] });
      const afterTitle = await usedBy(id);
      await updateOk(id, { thumbnailUrl: null, contentMd: null });

      expect(afterTitle).toEqual([thumbnail.path, inBody.path].sort());
      expect(await h.prisma.mediaUsage.count()).toBe(0);
    });

    it('거부된 수정(422)과 실패한 저장(이벤트 기록 실패)은 사용처를 바꾸지 않는다', async () => {
      const [thumbnail, other] = [await newImage(), await newImage()];
      const id = await createOk({ thumbnailUrl: urlOf(thumbnail.path), isPublished: true });
      const before = await projectState(h.prisma);
      const contentMd = imageMarkdown(other.path);

      const rejected = await h.patch(adminProjectPath(id), { thumbnailUrl: null, contentMd });
      const failed = await withFailingInserts(h.prisma, 'revalidate_events', () =>
        h.patch(adminProjectPath(id), { contentMd }),
      );

      expect(rejected.status).toBe(UNPROCESSABLE);
      expect(failed.status).toBe(SERVER_ERROR);
      expect(await projectState(h.prisma)).toEqual(before);
    });

    it('프로젝트를 지우면 그 사용처만 지운다(같은 파일을 쓰는 다른 프로젝트·글은 유지)', async () => {
      const media = await newImage();
      const target = await createOk({ thumbnailUrl: urlOf(media.path) });
      const other = await createOk({ contentMd: imageMarkdown(media.path) });
      const post = await createViaApi(h, { title: '글', coverImageUrl: urlOf(media.path) });

      const response = await h.del(adminProjectPath(target));

      expect(response.status).toBe(NO_CONTENT);
      expect(await usagesOfMedia(h.prisma, media.id)).toEqual([
        { ownerType: 'post', ownerId: String(post.post.id) },
        ownerOf(other),
      ]);
    });
  });

  describe('삭제 보호와 목록 (M2)', () => {
    it.each([
      ['썸네일', (path: string) => ({ thumbnailUrl: urlOf(path) })],
      ['본문', (path: string) => ({ contentMd: imageMarkdown(path) })],
    ])(
      '%s에 쓰는 파일 삭제는 409 MEDIA_IN_USE + 사용처이고, 빼면 204 로 지워진다',
      async (_label, bodyWith) => {
        const media = await seedMedia(h.prisma, { withFile: true });
        const id = await createOk(bodyWith(media.path));

        const blocked = await h.del(mediaPath(media.id));

        expectApiError(blocked, {
          status: CONFLICT,
          code: 'MEDIA_IN_USE',
          path: mediaPath(media.id),
          extraKeys: ['usages'],
        });
        expect(blocked.body.usages).toEqual([ownerOf(id)]);
        expect(fileExists(media.path)).toBe(true);

        await updateOk(id, { thumbnailUrl: null, contentMd: null });
        expect((await h.del(mediaPath(media.id))).status).toBe(NO_CONTENT);
        expect(await h.prisma.media.count()).toBe(0);
        expect(fileExists(media.path)).toBe(false);
      },
    );

    it('프로젝트를 지우면 쓰던 파일을 삭제할 수 있다', async () => {
      const media = await newImage();
      const id = await createOk({ thumbnailUrl: urlOf(media.path) });
      const blocked = await h.del(mediaPath(media.id));
      await h.del(adminProjectPath(id));

      expect(blocked.status).toBe(CONFLICT);
      expect((await h.del(mediaPath(media.id))).status).toBe(NO_CONTENT);
    });

    it('미디어 목록의 usageCount 와 unused=true 에 프로젝트 사용처가 반영된다', async () => {
      const [shared, single, free] = [await newImage(), await newImage(), await newImage()];
      await createOk({
        thumbnailUrl: urlOf(shared.path),
        contentMd: imageMarkdown(single.path),
      });
      await createOk({ thumbnailUrl: urlOf(shared.path) });

      const all = (await h.get(MEDIA_PATH)).body as MediaListBody;
      const unused = (await h.get(`${MEDIA_PATH}?unused=true`)).body as MediaListBody;

      const counts = Object.fromEntries(all.items.map((item) => [item.id, item.usageCount]));
      expect(counts).toEqual({ [shared.id]: 2, [single.id]: 1, [free.id]: 0 });
      expect(unused.items.map((item) => item.id)).toEqual([free.id]);
    });

    it('UUID 문자열 검사는 글·작업본만 본다: 프로젝트 본문에 UUID 만 적힌 파일은 삭제된다', async () => {
      const media = await newImage();
      await createOk({ contentMd: `파일 이름 메모: ${media.id}` });

      expect((await h.del(mediaPath(media.id))).status).toBe(NO_CONTENT);
    });
  });
});
