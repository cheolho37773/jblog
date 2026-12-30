import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import {
  createViaApi,
  postPath,
  seedDraftOf,
  seedPost,
  type AdminDetail,
} from './fixtures/admin-posts-app';
import { expectErrorShape } from './fixtures/error-body';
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
import {
  ADMIN_EXPERIENCES_PATH,
  ADMIN_PROFILE_PATH,
  type AdminExperienceBody,
  profileBody,
  PROFILE_ROW_ID,
} from './fixtures/portfolio';
import { ADMIN_PROJECTS_PATH, type AdminProjectBody } from './fixtures/projects';

// M4-U8e 규약 1~12: GET /api/admin/media/:id/usages (백엔드 §5.5 "사용처 보기"). 실제 PostgreSQL.
// Media 행은 DB 에 직접 넣고, 사용처는 가능한 한 실제 저장 API(글·작업본·프로젝트·경력·프로필)로 만든다.
// 안전장치로만 찾는 글·작업본과 대상이 없어진 기록만 DB 에 직접 넣는다(API 로는 만들 수 없는 상태).

const OK = 200;
const CREATED = 201;
const BAD_REQUEST = 400;
const UNAUTHORIZED = 401;
const NOT_FOUND = 404;
const CONFLICT = 409;
const MISSING_ID = 999_999;
const PROFILE_OWNER_ID = String(PROFILE_ROW_ID);
const USAGE_ITEM_KEYS = ['ownerId', 'ownerType', 'postId', 'title'];
const EXPERIENCE_BASE = {
  role: 'Engineer',
  startedOn: '2024-01-01',
  description: '더미 업무 설명',
};
const PROJECT_BASE = { summary: '한 줄 소개' };

interface UsageItem {
  ownerType: 'post' | 'post_draft' | 'project' | 'experience' | 'profile';
  ownerId: string;
  title: string | null;
  postId: number | null;
}
interface UsagesBody {
  items: UsageItem[];
}

const usagesPath = (id: string): string => `${mediaPath(id)}/usages`;
/** 파일 이름의 UUID(안전장치가 본문·커버에서 찾는 문자열). */
const uuidOf = (path: string): string => (path.split('/').pop() ?? '').replace(/\.[^.]+$/, '');
const pairOf = (item: { ownerType: string; ownerId: string }): string =>
  `${item.ownerType}:${item.ownerId}`;

// 요청 하나가 DB 로 보낸 SQL 수를 센다. 앱의 Prisma 어댑터가 쓰는 pg 의 Client.query 를 감시한다.
// 한계: 앱과 테스트가 같은 프로세스라서 세는 동안 다른 호출이 없어야 하고(요청을 기다린 뒤 센다),
// BEGIN·COMMIT 같은 제어 문장도 센다(항목 수와 상관없이 일정하므로 비교에는 영향이 없다).
const nodeRequire = createRequire(__filename);
type PgClientModule = { Client: { prototype: { query: (...args: unknown[]) => unknown } } };
async function countSql(run: () => Promise<unknown>): Promise<number> {
  const adapterEntry = nodeRequire.resolve('@prisma/adapter-pg');
  const pg = nodeRequire(nodeRequire.resolve('pg', { paths: [adapterEntry] })) as PgClientModule;
  const original = pg.Client.prototype.query;
  let count = 0;
  pg.Client.prototype.query = function (this: unknown, ...args: unknown[]) {
    count += 1;
    return original.apply(this, args);
  };
  try {
    await run();
  } finally {
    pg.Client.prototype.query = original;
  }
  return count;
}

describe('미디어 사용처 조회 GET /api/admin/media/:id/usages (실제 PostgreSQL)', () => {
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
  const fetchUsages = async (id: string): Promise<UsageItem[]> => {
    const response = await h.get(usagesPath(id));
    expect({ status: response.status, body: response.body }).toMatchObject({ status: OK });
    return (response.body as UsagesBody).items;
  };

  async function createPost(title: string, mediaPath: string): Promise<AdminDetail> {
    return createViaApi(h, { title, contentMd: imageMarkdown(mediaPath) });
  }
  /** 글을 발행한 뒤 작업본을 저장한다(작업본은 발행된 글에만 생긴다). 작업본 id 를 돌려준다. */
  async function publishWithDraft(
    postTitle: string,
    postMedia: string,
    draft: { title: string; contentMd: string },
  ): Promise<{ postId: number; draftId: string }> {
    const created = await createPost(postTitle, postMedia);
    const published = await h.post(`${postPath(created.post.id)}/publish`, { expectedVersion: 1 });
    expect(published.status).toBe(OK);
    const saved = await h.put(`${postPath(created.post.id)}/draft`, {
      tags: [],
      expectedPostVersion: 2,
      ...draft,
    });
    expect(saved.status).toBe(OK);
    const draftId = (saved.body as AdminDetail).draft?.draftId as string;
    return { postId: created.post.id, draftId };
  }
  async function createProject(title: string, mediaPath: string): Promise<number> {
    const response = await h.post(ADMIN_PROJECTS_PATH, {
      ...PROJECT_BASE,
      title,
      thumbnailUrl: urlOf(mediaPath),
    });
    expect(response.status).toBe(CREATED);
    return (response.body as AdminProjectBody).id;
  }
  async function createExperience(company: string, mediaPath: string): Promise<number> {
    const response = await h.post(ADMIN_EXPERIENCES_PATH, {
      ...EXPERIENCE_BASE,
      company,
      logoUrl: urlOf(mediaPath),
    });
    expect(response.status).toBe(CREATED);
    return (response.body as AdminExperienceBody).id;
  }
  async function saveProfile(mediaPath: string): Promise<void> {
    const response = await h.put(ADMIN_PROFILE_PATH, profileBody({ avatarUrl: urlOf(mediaPath) }));
    expect(response.status).toBe(OK);
  }
  const trackOnly = (mediaId: string, ownerType: string, ownerId: string) =>
    h.prisma.mediaUsage.create({ data: { mediaId, ownerType, ownerId } });

  describe('응답 형식과 종류별 title·postId (규약 2·4·5)', () => {
    it('다섯 종류가 각각 title·postId 를 갖고 항목은 네 키뿐이다', async () => {
      const media = await newMedia();
      const post = await createPost('공개 전 글', media.path);
      const draft = await publishWithDraft('발행 글', media.path, {
        title: '작업본 제목',
        contentMd: imageMarkdown(media.path),
      });
      const projectId = await createProject('프로젝트 이름', media.path);
      const experienceId = await createExperience('회사 이름', media.path);
      await saveProfile(media.path);

      const items = await fetchUsages(media.id);

      expect(items).toEqual(
        expect.arrayContaining([
          {
            ownerType: 'post',
            ownerId: String(post.post.id),
            title: '공개 전 글',
            postId: post.post.id,
          },
          {
            ownerType: 'post',
            ownerId: String(draft.postId),
            title: '발행 글',
            postId: draft.postId,
          },
          {
            ownerType: 'post_draft',
            ownerId: draft.draftId,
            title: '작업본 제목',
            postId: draft.postId,
          },
          {
            ownerType: 'project',
            ownerId: String(projectId),
            title: '프로젝트 이름',
            postId: null,
          },
          {
            ownerType: 'experience',
            ownerId: String(experienceId),
            title: '회사 이름',
            postId: null,
          },
          { ownerType: 'profile', ownerId: PROFILE_OWNER_ID, title: null, postId: null },
        ]),
      );
      expect(items).toHaveLength(6);
      for (const item of items) expect(Object.keys(item).sort()).toEqual(USAGE_ITEM_KEYS);
    });

    it('사용처가 없으면 200 { items: [] } 다', async () => {
      const media = await newMedia();

      const response = await h.get(usagesPath(media.id));

      expect(response.status).toBe(OK);
      expect(response.body).toEqual({ items: [] });
    });

    it('쿼리를 보내도 쪽 나누기 없이 전부 돌려준다', async () => {
      const media = await newMedia();
      for (const title of ['가', '나', '다']) await createPost(title, media.path);

      const response = await h.get(`${usagesPath(media.id)}?page=2&size=1`);

      expect(response.status).toBe(OK);
      expect((response.body as UsagesBody).items).toHaveLength(3);
    });
  });

  describe('글과 작업본 (규약 4·5·7)', () => {
    it('글과 작업본이 모두 쓰면 두 항목이고 작업본 title 은 작업본의 제목이다(글 제목과 다르다)', async () => {
      const media = await newMedia();
      const { postId, draftId } = await publishWithDraft('글 제목', media.path, {
        title: '작업본만의 제목',
        contentMd: imageMarkdown(media.path),
      });

      const items = await fetchUsages(media.id);

      expect(items).toEqual([
        { ownerType: 'post', ownerId: String(postId), title: '글 제목', postId },
        { ownerType: 'post_draft', ownerId: draftId, title: '작업본만의 제목', postId },
      ]);
    });

    it('작업본에서만 쓰면 작업본 항목 하나이고 postId 는 속한 글의 id 다', async () => {
      const media = await newMedia();
      const other = await newMedia();
      const { postId, draftId } = await publishWithDraft('다른 이미지 글', other.path, {
        title: '작업본 제목',
        contentMd: imageMarkdown(media.path),
      });

      const items = await fetchUsages(media.id);

      expect(items).toEqual([
        { ownerType: 'post_draft', ownerId: draftId, title: '작업본 제목', postId },
      ]);
    });
  });

  describe('안전장치(파일 UUID 문자열)와 합집합 (규약 3)', () => {
    it('추적 기록 없이 본문에 UUID 만 남은 글·작업본도 나오고, 목록의 사용처 수는 0 이다', async () => {
      const media = await newMedia();
      const post = await seedPost(h.prisma, {
        title: '안전장치 글',
        contentMd: `코드 \`${uuidOf(media.path)}\``,
      });
      const owner = await seedPost(h.prisma, { title: '작업본 주인 글', status: 'PUBLISHED' });
      const draft = await seedDraftOf(h.prisma, owner.id, {
        title: '안전장치 작업본',
        coverImageUrl: `x/${uuidOf(media.path).toUpperCase()}.webp`,
      });

      const items = await fetchUsages(media.id);

      expect(items).toEqual([
        { ownerType: 'post', ownerId: String(post.id), title: '안전장치 글', postId: post.id },
        { ownerType: 'post_draft', ownerId: draft.id, title: '안전장치 작업본', postId: owner.id },
      ]);
      const list = (await h.get(MEDIA_PATH)).body as MediaListBody;
      expect(list.items.find((item) => item.id === media.id)?.usageCount).toBe(0);
    });

    it('추적 기록과 UUID 문자열 두 경로에 모두 걸린 글은 한 번만 나온다', async () => {
      const media = await newMedia();
      const created = await createPost('두 경로 글', media.path);
      await h.prisma.post.update({
        where: { id: created.post.id },
        data: { contentMd: `${imageMarkdown(media.path)}\n\`${uuidOf(media.path)}\`` },
      });

      const items = await fetchUsages(media.id);

      expect(items).toHaveLength(1);
      expect(items[0]).toMatchObject({ ownerType: 'post', ownerId: String(created.post.id) });
    });

    it('삭제가 거부될 때의 usages 와 같은 대상이다(다섯 종류와 안전장치 포함)', async () => {
      const media = await seedMedia(h.prisma, { withFile: true });
      await createPost('추적 글', media.path);
      await publishWithDraft('발행 글', media.path, {
        title: '작업본',
        contentMd: imageMarkdown(media.path),
      });
      await createProject('프로젝트', media.path);
      await createExperience('회사', media.path);
      await saveProfile(media.path);
      await seedPost(h.prisma, { contentMd: `\`${uuidOf(media.path)}\`` });

      const items = await fetchUsages(media.id);
      const refused = await h.del(mediaPath(media.id));

      expect(refused.status).toBe(CONFLICT);
      const refusedUsages = refused.body.usages as Array<{ ownerType: string; ownerId: string }>;
      expect(items.map(pairOf).sort()).toEqual(refusedUsages.map(pairOf).sort());
      expect(items).toHaveLength(refusedUsages.length);
    });
  });

  describe('없어진 대상 (규약 6)', () => {
    it('기록만 남고 대상 행이 없으면 항목은 그대로 두고 title·postId 는 null 이다(500 아님)', async () => {
      const media = await newMedia();
      const ghostDraft = randomUUID();
      await trackOnly(media.id, 'post', String(MISSING_ID));
      await trackOnly(media.id, 'post_draft', ghostDraft);
      await trackOnly(media.id, 'project', String(MISSING_ID));
      await trackOnly(media.id, 'experience', String(MISSING_ID));

      const items = await fetchUsages(media.id);

      expect(items).toEqual([
        { ownerType: 'post', ownerId: String(MISSING_ID), title: null, postId: null },
        { ownerType: 'post_draft', ownerId: ghostDraft, title: null, postId: null },
        { ownerType: 'project', ownerId: String(MISSING_ID), title: null, postId: null },
        { ownerType: 'experience', ownerId: String(MISSING_ID), title: null, postId: null },
      ]);
    });

    it('숫자가 아닌 ownerId 의 글 기록도 500 없이 null 로 나온다', async () => {
      const media = await newMedia();
      await trackOnly(media.id, 'post', 'not-a-number');

      const items = await fetchUsages(media.id);

      expect(items).toEqual([
        { ownerType: 'post', ownerId: 'not-a-number', title: null, postId: null },
      ]);
    });

    it.each(['1.5', '-99999999999', '-1', '1e3', '0x10', ' 7', ''])(
      '정수 표기가 아닌 ownerId(%j)도 500 없이 null 로 나온다',
      async (ownerId) => {
        const media = await newMedia();
        await trackOnly(media.id, 'post', ownerId);

        expect(await fetchUsages(media.id)).toEqual([
          { ownerType: 'post', ownerId, title: null, postId: null },
        ]);
      },
    );
  });

  describe('순서 (규약 8)', () => {
    it('종류 순서는 post → post_draft → project → experience → profile 이다', async () => {
      const media = await newMedia();
      await saveProfile(media.path);
      await createExperience('회사', media.path);
      await createProject('프로젝트', media.path);
      await publishWithDraft('발행 글', media.path, {
        title: '작업본',
        contentMd: imageMarkdown(media.path),
      });

      const items = await fetchUsages(media.id);

      expect(items.map((item) => item.ownerType)).toEqual([
        'post',
        'post_draft',
        'project',
        'experience',
        'profile',
      ]);
    });

    it('같은 종류 안에서는 이름순(한국어 정렬)이고 이름 없는 항목은 뒤다', async () => {
      const media = await newMedia();
      for (const title of ['다람쥐', '가방', '나비']) await createProject(title, media.path);
      await trackOnly(media.id, 'project', String(MISSING_ID));

      const items = await fetchUsages(media.id);

      expect(items.map((item) => item.title)).toEqual(['가방', '나비', '다람쥐', null]);
    });

    it('이름이 같으면 ownerId 순이다(몇 번을 불러도 같다)', async () => {
      const media = await newMedia();
      for (let count = 0; count < 3; count += 1) await createProject('같은 이름', media.path);
      // 문자열 순과 숫자 순이 갈리는 값: 문자열 순이면 "1000000" 이 "999999" 앞이다.
      await trackOnly(media.id, 'project', '999999');
      await trackOnly(media.id, 'project', '1000000');

      const first = await fetchUsages(media.id);
      const second = await fetchUsages(media.id);

      const same = first.filter((item) => item.title === '같은 이름').map((item) => item.ownerId);
      expect(same).toEqual([...same].sort());
      const nameless = first.filter((item) => item.title === null).map((item) => item.ownerId);
      expect(nameless).toEqual(['1000000', '999999']);
      expect(first.slice(-2).map((item) => item.title)).toEqual([null, null]);
      expect(second).toEqual(first);
    });
  });

  describe('거부 (규약 9)', () => {
    it('없는 미디어는 404 MEDIA_NOT_FOUND 다', async () => {
      const missing = randomUUID();

      const response = await h.get(usagesPath(missing));

      expect(response.status).toBe(NOT_FOUND);
      expectErrorShape(response.body, {
        statusCode: NOT_FOUND,
        code: 'MEDIA_NOT_FOUND',
        path: usagesPath(missing),
      });
    });

    it('UUID 가 아닌 id 는 400 VALIDATION_FAILED 다', async () => {
      const response = await h.get(`${MEDIA_PATH}/not-a-uuid/usages`);

      expect(response.status).toBe(BAD_REQUEST);
      expectErrorShape(response.body, {
        statusCode: BAD_REQUEST,
        code: 'VALIDATION_FAILED',
        path: `${MEDIA_PATH}/not-a-uuid/usages`,
      });
    });

    it('로그인하지 않으면 401 UNAUTHORIZED 다(미디어가 있어도)', async () => {
      const media = await newMedia();

      const response = await h.anonymous().get(usagesPath(media.id));

      expect(response.status).toBe(UNAUTHORIZED);
      expectErrorShape(response.body, {
        statusCode: UNAUTHORIZED,
        code: 'UNAUTHORIZED',
        path: usagesPath(media.id),
      });
    });
  });

  describe('부작용 없음 (규약 10)', () => {
    async function snapshot(mediaId: string) {
      const [media, usages, posts, drafts, events] = await Promise.all([
        h.prisma.media.findMany({ orderBy: { id: 'asc' } }),
        h.prisma.mediaUsage.findMany({
          where: { mediaId },
          orderBy: [{ ownerType: 'asc' }, { ownerId: 'asc' }],
        }),
        h.prisma.post.findMany({ orderBy: { id: 'asc' } }),
        h.prisma.postDraft.findMany({ orderBy: { id: 'asc' } }),
        h.prisma.revalidateEvent.count(),
      ]);
      return (
        JSON.stringify({ media, usages, posts, drafts }, (_k, v: unknown) =>
          typeof v === 'bigint' ? v.toString() : v,
        ) + `#${events}`
      );
    }

    it('여러 번 불러도 미디어·사용처·글·작업본·캐시 갱신 이벤트가 그대로다', async () => {
      const media = await newMedia();
      await publishWithDraft('발행 글', media.path, {
        title: '작업본',
        contentMd: imageMarkdown(media.path),
      });
      await createProject('프로젝트', media.path);
      await seedPost(h.prisma, { contentMd: `\`${uuidOf(media.path)}\`` });
      const before = await snapshot(media.id);

      const first = await fetchUsages(media.id);
      const second = await fetchUsages(media.id);

      expect(second).toEqual(first);
      expect(await snapshot(media.id)).toBe(before);
    });

    it('다른 트랜잭션이 미디어 행을 FOR UPDATE 로 잡고 있어도 기다리지 않고 답한다', async () => {
      const media = await newMedia();
      await createPost('글', media.path);

      const items = await h.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM media WHERE id = ${media.id}::uuid FOR UPDATE`;
        const response = await h.get(usagesPath(media.id)).timeout(5_000);
        return (response.body as UsagesBody).items;
      });

      expect(items).toHaveLength(1);
    });
  });

  describe('조회 수 (규약 11)', () => {
    // 항목 수를 1개씩에서 5개씩으로 늘려도 SQL 수가 같아야 한다(항목마다 이름을 조회하지 않는다).
    it('사용처 항목이 늘어도 SQL 수가 늘지 않는다', async () => {
      const media = await newMedia();
      const addSet = async (label: string): Promise<void> => {
        await publishWithDraft(`글 ${label}`, media.path, {
          title: `작업본 ${label}`,
          contentMd: imageMarkdown(media.path),
        });
        await createProject(`프로젝트 ${label}`, media.path);
        await createExperience(`회사 ${label}`, media.path);
      };
      await addSet('1');
      await fetchUsages(media.id);
      const small = await countSql(() => h.get(usagesPath(media.id)).then(() => undefined));
      const smallItems = (await fetchUsages(media.id)).length;

      for (const label of ['2', '3', '4', '5']) await addSet(label);
      await fetchUsages(media.id);
      const large = await countSql(() => h.get(usagesPath(media.id)).then(() => undefined));
      const largeItems = (await fetchUsages(media.id)).length;

      expect(smallItems).toBe(4);
      expect(largeItems).toBe(20);
      expect(small).toBeGreaterThan(0);
      expect(large).toBe(small);
    });
  });

  describe('기존 응답 회귀 (규약 12)', () => {
    it('목록의 usageCount·unused 는 추적된 사용처 기준 그대로다', async () => {
      const used = await newMedia();
      const safetyOnly = await newMedia();
      const unused = await newMedia();
      await createPost('글', used.path);
      await seedPost(h.prisma, { contentMd: `\`${uuidOf(safetyOnly.path)}\`` });

      const list = (await h.get(MEDIA_PATH)).body as MediaListBody;
      const countOf = (id: string) => list.items.find((item) => item.id === id)?.usageCount;
      const unusedList = (await h.get(`${MEDIA_PATH}?unused=true`)).body as MediaListBody;

      expect(countOf(used.id)).toBe(1);
      expect(countOf(safetyOnly.id)).toBe(0);
      expect(countOf(unused.id)).toBe(0);
      expect(unusedList.items.map((item) => item.id).sort()).toEqual(
        [safetyOnly.id, unused.id].sort(),
      );
    });

    it('DELETE 409 본문의 usages 는 ownerType·ownerId 두 필드만, 종류·ownerId 순서 그대로다', async () => {
      const media = await seedMedia(h.prisma, { withFile: true });
      const first = await createPost('첫 글', media.path);
      const second = await createPost('둘째 글', media.path);
      await createProject('프로젝트', media.path);

      const response = await h.del(mediaPath(media.id));

      expect(response.status).toBe(CONFLICT);
      expect(response.body.usages).toEqual([
        { ownerType: 'post', ownerId: String(first.post.id) },
        { ownerType: 'post', ownerId: String(second.post.id) },
        { ownerType: 'project', ownerId: expect.any(String) },
      ]);
      for (const usage of response.body.usages as object[]) {
        expect(Object.keys(usage).sort()).toEqual(['ownerId', 'ownerType']);
      }
    });
  });

  describe('독립 검증 추가 (M4-U8e ③)', () => {
    const INT_MAX_PLUS_ONE = '2147483648';

    it('int 범위를 넘는 ownerId(글·프로젝트·경력)도 500 없이 null 로 나온다', async () => {
      const media = await newMedia();
      await trackOnly(media.id, 'post', INT_MAX_PLUS_ONE);
      await trackOnly(media.id, 'project', INT_MAX_PLUS_ONE);
      await trackOnly(media.id, 'experience', '99999999999999999999');

      const items = await fetchUsages(media.id);

      expect(items.map((item) => [item.ownerType, item.title, item.postId])).toEqual([
        ['post', null, null],
        ['project', null, null],
        ['experience', null, null],
      ]);
    });

    it('UUID 가 아닌 작업본 ownerId 도 500 없이 null 로 나온다', async () => {
      const media = await newMedia();
      await trackOnly(media.id, 'post_draft', 'not-a-uuid');
      await trackOnly(media.id, 'post_draft', '12345');

      const items = await fetchUsages(media.id);

      expect(items).toEqual([
        { ownerType: 'post_draft', ownerId: '12345', title: null, postId: null },
        { ownerType: 'post_draft', ownerId: 'not-a-uuid', title: null, postId: null },
      ]);
    });

    it('글은 커버로, 그 작업본은 본문으로 같은 미디어를 쓰면 두 항목이다', async () => {
      const media = await newMedia();
      const other = await newMedia();
      const created = await createViaApi(h, {
        title: '커버 글',
        contentMd: '본문 없음',
        coverImageUrl: urlOf(media.path),
      });
      const published = await h.post(`${postPath(created.post.id)}/publish`, {
        expectedVersion: 1,
      });
      expect(published.status).toBe(OK);
      const saved = await h.put(`${postPath(created.post.id)}/draft`, {
        tags: [],
        expectedPostVersion: 2,
        title: '본문 작업본',
        contentMd: imageMarkdown(media.path),
        coverImageUrl: urlOf(other.path),
      });
      expect(saved.status).toBe(OK);
      const draftId = (saved.body as AdminDetail).draft?.draftId as string;

      const items = await fetchUsages(media.id);

      expect(items).toEqual([
        {
          ownerType: 'post',
          ownerId: String(created.post.id),
          title: '커버 글',
          postId: created.post.id,
        },
        {
          ownerType: 'post_draft',
          ownerId: draftId,
          title: '본문 작업본',
          postId: created.post.id,
        },
      ]);
    });

    it('초안·예약·발행 글 모두 title·postId 와 함께 나온다', async () => {
      const media = await newMedia();
      const draftPost = await createPost('초안 글', media.path);
      const scheduled = await createPost('예약 글', media.path);
      const published = await createPost('발행 글', media.path);
      await h.prisma.post.update({
        where: { id: scheduled.post.id },
        data: { status: 'PUBLISHED', publishedAt: new Date(Date.now() + 86_400_000) },
      });
      await h.prisma.post.update({
        where: { id: published.post.id },
        data: { status: 'PUBLISHED', publishedAt: new Date(Date.now() - 86_400_000) },
      });

      const items = await fetchUsages(media.id);

      expect(items.map((item) => [item.title, item.postId])).toEqual([
        ['발행 글', published.post.id],
        ['예약 글', scheduled.post.id],
        ['초안 글', draftPost.post.id],
      ]);
    });

    it('영문과 한글이 섞인 이름은 한국어 정렬(Intl ko: 한글이 영문 앞, 대소문자 무시)이다', async () => {
      const media = await newMedia();
      for (const title of ['가방', 'banana', 'Apple', '나비', 'cherry']) {
        await createProject(title, media.path);
      }

      const items = await fetchUsages(media.id);

      expect(items.map((item) => item.title)).toEqual([
        '가방',
        '나비',
        'Apple',
        'banana',
        'cherry',
      ]);
    });

    it('이력서 PDF(문서)를 프로필이 쓰면 profile 항목 하나(title·postId null)다', async () => {
      const pdf = await seedMedia(h.prisma, { kind: 'DOCUMENT', mimeType: 'application/pdf' });
      const response = await h.put(ADMIN_PROFILE_PATH, profileBody({ resumeUrl: urlOf(pdf.path) }));
      expect(response.status).toBe(OK);

      const items = await fetchUsages(pdf.id);

      expect(items).toEqual([
        { ownerType: 'profile', ownerId: PROFILE_OWNER_ID, title: null, postId: null },
      ]);
    });

    describe.each([['post_draft'], ['project'], ['experience'], ['profile'], ['post']])(
      '삭제 거부와 조회의 대상 일치: %s 만 쓰는 경우',
      (kind) => {
        it('409 usages 와 조회 항목의 (종류, ownerId) 가 같다', async () => {
          const media = await seedMedia(h.prisma, { withFile: true });
          const other = await newMedia();
          if (kind === 'post') await createPost('글', media.path);
          if (kind === 'post_draft') {
            await publishWithDraft('주인 글', other.path, {
              title: '작업본',
              contentMd: imageMarkdown(media.path),
            });
          }
          if (kind === 'project') await createProject('프로젝트', media.path);
          if (kind === 'experience') await createExperience('회사', media.path);
          if (kind === 'profile') await saveProfile(media.path);

          const items = await fetchUsages(media.id);
          const refused = await h.del(mediaPath(media.id));

          expect(refused.status).toBe(CONFLICT);
          const refusedUsages = refused.body.usages as Array<{
            ownerType: string;
            ownerId: string;
          }>;
          expect(items).toHaveLength(1);
          expect(items[0]?.ownerType).toBe(kind);
          expect(items.map(pairOf)).toEqual(refusedUsages.map(pairOf));
        });
      },
    );
  });
});
