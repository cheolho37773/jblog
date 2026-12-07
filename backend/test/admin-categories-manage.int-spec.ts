import request from 'supertest';
import { CSRF_HEADER, CSRF_VALUE } from './fixtures/auth-http';
import { withAccess } from './fixtures/auth-session';
import { expectErrorShape } from './fixtures/error-body';
import {
  createHarness,
  eventsOf,
  type Harness,
  NOT_EXISTING_ID,
  seedDraftOf,
  seedPublished,
} from './fixtures/admin-posts-app';
import {
  ADMIN_CATEGORY_KEYS,
  type AdminCategoryBody,
  CATEGORIES_PATH,
  categoryPath,
  insertCategory,
  isCategoryActive,
  ORDER_PATH,
  REASON_CATEGORY_CHANGED,
} from './fixtures/admin-categories';

// M3-17 규약 4~7·13·14: 카테고리 생성·수정·순서 (백엔드 §5.1-b·§5.7). 실제 PostgreSQL.
// 결과는 응답과 DB(h.prisma)로, 캐시 이벤트는 revalidate_events(outbox)로 확인한다.

const OK = 200;
const CREATED = 201;
const BAD_REQUEST = 400;
const UNAUTHORIZED = 401;
const FORBIDDEN = 403;
const NOT_FOUND = 404;
const CONFLICT = 409;
const NAME_MAX = 50;
const SLUG_MAX = 100;
const CATEGORY_CHANGED_EVENT = {
  tags: ['posts'],
  reason: REASON_CATEGORY_CHANGED,
  status: 'PENDING',
};

describe('카테고리 생성·수정·순서 (실제 PostgreSQL)', () => {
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

  const create = (body: Record<string, unknown>) => h.post(CATEGORIES_PATH, body);
  const update = (id: number | string, body: Record<string, unknown>) =>
    h.patch(categoryPath(id), body);
  const reorder = (body: Record<string, unknown>) => h.patch(ORDER_PATH, body);

  async function createOk(body: Record<string, unknown>): Promise<AdminCategoryBody> {
    const response = await create(body);
    expect({ status: response.status, body: response.body }).toMatchObject({ status: CREATED });
    return response.body as AdminCategoryBody;
  }

  async function storedCategories() {
    return h.prisma.category.findMany({ orderBy: { id: 'asc' } });
  }

  async function expectValidationFailed(response: request.Response, path: string) {
    expect(response.status).toBe(BAD_REQUEST);
    expectErrorShape(response.body, { statusCode: BAD_REQUEST, code: 'VALIDATION_FAILED', path });
  }

  describe('생성 POST /api/admin/categories (규약 5)', () => {
    it('이름만 보내면 201 이고 영문 이름으로 slug 를 만든다, isActive 기본 true, 글 수 0', async () => {
      const response = await create({ name: 'Backend' });

      expect(response.status).toBe(CREATED);
      const body = response.body as AdminCategoryBody;
      expect(Object.keys(body).sort()).toEqual(ADMIN_CATEGORY_KEYS);
      expect(body).toMatchObject({
        name: 'Backend',
        slug: 'backend',
        isActive: true,
        postCount: 0,
        draftOnlyCount: 0,
      });
      const stored = await h.prisma.category.findUniqueOrThrow({ where: { id: body.id } });
      expect(stored).toMatchObject({ name: 'Backend', slug: 'backend', sortOrder: body.sortOrder });
      expect(await isCategoryActive(h.prisma, body.id)).toBe(true);
    });

    it('자동 slug 는 글 slug 규칙(소문자·영문 숫자 외 묶음은 하이픈·앞뒤 하이픈 제거)을 따른다', async () => {
      const body = await createOk({ name: '  Node.js & React!! ' });

      expect(body.slug).toBe('node-js-react');
    });

    it('이름 앞뒤 공백은 제거해 저장한다', async () => {
      const body = await createOk({ name: '  백엔드  ', slug: 'backend' });

      expect(body.name).toBe('백엔드');
      const stored = await h.prisma.category.findUniqueOrThrow({ where: { id: body.id } });
      expect(stored.name).toBe('백엔드');
    });

    it('영문·숫자가 없는 이름이면 slug 는 category-<id> 다', async () => {
      const body = await createOk({ name: '데브옵스' });

      expect(body.slug).toBe(`category-${body.id}`);
    });

    it('자동 slug 가 기존과 겹치면 -2, -3 을 붙인다(이름은 정확히 같지 않으면 다른 이름이다)', async () => {
      await insertCategory(h.prisma, { name: '백엔드', slug: 'backend' });

      const second = await createOk({ name: 'Backend' });
      const third = await createOk({ name: 'BACKEND' });

      expect(second.slug).toBe('backend-2');
      expect(third.slug).toBe('backend-3');
    });

    it('직접 적은 slug 를 그대로 쓴다', async () => {
      const body = await createOk({ name: '백엔드', slug: 'server-side-2' });

      expect(body.slug).toBe('server-side-2');
    });

    it('isActive=false 로 만들면 비활성 카테고리다', async () => {
      const body = await createOk({ name: '숨김', slug: 'hidden', isActive: false });

      expect(body.isActive).toBe(false);
      expect(await isCategoryActive(h.prisma, body.id)).toBe(false);
    });

    it('새 카테고리는 맨 뒤다(sortOrder = 최댓값 + 1)', async () => {
      await insertCategory(h.prisma, { name: '가', slug: 'a', sortOrder: 5 });
      await insertCategory(h.prisma, { name: '나', slug: 'b', sortOrder: 2 });

      const body = await createOk({ name: '다', slug: 'c' });

      expect(body.sortOrder).toBe(6);
      const list = (await h.get(CATEGORIES_PATH)).body as AdminCategoryBody[];
      expect(list.map((item) => item.slug)).toEqual(['b', 'a', 'c']);
    });

    it('API 로 차례로 만든 카테고리는 만든 순서대로 목록 뒤에 붙는다', async () => {
      const first = await createOk({ name: '하나', slug: 'one' });
      const second = await createOk({ name: '둘', slug: 'two' });
      const third = await createOk({ name: '셋', slug: 'three' });

      expect(second.sortOrder).toBeGreaterThan(first.sortOrder);
      expect(third.sortOrder).toBeGreaterThan(second.sortOrder);
      const list = (await h.get(CATEGORIES_PATH)).body as AdminCategoryBody[];
      expect(list.map((item) => item.slug)).toEqual(['one', 'two', 'three']);
    });

    it(`이름 ${NAME_MAX}자·slug ${SLUG_MAX}자는 허용한다`, async () => {
      const response = await create({ name: '가'.repeat(NAME_MAX), slug: 'a'.repeat(SLUG_MAX) });

      expect(response.status).toBe(CREATED);
    });

    it('생성은 캐시 이벤트 ["posts"] 한 건(category_changed)을 남긴다', async () => {
      await createOk({ name: 'Backend' });

      expect(await eventsOf(h.prisma)).toEqual([CATEGORY_CHANGED_EVENT]);
    });

    describe('거부', () => {
      it.each([
        ['이름 없음', {}],
        ['이름 null', { name: null }],
        ['빈 이름', { name: '' }],
        ['공백뿐인 이름', { name: '   ' }],
        [`${NAME_MAX + 1}자 이름`, { name: '가'.repeat(NAME_MAX + 1) }],
        ['문자열이 아닌 이름', { name: 123 }],
        ['대문자 slug', { name: '백엔드', slug: 'Backend' }],
        ['밑줄 slug', { name: '백엔드', slug: 'back_end' }],
        ['공백 slug', { name: '백엔드', slug: 'back end' }],
        ['빈 slug', { name: '백엔드', slug: '' }],
        ['null slug', { name: '백엔드', slug: null }],
        [`${SLUG_MAX + 1}자 slug`, { name: '백엔드', slug: 'a'.repeat(SLUG_MAX + 1) }],
        ['불리언이 아닌 isActive', { name: '백엔드', isActive: 'yes' }],
        ['null isActive', { name: '백엔드', isActive: null }],
      ])('%s → 400 VALIDATION_FAILED, 만들지 않는다', async (_label, body) => {
        const response = await create(body);

        await expectValidationFailed(response, CATEGORIES_PATH);
        expect(await h.prisma.category.count()).toBe(0);
        expect(await eventsOf(h.prisma)).toEqual([]);
      });

      it('이름이 정확히 같으면 409 CATEGORY_NAME_TAKEN 이다(앞뒤 공백 제거 뒤 비교)', async () => {
        await insertCategory(h.prisma, { name: '백엔드', slug: 'backend' });

        const response = await create({ name: ' 백엔드 ', slug: 'other' });

        expect(response.status).toBe(CONFLICT);
        expectErrorShape(response.body, {
          statusCode: CONFLICT,
          code: 'CATEGORY_NAME_TAKEN',
          path: CATEGORIES_PATH,
        });
        expect(await h.prisma.category.count()).toBe(1);
        expect(await eventsOf(h.prisma)).toEqual([]);
      });

      it('직접 적은 slug 가 겹치면 409 CATEGORY_SLUG_TAKEN 이다(-2 를 붙이지 않는다)', async () => {
        await insertCategory(h.prisma, { name: '백엔드', slug: 'backend' });

        const response = await create({ name: 'Server', slug: 'backend' });

        expect(response.status).toBe(CONFLICT);
        expectErrorShape(response.body, {
          statusCode: CONFLICT,
          code: 'CATEGORY_SLUG_TAKEN',
          path: CATEGORIES_PATH,
        });
        expect(await h.prisma.category.count()).toBe(1);
      });

      it('쿠키가 없으면 401, CSRF 헤더가 없으면 403 이고 만들지 않는다', async () => {
        const anonymous = await h
          .anonymous()
          .post(CATEGORIES_PATH)
          .set(CSRF_HEADER, CSRF_VALUE)
          .send({ name: 'Backend' });
        const noCsrf = await withAccess(h.anonymous().post(CATEGORIES_PATH), h.admin.access).send({
          name: 'Backend',
        });

        expect(anonymous.status).toBe(UNAUTHORIZED);
        expect(anonymous.body.code).toBe('UNAUTHORIZED');
        expect(noCsrf.status).toBe(FORBIDDEN);
        expect(noCsrf.body.code).toBe('CSRF_REQUIRED');
        expect(await h.prisma.category.count()).toBe(0);
      });
    });
  });

  describe('수정 PATCH /api/admin/categories/:id (규약 6)', () => {
    async function seedTarget() {
      return insertCategory(h.prisma, { name: '백엔드', slug: 'backend', sortOrder: 3 });
    }

    it('이름만 바꾸면 slug 는 그대로이고 200 + 규약 4 형식이다', async () => {
      const target = await seedTarget();

      const response = await update(target.id, { name: 'Server' });

      expect(response.status).toBe(OK);
      expect(Object.keys(response.body).sort()).toEqual(ADMIN_CATEGORY_KEYS);
      expect(response.body).toEqual({
        id: target.id,
        name: 'Server',
        slug: 'backend',
        sortOrder: 3,
        isActive: true,
        postCount: 0,
        draftOnlyCount: 0,
      });
      const stored = await h.prisma.category.findUniqueOrThrow({ where: { id: target.id } });
      expect(stored).toMatchObject({ name: 'Server', slug: 'backend', sortOrder: 3 });
    });

    it('slug 만 바꿀 수 있다', async () => {
      const target = await seedTarget();

      const response = await update(target.id, { slug: 'server' });

      expect(response.status).toBe(OK);
      expect(response.body).toMatchObject({ name: '백엔드', slug: 'server' });
    });

    it('활성을 끄고 다시 켤 수 있다(확인 없이 바로 반영)', async () => {
      const target = await seedTarget();

      const off = await update(target.id, { isActive: false });
      const offStored = await isCategoryActive(h.prisma, target.id);
      const on = await update(target.id, { isActive: true });

      expect(off.status).toBe(OK);
      expect(off.body.isActive).toBe(false);
      expect(offStored).toBe(false);
      expect(on.status).toBe(OK);
      expect(on.body.isActive).toBe(true);
      expect(await isCategoryActive(h.prisma, target.id)).toBe(true);
    });

    it('응답의 postCount·draftOnlyCount 는 현재 글 수다', async () => {
      const target = await seedTarget();
      await seedPublished(h.prisma, { categoryId: target.id });
      const other = await seedPublished(h.prisma);
      await seedDraftOf(h.prisma, other.id, { categoryId: target.id });

      const response = await update(target.id, { name: 'Server' });

      expect(response.body).toMatchObject({ postCount: 1, draftOnlyCount: 1 });
    });

    it('이름 앞뒤 공백은 제거해 저장한다', async () => {
      const target = await seedTarget();

      const response = await update(target.id, { name: '  서버  ' });

      expect(response.body.name).toBe('서버');
    });

    it('빈 본문 {} 은 변화 없이 200 이고 이벤트가 없다', async () => {
      const target = await seedTarget();

      const response = await update(target.id, {});

      expect(response.status).toBe(OK);
      expect(response.body).toMatchObject({ name: '백엔드', slug: 'backend', isActive: true });
      expect(await eventsOf(h.prisma)).toEqual([]);
    });

    it('지금과 같은 값(자기 이름·slug·활성)을 보내면 200 이고 409 도 이벤트도 없다', async () => {
      const target = await seedTarget();

      const response = await update(target.id, { name: '백엔드', slug: 'backend', isActive: true });

      expect(response.status).toBe(OK);
      expect(await eventsOf(h.prisma)).toEqual([]);
    });

    it.each([
      ['이름', { name: 'Server' }],
      ['slug', { slug: 'server' }],
      ['활성', { isActive: false }],
    ])('%s 변경은 캐시 이벤트 ["posts"] 한 건(category_changed)을 남긴다', async (_label, body) => {
      const target = await seedTarget();

      await update(target.id, body);

      expect(await eventsOf(h.prisma)).toEqual([CATEGORY_CHANGED_EVENT]);
    });

    describe('거부', () => {
      it.each([
        ['name null', { name: null }],
        ['slug null', { slug: null }],
        ['isActive null', { isActive: null }],
        ['빈 이름', { name: '' }],
        ['공백뿐인 이름', { name: '  ' }],
        [`${NAME_MAX + 1}자 이름`, { name: '가'.repeat(NAME_MAX + 1) }],
        ['형식이 틀린 slug', { slug: 'Bad Slug' }],
        [`${SLUG_MAX + 1}자 slug`, { slug: 'a'.repeat(SLUG_MAX + 1) }],
        ['불리언이 아닌 isActive', { isActive: 'false' }],
      ])('%s → 400 VALIDATION_FAILED, 바뀌지 않는다', async (_label, body) => {
        const target = await seedTarget();

        const response = await update(target.id, body);

        await expectValidationFailed(response, categoryPath(target.id));
        const stored = await h.prisma.category.findUniqueOrThrow({ where: { id: target.id } });
        expect(stored).toMatchObject({ name: '백엔드', slug: 'backend' });
        expect(await isCategoryActive(h.prisma, target.id)).toBe(true);
        expect(await eventsOf(h.prisma)).toEqual([]);
      });

      it('없는 id 는 404 CATEGORY_NOT_FOUND 다', async () => {
        const response = await update(NOT_EXISTING_ID, { name: 'Server' });

        expect(response.status).toBe(NOT_FOUND);
        expectErrorShape(response.body, {
          statusCode: NOT_FOUND,
          code: 'CATEGORY_NOT_FOUND',
          path: categoryPath(NOT_EXISTING_ID),
        });
      });

      it('다른 카테고리의 이름이면 409 CATEGORY_NAME_TAKEN 이다', async () => {
        const target = await seedTarget();
        await insertCategory(h.prisma, { name: '프론트엔드', slug: 'frontend' });

        const response = await update(target.id, { name: '프론트엔드' });

        expect(response.status).toBe(CONFLICT);
        expect(response.body.code).toBe('CATEGORY_NAME_TAKEN');
        const stored = await h.prisma.category.findUniqueOrThrow({ where: { id: target.id } });
        expect(stored.name).toBe('백엔드');
      });

      it('다른 카테고리의 slug 면 409 CATEGORY_SLUG_TAKEN 이다', async () => {
        const target = await seedTarget();
        await insertCategory(h.prisma, { name: '프론트엔드', slug: 'frontend' });

        const response = await update(target.id, { slug: 'frontend' });

        expect(response.status).toBe(CONFLICT);
        expect(response.body.code).toBe('CATEGORY_SLUG_TAKEN');
        const stored = await h.prisma.category.findUniqueOrThrow({ where: { id: target.id } });
        expect(stored.slug).toBe('backend');
      });

      it('쿠키가 없으면 401, CSRF 헤더가 없으면 403 이다', async () => {
        const target = await seedTarget();

        const anonymous = await h
          .anonymous()
          .patch(categoryPath(target.id))
          .set(CSRF_HEADER, CSRF_VALUE)
          .send({ name: 'Server' });
        const noCsrf = await withAccess(
          h.anonymous().patch(categoryPath(target.id)),
          h.admin.access,
        ).send({ name: 'Server' });

        expect(anonymous.status).toBe(UNAUTHORIZED);
        expect(noCsrf.status).toBe(FORBIDDEN);
        expect(noCsrf.body.code).toBe('CSRF_REQUIRED');
        const stored = await h.prisma.category.findUniqueOrThrow({ where: { id: target.id } });
        expect(stored.name).toBe('백엔드');
      });
    });
  });

  describe('순서 PATCH /api/admin/categories/order (규약 7)', () => {
    async function seedThree() {
      const a = await insertCategory(h.prisma, { name: '가', slug: 'a', sortOrder: 5 });
      const b = await insertCategory(h.prisma, { name: '나', slug: 'b', sortOrder: 2 });
      const c = await insertCategory(h.prisma, { name: '다', slug: 'c', sortOrder: 9 });
      return { a, b, c };
    }

    it('모든 id 를 담은 배열 순서대로 sortOrder 를 0 부터 다시 매기고 200 + 관리자 목록을 준다', async () => {
      const { a, b, c } = await seedThree();

      const response = await reorder({ ids: [c.id, a.id, b.id] });

      expect(response.status).toBe(OK);
      const body = response.body as AdminCategoryBody[];
      expect(body.map((item) => [item.id, item.sortOrder])).toEqual([
        [c.id, 0],
        [a.id, 1],
        [b.id, 2],
      ]);
      for (const item of body) expect(Object.keys(item).sort()).toEqual(ADMIN_CATEGORY_KEYS);
      const stored = await h.prisma.category.findMany({ orderBy: { sortOrder: 'asc' } });
      expect(stored.map((item) => [item.id, item.sortOrder])).toEqual([
        [c.id, 0],
        [a.id, 1],
        [b.id, 2],
      ]);
    });

    it('순서 변경은 캐시 이벤트 ["posts"] 한 건(category_changed)을 남긴다', async () => {
      const { a, b, c } = await seedThree();

      await reorder({ ids: [b.id, c.id, a.id] });

      expect(await eventsOf(h.prisma)).toEqual([CATEGORY_CHANGED_EVENT]);
    });

    it('order 경로는 :id 로 해석되지 않는다(404 CATEGORY_NOT_FOUND·id 검증 400 이 아니다)', async () => {
      const { a, b, c } = await seedThree();

      const response = await reorder({ ids: [a.id, b.id, c.id] });

      expect(response.status).toBe(OK);
      expect(Array.isArray(response.body)).toBe(true);
    });

    describe('거부', () => {
      it.each([
        ['ids 없음', () => ({})],
        ['빈 배열', () => ({ ids: [] })],
        ['배열 아님', () => ({ ids: 1 })],
        ['중복', (ids: number[]) => ({ ids: [ids[0], ...ids] })],
        ['문자열 id', (ids: number[]) => ({ ids: ids.map(String) })],
        ['소수 id', (ids: number[]) => ({ ids: [...ids.slice(1), 1.5] })],
        ['null 원소', (ids: number[]) => ({ ids: [...ids, null] })],
      ])('%s → 400 VALIDATION_FAILED, 순서가 그대로다', async (_label, bodyOf) => {
        const { a, b, c } = await seedThree();
        const before = await storedCategories();

        const response = await reorder(bodyOf([a.id, b.id, c.id]));

        await expectValidationFailed(response, ORDER_PATH);
        expect(await storedCategories()).toEqual(before);
        expect(await eventsOf(h.prisma)).toEqual([]);
      });

      it.each([
        ['하나가 빠짐', (ids: number[]) => ids.slice(1)],
        ['없는 id 가 더해짐', (ids: number[]) => [...ids, NOT_EXISTING_ID]],
        ['하나를 없는 id 로 바꿈', (ids: number[]) => [...ids.slice(1), NOT_EXISTING_ID]],
      ])(
        '서버의 카테고리 집합과 다르면(%s) 409 CATEGORY_ORDER_OUTDATED + 현재 관리자 목록이다',
        async (_label, idsOf) => {
          const { a, b, c } = await seedThree();
          const before = await storedCategories();
          const current = (await h.get(CATEGORIES_PATH)).body as AdminCategoryBody[];

          const response = await reorder({ ids: idsOf([a.id, b.id, c.id]) });

          expect(response.status).toBe(CONFLICT);
          expectErrorShape(response.body, {
            statusCode: CONFLICT,
            code: 'CATEGORY_ORDER_OUTDATED',
            path: ORDER_PATH,
            extraKeys: ['categories'],
          });
          expect(response.body.categories).toEqual(current);
          expect(await storedCategories()).toEqual(before);
          expect(await eventsOf(h.prisma)).toEqual([]);
        },
      );

      it('쿠키가 없으면 401, CSRF 헤더가 없으면 403 이다', async () => {
        const { a, b, c } = await seedThree();
        const ids = [c.id, b.id, a.id];

        const anonymous = await h
          .anonymous()
          .patch(ORDER_PATH)
          .set(CSRF_HEADER, CSRF_VALUE)
          .send({ ids });
        const noCsrf = await withAccess(h.anonymous().patch(ORDER_PATH), h.admin.access).send({
          ids,
        });

        expect(anonymous.status).toBe(UNAUTHORIZED);
        expect(noCsrf.status).toBe(FORBIDDEN);
        expect(noCsrf.body.code).toBe('CSRF_REQUIRED');
      });
    });
  });
});
