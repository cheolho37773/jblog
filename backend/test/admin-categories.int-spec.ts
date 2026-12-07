import {
  createHarness,
  type Harness,
  seedDraftOf,
  seedPost,
  seedPublished,
} from './fixtures/admin-posts-app';
import {
  ADMIN_CATEGORY_KEYS,
  type AdminCategoryBody,
  CATEGORIES_PATH,
  insertCategory,
} from './fixtures/admin-categories';

// GET /api/admin/categories. M3-11 판정 3(에디터 카테고리 선택용 조회)에서 시작해
// M3-17 규약 4로 항목이 넓어졌다: id·name·slug·sortOrder·isActive·postCount·draftOnlyCount(백엔드 §5.1-b).
// 모든 카테고리(비활성 포함)를 sortOrder, id 순으로 준다. 실제 PostgreSQL.

const OK = 200;
const UNAUTHORIZED = 401;

describe('관리자 카테고리 조회 GET /api/admin/categories (실제 PostgreSQL)', () => {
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

  const createCategory = (name: string, slug: string, sortOrder: number) =>
    h.prisma.category.create({ data: { name, slug, sortOrder } });

  const listCategories = async (): Promise<AdminCategoryBody[]> => {
    const response = await h.get(CATEGORIES_PATH);
    expect(response.status).toBe(OK);
    return response.body as AdminCategoryBody[];
  };

  it('관리자 세션으로 200이고 규약 4 형식의 카테고리 배열을 준다', async () => {
    const created = await createCategory('백엔드', 'backend', 1);

    const response = await h.get(CATEGORIES_PATH);

    expect(response.status).toBe(OK);
    expect(response.body).toEqual([
      {
        id: created.id,
        name: '백엔드',
        slug: 'backend',
        sortOrder: 1,
        isActive: true,
        postCount: 0,
        draftOnlyCount: 0,
      },
    ]);
  });

  it('카테고리가 없으면 빈 배열이다', async () => {
    expect(await listCategories()).toEqual([]);
  });

  it('응답 항목의 키는 정확히 id·name·slug·sortOrder·isActive·postCount·draftOnlyCount다', async () => {
    await createCategory('백엔드', 'backend', 1);
    await createCategory('프론트엔드', 'frontend', 2);

    const body = await listCategories();

    expect(body).toHaveLength(2);
    for (const item of body) {
      expect(Object.keys(item).sort()).toEqual(ADMIN_CATEGORY_KEYS);
      expect(typeof item.id).toBe('number');
      expect(typeof item.sortOrder).toBe('number');
      expect(typeof item.isActive).toBe('boolean');
    }
  });

  it('sortOrder 오름차순이다(만든 순서·이름 순과 무관)', async () => {
    await createCategory('가 세번째', 'third', 30);
    await createCategory('나 첫번째', 'first', 10);
    await createCategory('다 두번째', 'second', 20);

    const body = await listCategories();

    expect(body.map((item) => item.slug)).toEqual(['first', 'second', 'third']);
  });

  it('sortOrder가 같으면 id 오름차순이다', async () => {
    const first = await createCategory('나중 이름', 'tie-first', 5);
    const second = await createCategory('가장 앞 이름', 'tie-second', 5);
    const before = await createCategory('앞선 정렬', 'before', 1);

    const body = await listCategories();

    expect(body.map((item) => item.id)).toEqual([before.id, first.id, second.id]);
  });

  it('비활성 카테고리도 isActive=false 로 함께 나온다', async () => {
    const active = await insertCategory(h.prisma, { name: '켜짐', slug: 'on', sortOrder: 1 });
    const inactive = await insertCategory(h.prisma, {
      name: '꺼짐',
      slug: 'off',
      sortOrder: 2,
      isActive: false,
    });

    const body = await listCategories();

    expect(body.map((item) => [item.id, item.isActive])).toEqual([
      [active.id, true],
      [inactive.id, false],
    ]);
  });

  it('글이 없는 카테고리도 포함하고 postCount·draftOnlyCount 는 0 이다', async () => {
    const withPost = await createCategory('글 있음', 'with-post', 1);
    const empty = await createCategory('글 없음', 'empty', 2);
    await seedPublished(h.prisma, { title: '카테고리 글', categoryId: withPost.id });

    const body = await listCategories();

    expect(body.map((item) => [item.id, item.postCount, item.draftOnlyCount])).toEqual([
      [withPost.id, 1, 0],
      [empty.id, 0, 0],
    ]);
  });

  it('postCount 는 공개본 카테고리가 이것인 글 수(모든 상태), draftOnlyCount 는 공개본은 다르고 작업본만 이것인 글 수다', async () => {
    const target = await createCategory('대상', 'target', 1);
    const other = await createCategory('다른', 'other', 2);
    // postCount 3: 발행·초안·예약 상태 모두 센다. 공개본·작업본이 모두 대상인 글은 postCount 에만 들어간다.
    const published = await seedPublished(h.prisma, { categoryId: target.id });
    await seedDraftOf(h.prisma, published.id, { categoryId: target.id });
    await seedPost(h.prisma, { status: 'DRAFT', categoryId: target.id });
    await seedPost(h.prisma, {
      status: 'PUBLISHED',
      publishedAt: new Date(Date.now() + 86_400_000),
      categoryId: target.id,
    });
    // draftOnlyCount 2: 공개본이 다른 카테고리인 글, 공개본 카테고리가 없는 글.
    const elsewhere = await seedPublished(h.prisma, { categoryId: other.id });
    await seedDraftOf(h.prisma, elsewhere.id, { categoryId: target.id });
    const uncategorized = await seedPublished(h.prisma, { categoryId: null });
    await seedDraftOf(h.prisma, uncategorized.id, { categoryId: target.id });
    // 다른 카테고리: elsewhere 의 공개본이 여기라 postCount 1 이다(작업본이 대상이어도 이쪽 수는 그대로).

    const body = await listCategories();

    expect(body.map((item) => [item.slug, item.postCount, item.draftOnlyCount])).toEqual([
      ['target', 3, 2],
      ['other', 1, 0],
    ]);
  });

  it('로그인하지 않으면 401 UNAUTHORIZED이고 카테고리를 주지 않는다', async () => {
    await createCategory('백엔드', 'backend', 1);

    const response = await h.anonymous().get(CATEGORIES_PATH);

    expect(response.status).toBe(UNAUTHORIZED);
    expect(response.body.code).toBe('UNAUTHORIZED');
    expect(JSON.stringify(response.body)).not.toContain('backend');
  });
});
