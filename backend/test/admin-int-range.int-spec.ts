// M5-06a(#239): 정수 열(int4)을 넘는 id·version 이 DB 까지 내려가 500 이 되던 결함의 회귀 시험.
// 있을 수 없는 id 는 "없는 행"(404), 있을 수 없는 참조는 "없는 카테고리"(400), 있을 수 없는 version 은
// "맞지 않는 version"(409)이다. 어느 경우에도 저장된 값과 캐시 이벤트는 그대로다.
import { deletePath, categoryPath, insertCategory } from './fixtures/admin-categories';
import {
  createHarness,
  daysFromNow,
  eventsOf,
  type Harness,
  postPath,
  POSTS_PATH,
  seedDraftOf,
  seedPost,
  seedPublished,
  seedScheduled,
} from './fixtures/admin-posts-app';

const INT4_MAX = 2147483647;
const INT4_OVERFLOW = INT4_MAX + 1;
// 경계 바로 위, JS 안전 정수의 끝, 지수 표기로 바뀌는 큰 수
const IMPOSSIBLE_NUMBERS = [INT4_OVERFLOW, Number.MAX_SAFE_INTEGER, 1e21];
// 경계값(INT4_MAX)은 원래도 404 였다. 범위 검사가 정상 범위를 줄이지 않는지 함께 본다.
const MISSING_IDS = [String(INT4_MAX), String(INT4_OVERFLOW), '99999999999999999999'];
const ANY_UUID = '11111111-1111-4111-8111-111111111111';

type Call = (h: Harness, id: string) => ReturnType<Harness['get']>;

const future = (): string => daysFromNow(3).toISOString();

const POST_CALLS: [string, Call][] = [
  ['상세', (h, id) => h.get(postPath(id))],
  ['초안 수정', (h, id) => h.patch(postPath(id), { title: '유령', expectedVersion: 1 })],
  ['삭제', (h, id) => h.del(`${postPath(id)}?expectedVersion=1`)],
  ['발행', (h, id) => h.post(`${postPath(id)}/publish`, { expectedVersion: 1 })],
  ['비공개', (h, id) => h.post(`${postPath(id)}/unpublish`, { expectedVersion: 1 })],
  [
    '작업본 저장',
    (h, id) =>
      h.put(`${postPath(id)}/draft`, {
        title: '유령',
        contentMd: '본문',
        tags: [],
        expectedPostVersion: 1,
      }),
  ],
  [
    '수정사항 발행',
    (h, id) => h.post(`${postPath(id)}/draft/publish`, { draftId: ANY_UUID, expectedVersion: 1 }),
  ],
  ['작업본 폐기', (h, id) => h.del(`${postPath(id)}/draft?draftId=${ANY_UUID}&expectedVersion=1`)],
  [
    'Featured 변경',
    (h, id) => h.patch(`${postPath(id)}/featured`, { isFeatured: true, expectedVersion: 1 }),
  ],
  ['slug 변경', (h, id) => h.post(`${postPath(id)}/slug`, { slug: 'ghost', expectedVersion: 1 })],
  [
    '예약 시각 변경',
    (h, id) => h.post(`${postPath(id)}/schedule`, { publishedAt: future(), expectedVersion: 1 }),
  ],
];

describe('정수 범위를 넘는 id·version (실제 PostgreSQL)', () => {
  let h: Harness;

  beforeAll(async () => {
    h = await createHarness();
  });
  afterAll(async () => {
    await h?.close();
  });
  beforeEach(async () => {
    await h.reset();
  });

  const state = async () => ({
    posts: await h.prisma.post.findMany({ orderBy: { id: 'asc' } }),
    drafts: await h.prisma.postDraft.findMany({ orderBy: { id: 'asc' } }),
    categories: await h.prisma.category.findMany({ orderBy: { id: 'asc' } }),
    events: await eventsOf(h.prisma),
  });

  async function expectRefused(
    response: ReturnType<Harness['get']>,
    expected: { status: number; code: string },
  ): Promise<void> {
    const before = await state();
    const { status, body } = await response;
    expect({ status, code: (body as { code?: string }).code }).toEqual(expected);
    expect(await state()).toEqual(before);
  }

  describe('글 경로의 id 는 404 POST_NOT_FOUND', () => {
    describe.each(POST_CALLS)('%s', (_name, call) => {
      it.each(MISSING_IDS)('id=%s', async (id) => {
        await seedPublished(h.prisma);
        await expectRefused(call(h, id), { status: 404, code: 'POST_NOT_FOUND' });
      });
    });
  });

  describe('카테고리 경로의 id 는 404 CATEGORY_NOT_FOUND', () => {
    const notFound = { status: 404, code: 'CATEGORY_NOT_FOUND' };

    it.each(MISSING_IDS)('수정 id=%s', async (id) => {
      await insertCategory(h.prisma, { name: '백엔드', slug: 'backend' });
      await expectRefused(h.patch(categoryPath(id), { name: '유령' }), notFound);
    });

    it.each(MISSING_IDS)('삭제 id=%s (글 처리 방법과 관계없이)', async (id) => {
      const target = await insertCategory(h.prisma, { name: '백엔드', slug: 'backend' });
      await expectRefused(h.del(deletePath(id)), notFound);
      await expectRefused(h.del(deletePath(id, { postAction: 'UNSET' })), notFound);
      await expectRefused(
        h.del(deletePath(id, { postAction: 'MOVE', targetCategoryId: target.id })),
        notFound,
      );
      await expectRefused(
        h.del(deletePath(id, { postAction: 'DELETE_POSTS', expectedPostCount: 0 })),
        notFound,
      );
    });
  });

  describe('있을 수 없는 카테고리 참조는 400 VALIDATION_FAILED', () => {
    const invalid = { status: 400, code: 'VALIDATION_FAILED' };
    const content = { title: '글', contentMd: '본문', tags: [] };

    it.each([...IMPOSSIBLE_NUMBERS, 0, -1, -INT4_OVERFLOW - 1])(
      'categoryId=%s',
      async (categoryId) => {
        const draftPost = await seedPost(h.prisma);
        const published = await seedPublished(h.prisma);
        await expectRefused(h.post(POSTS_PATH, { ...content, categoryId }), invalid);
        await expectRefused(
          h.patch(postPath(draftPost.id), { categoryId, expectedVersion: draftPost.version }),
          invalid,
        );
        await expectRefused(
          h.put(`${postPath(published.id)}/draft`, {
            ...content,
            categoryId,
            expectedPostVersion: published.version,
          }),
          invalid,
        );
      },
    );

    it.each(IMPOSSIBLE_NUMBERS)('삭제의 targetCategoryId=%s', async (targetCategoryId) => {
      const category = await insertCategory(h.prisma, { name: '백엔드', slug: 'backend' });
      await expectRefused(
        h.del(deletePath(category.id, { postAction: 'MOVE', targetCategoryId })),
        invalid,
      );
    });
  });

  describe('있을 수 없는 version 은 409 VERSION_CONFLICT', () => {
    const conflict = { status: 409, code: 'VERSION_CONFLICT' };

    it.each(IMPOSSIBLE_NUMBERS)('초안 글의 수정·삭제·발행 version=%s', async (expectedVersion) => {
      const path = postPath((await seedPost(h.prisma)).id);
      await expectRefused(h.patch(path, { title: '새 제목', expectedVersion }), conflict);
      await expectRefused(
        h.del(`${path}?expectedVersion=${encodeURIComponent(expectedVersion)}`),
        conflict,
      );
      await expectRefused(h.post(`${path}/publish`, { expectedVersion }), conflict);
    });

    it.each(IMPOSSIBLE_NUMBERS)('공개 글의 즉시 동작 version=%s', async (expectedVersion) => {
      const path = postPath((await seedPublished(h.prisma)).id);
      const scheduled = postPath((await seedScheduled(h.prisma)).id);
      await expectRefused(h.post(`${path}/unpublish`, { expectedVersion }), conflict);
      await expectRefused(
        h.patch(`${path}/featured`, { isFeatured: true, expectedVersion }),
        conflict,
      );
      await expectRefused(h.post(`${path}/slug`, { slug: 'new-slug', expectedVersion }), conflict);
      await expectRefused(
        h.post(`${scheduled}/schedule`, { publishedAt: future(), expectedVersion }),
        conflict,
      );
    });

    it.each(IMPOSSIBLE_NUMBERS)('작업본의 재저장·발행·폐기 version=%s', async (expectedVersion) => {
      const post = await seedPublished(h.prisma);
      const { id: draftId } = await seedDraftOf(h.prisma, post.id);
      const path = `${postPath(post.id)}/draft`;
      await expectRefused(
        h.put(path, { title: '글', contentMd: '본문', tags: [], draftId, expectedVersion }),
        conflict,
      );
      await expectRefused(h.post(`${path}/publish`, { draftId, expectedVersion }), conflict);
      await expectRefused(
        h.del(`${path}?draftId=${draftId}&expectedVersion=${encodeURIComponent(expectedVersion)}`),
        conflict,
      );
    });
  });
});
