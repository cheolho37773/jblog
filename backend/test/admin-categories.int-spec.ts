import { createHarness, type Harness, seedPublished } from './fixtures/admin-posts-app';

// M3-11 판정 3 ① 선작성: 에디터 카테고리 선택용 GET /api/admin/categories (M3-01 계약, OpenAPI 변경 없음).
// 계약: AdminCategoryDto[](id·name·slug만), sortOrder 순, 관리자 인증, 글이 없는 카테고리도 포함. 실제 PostgreSQL.
// 가정: sortOrder가 같으면 id 오름차순(만든 순서)으로 결정적으로 정렬한다.

const CATEGORIES_PATH = '/api/admin/categories';
const OK = 200;
const UNAUTHORIZED = 401;
const CATEGORY_KEYS = ['id', 'name', 'slug'];

interface CategoryBody {
  id: number;
  name: string;
  slug: string;
}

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

  const listCategories = async (): Promise<CategoryBody[]> => {
    const response = await h.get(CATEGORIES_PATH);
    expect(response.status).toBe(OK);
    return response.body as CategoryBody[];
  };

  it('관리자 세션으로 200이고 카테고리 배열을 준다', async () => {
    const created = await createCategory('백엔드', 'backend', 1);

    const response = await h.get(CATEGORIES_PATH);

    expect(response.status).toBe(OK);
    expect(response.body).toEqual([{ id: created.id, name: '백엔드', slug: 'backend' }]);
  });

  it('카테고리가 없으면 빈 배열이다', async () => {
    expect(await listCategories()).toEqual([]);
  });

  it('응답 항목의 키는 정확히 id·name·slug다(sortOrder·postCount 등은 없다)', async () => {
    await createCategory('백엔드', 'backend', 1);
    await createCategory('프론트엔드', 'frontend', 2);

    const body = await listCategories();

    expect(body).toHaveLength(2);
    for (const item of body) {
      expect(Object.keys(item).sort()).toEqual(CATEGORY_KEYS);
      expect(typeof item.id).toBe('number');
    }
  });

  it('sortOrder 오름차순이다(만든 순서·이름 순과 무관)', async () => {
    await createCategory('가 세번째', 'third', 30);
    await createCategory('나 첫번째', 'first', 10);
    await createCategory('다 두번째', 'second', 20);

    const body = await listCategories();

    expect(body.map((item) => item.slug)).toEqual(['first', 'second', 'third']);
  });

  it('sortOrder가 같으면 id 오름차순이다(가정: 결정적인 순서)', async () => {
    const first = await createCategory('나중 이름', 'tie-first', 5);
    const second = await createCategory('가장 앞 이름', 'tie-second', 5);
    const before = await createCategory('앞선 정렬', 'before', 1);

    const body = await listCategories();

    expect(body.map((item) => item.id)).toEqual([before.id, first.id, second.id]);
  });

  it('글이 없는 카테고리도 포함한다(발행 글 수와 무관)', async () => {
    const withPost = await createCategory('글 있음', 'with-post', 1);
    const empty = await createCategory('글 없음', 'empty', 2);
    await seedPublished(h.prisma, { title: '카테고리 글', categoryId: withPost.id });

    const body = await listCategories();

    expect(body).toEqual([
      { id: withPost.id, name: '글 있음', slug: 'with-post' },
      { id: empty.id, name: '글 없음', slug: 'empty' },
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
