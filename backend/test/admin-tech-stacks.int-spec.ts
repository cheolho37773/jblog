import { createHarness, eventsOf, type Harness, NOT_EXISTING_ID } from './fixtures/admin-posts-app';
import { CATEGORIES_PATH } from './fixtures/admin-categories';
import { CSRF_HEADER } from './fixtures/auth-http';
import {
  ADMIN_TECH_STACK_KEYS,
  ADMIN_TECH_STACKS_PATH,
  type AdminTechStackBody,
  expectApiError,
  insertProjectWith,
  insertTechStack,
  sortOrdersOf,
  storedTechStacks,
  TECH_STACK_CHANGED_EVENT,
  TECH_STACK_ORDER_PATH,
  techStackPath,
} from './fixtures/portfolio';

// M4-02 동작 규약 T1~T6·O1·O5·O6: 관리자 기술스택 (백엔드 §4.4·§5.1-b·§5.7). 실제 PostgreSQL.
// 결과는 응답과 DB(h.prisma)로, 캐시 이벤트는 revalidate_events(outbox)로 확인한다.

const OK = 200;
const CREATED = 201;
const NO_CONTENT = 204;
const UNAUTHORIZED = 401;
const FORBIDDEN = 403;
const NOT_FOUND = 404;
const CONFLICT = 409;
const SERVER_ERROR = 500;
const BAD_ID_SAMPLES = ['abc', '1.5', '-1'];
// int4 범위를 넘는 id 는 있을 수 없는 행이라 404 다(카테고리 API 는 이 id 에 500 을 내는 기존 결함이 있어 비교하지 않는다).
const OUT_OF_RANGE_IDS = ['2147483647', '2147483648', '99999999999999999999'];

describe('관리자 기술스택 (실제 PostgreSQL)', () => {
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

  const create = (body: Record<string, unknown>) => h.post(ADMIN_TECH_STACKS_PATH, body);
  const update = (id: number | string, body: Record<string, unknown>) =>
    h.patch(techStackPath(id), body);
  const reorder = (ids: unknown) => h.patch(TECH_STACK_ORDER_PATH, { ids });

  async function createOk(body: Record<string, unknown>): Promise<AdminTechStackBody> {
    const response = await create(body);
    expect({ status: response.status, body: response.body }).toMatchObject({ status: CREATED });
    return response.body as AdminTechStackBody;
  }

  /** 거부된 요청 뒤 표·이벤트가 그대로인지 보려고 찍는 상태. */
  async function snapshot() {
    return { rows: await storedTechStacks(h.prisma), events: await eventsOf(h.prisma) };
  }

  describe('조회 GET /api/admin/tech-stacks (T5)', () => {
    it('빈 DB 면 200 [] 이다', async () => {
      const response = await h.get(ADMIN_TECH_STACKS_PATH);

      expect(response.status).toBe(OK);
      expect(response.body).toEqual([]);
    });

    it('관리자 필드(id·showOnHome·sortOrder·projectCount)를 sortOrder, id 순으로 준다', async () => {
      const second = await insertTechStack(h.prisma, { name: 'B', slug: 'b', sortOrder: 1 });
      const first = await insertTechStack(h.prisma, {
        name: 'A',
        slug: 'a',
        iconKey: 'aa',
        category: 'Language',
        showOnHome: false,
        sortOrder: 0,
      });

      const response = await h.get(ADMIN_TECH_STACKS_PATH);

      expect(response.status).toBe(OK);
      expect(Object.keys(response.body[0]).sort()).toEqual(ADMIN_TECH_STACK_KEYS);
      expect(response.body).toMatchObject([
        {
          id: first.id,
          name: 'A',
          slug: 'a',
          iconKey: 'aa',
          category: 'Language',
          showOnHome: false,
          sortOrder: 0,
          projectCount: 0,
        },
        { id: second.id, name: 'B', sortOrder: 1 },
      ]);
    });

    it('projectCount 는 연결된 프로젝트 수이고 공개 여부와 무관하다', async () => {
      const stack = await insertTechStack(h.prisma, { name: 'Linked' });
      const unused = await insertTechStack(h.prisma, { name: 'Unused' });
      await insertProjectWith(h.prisma, [stack.id], { isPublished: true });
      await insertProjectWith(h.prisma, [stack.id], { isPublished: false });

      const response = await h.get(ADMIN_TECH_STACKS_PATH);

      const counts = Object.fromEntries(
        (response.body as AdminTechStackBody[]).map((item) => [item.id, item.projectCount]),
      );
      expect(counts).toEqual({ [stack.id]: 2, [unused.id]: 0 });
    });
  });

  describe('생성 POST (T1·T6)', () => {
    it('이름·iconKey 만 보내면 201, 맨 처음이라 sortOrder 0, showOnHome 기본 true, category null, 영문 이름으로 slug 를 만든다', async () => {
      const response = await create({ name: 'TypeScript', iconKey: 'typescript' });

      expect(response.status).toBe(CREATED);
      expect(Object.keys(response.body).sort()).toEqual(ADMIN_TECH_STACK_KEYS);
      expect(response.body).toMatchObject({
        name: 'TypeScript',
        slug: 'typescript',
        iconKey: 'typescript',
        category: null,
        showOnHome: true,
        sortOrder: 0,
        projectCount: 0,
      });
      const stored = await storedTechStacks(h.prisma);
      expect(stored).toHaveLength(1);
      expect(stored[0]).toMatchObject({ id: response.body.id, name: 'TypeScript', sortOrder: 0 });
    });

    it('새 기술스택은 맨 뒤다(sortOrder = 최댓값 + 1)', async () => {
      await insertTechStack(h.prisma, { sortOrder: 5 });
      await insertTechStack(h.prisma, { sortOrder: 2 });

      const body = await createOk({ name: 'Go', iconKey: 'go' });

      expect(body.sortOrder).toBe(6);
    });

    it('category·showOnHome=false·직접 적은 slug 를 그대로 저장한다', async () => {
      const body = await createOk({
        name: 'PostgreSQL',
        iconKey: 'postgresql',
        slug: 'pg-db',
        category: 'DB',
        showOnHome: false,
      });

      expect(body).toMatchObject({ slug: 'pg-db', category: 'DB', showOnHome: false });
    });

    it('이름 앞뒤 공백은 제거해 저장한다', async () => {
      const body = await createOk({ name: '  Rust  ', iconKey: 'rust' });

      expect(body.name).toBe('Rust');
      expect((await storedTechStacks(h.prisma))[0]?.name).toBe('Rust');
    });

    it('자동 slug 는 글 slug 규칙(소문자·영문 숫자 외 묶음은 하이픈)을 따른다', async () => {
      const body = await createOk({ name: 'Node.js & React!!', iconKey: 'nodedotjs' });

      expect(body.slug).toBe('node-js-react');
    });

    it('영문·숫자가 없는 이름이면 slug 는 tech-<id> 다', async () => {
      const body = await createOk({ name: '자바', iconKey: 'openjdk' });

      expect(body.slug).toBe(`tech-${body.id}`);
    });

    it('자동 slug 가 겹치면 -2, -3 을 붙인다(이름은 대소문자가 다르면 다른 이름이다)', async () => {
      await insertTechStack(h.prisma, { name: '자바스크립트', slug: 'javascript' });

      const second = await createOk({ name: 'JavaScript', iconKey: 'javascript' });
      const third = await createOk({ name: 'JAVASCRIPT', iconKey: 'javascript' });

      expect(second.slug).toBe('javascript-2');
      expect(third.slug).toBe('javascript-3');
    });

    it('이름이 최대 길이(50자)여도 자동 slug 는 100자를 넘지 않고 겹치면 -2·-3 이 붙는다(C6)', async () => {
      const longName = 'a'.repeat(50);
      const first = await createOk({ name: longName, iconKey: 'a' });
      const second = await createOk({ name: 'A'.repeat(50), iconKey: 'a' });
      const third = await createOk({ name: `${'a'.repeat(49)}!`, iconKey: 'a' });

      expect([first.slug, second.slug, third.slug]).toEqual([
        longName,
        `${longName}-2`,
        `${longName.slice(0, 49)}`,
      ]);
      for (const body of [first, second, third]) {
        expect(body.slug.length).toBeLessThanOrEqual(100);
        expect(body.slug).toMatch(/^[a-z0-9-]+$/);
      }
    });

    it('생성은 이벤트 1건(태그 tech-stacks·projects, 이유 tech_stack_changed)이다', async () => {
      await createOk({ name: 'Go', iconKey: 'go' });

      expect(await eventsOf(h.prisma)).toEqual([TECH_STACK_CHANGED_EVENT]);
    });

    it('이름이 이미 있으면 409 TECH_STACK_NAME_TAKEN 이고 표·이벤트는 그대로다', async () => {
      await insertTechStack(h.prisma, { name: 'Go', slug: 'go' });
      const before = await snapshot();

      const response = await create({ name: 'Go', iconKey: 'go' });

      expectApiError(response, {
        status: CONFLICT,
        code: 'TECH_STACK_NAME_TAKEN',
        path: ADMIN_TECH_STACKS_PATH,
      });
      expect(await snapshot()).toEqual(before);
    });

    it('이름 비교는 대소문자를 구분한다(go 와 Go 는 다르다)', async () => {
      await insertTechStack(h.prisma, { name: 'Go', slug: 'go' });

      const body = await createOk({ name: 'go', iconKey: 'go', slug: 'go-lower' });

      expect(body.name).toBe('go');
    });

    it('직접 적은 slug 가 이미 있으면 409 TECH_STACK_SLUG_TAKEN 이고 표·이벤트는 그대로다', async () => {
      await insertTechStack(h.prisma, { name: 'Golang', slug: 'go' });
      const before = await snapshot();

      const response = await create({ name: 'Go', iconKey: 'go', slug: 'go' });

      expectApiError(response, {
        status: CONFLICT,
        code: 'TECH_STACK_SLUG_TAKEN',
        path: ADMIN_TECH_STACKS_PATH,
      });
      expect(await snapshot()).toEqual(before);
    });
  });

  describe('수정 PATCH /:id (T2·T3·T6)', () => {
    const seedTarget = () =>
      insertTechStack(h.prisma, {
        name: 'TypeScript',
        slug: 'typescript',
        iconKey: 'typescript',
        category: 'Language',
        showOnHome: true,
        sortOrder: 3,
      });

    it('보낸 필드만 바꾸고 나머지는 그대로 둔다(sortOrder 도 그대로)', async () => {
      const target = await seedTarget();

      const response = await update(target.id, { name: 'TS' });

      expect(response.status).toBe(OK);
      expect(Object.keys(response.body).sort()).toEqual(ADMIN_TECH_STACK_KEYS);
      expect(response.body).toMatchObject({
        id: target.id,
        name: 'TS',
        slug: 'typescript',
        iconKey: 'typescript',
        category: 'Language',
        showOnHome: true,
        sortOrder: 3,
      });
      expect((await storedTechStacks(h.prisma))[0]).toMatchObject({
        name: 'TS',
        category: 'Language',
      });
      expect(await eventsOf(h.prisma)).toEqual([TECH_STACK_CHANGED_EVENT]);
    });

    it('여러 필드를 한 번에 바꾸면 이벤트는 1건이다', async () => {
      const target = await seedTarget();

      const response = await update(target.id, {
        iconKey: 'ts',
        slug: 'ts',
        showOnHome: false,
        category: 'Framework',
      });

      expect(response.body).toMatchObject({
        iconKey: 'ts',
        slug: 'ts',
        showOnHome: false,
        category: 'Framework',
      });
      expect(await eventsOf(h.prisma)).toEqual([TECH_STACK_CHANGED_EVENT]);
    });

    it('category 를 null 로 보내면 비운다', async () => {
      const target = await seedTarget();

      const response = await update(target.id, { category: null });

      expect(response.body.category).toBeNull();
      expect((await storedTechStacks(h.prisma))[0]?.category).toBeNull();
      expect(await eventsOf(h.prisma)).toEqual([TECH_STACK_CHANGED_EVENT]);
    });

    it('응답의 projectCount 는 현재 연결된 프로젝트 수다', async () => {
      const target = await seedTarget();
      await insertProjectWith(h.prisma, [target.id]);

      const response = await update(target.id, { name: 'TS' });

      expect(response.body.projectCount).toBe(1);
    });

    it('지금 값과 모두 같으면 200 현재 값이고 이벤트가 없다', async () => {
      const target = await seedTarget();

      const response = await update(target.id, {
        name: 'TypeScript',
        slug: 'typescript',
        iconKey: 'typescript',
        category: 'Language',
        showOnHome: true,
      });

      expect(response.status).toBe(OK);
      expect(response.body).toMatchObject({ id: target.id, name: 'TypeScript', sortOrder: 3 });
      expect(await eventsOf(h.prisma)).toEqual([]);
    });

    it('빈 본문 {} 은 200 이고 이벤트가 없다', async () => {
      const target = await seedTarget();

      const response = await update(target.id, {});

      expect(response.status).toBe(OK);
      expect(response.body.name).toBe('TypeScript');
      expect(await eventsOf(h.prisma)).toEqual([]);
    });

    it('이미 비어 있는 category 를 null 로 보내도 같은 값이라 이벤트가 없다', async () => {
      const target = await insertTechStack(h.prisma, { category: null });

      const response = await update(target.id, { category: null });

      expect(response.status).toBe(OK);
      expect(await eventsOf(h.prisma)).toEqual([]);
    });

    it('자기 자신과 같은 이름·slug 는 중복이 아니다', async () => {
      const target = await seedTarget();
      await insertTechStack(h.prisma, { name: 'Other', slug: 'other' });

      const response = await update(target.id, {
        name: 'TypeScript',
        slug: 'typescript',
        iconKey: 'ts',
      });

      expect(response.status).toBe(OK);
      expect(response.body.iconKey).toBe('ts');
    });

    it('다른 기술스택의 이름으로 바꾸면 409 TECH_STACK_NAME_TAKEN 이고 표·이벤트는 그대로다', async () => {
      const target = await seedTarget();
      await insertTechStack(h.prisma, { name: 'Other', slug: 'other' });
      const before = await snapshot();

      const response = await update(target.id, { name: 'Other' });

      expectApiError(response, {
        status: CONFLICT,
        code: 'TECH_STACK_NAME_TAKEN',
        path: techStackPath(target.id),
      });
      expect(await snapshot()).toEqual(before);
    });

    it('다른 기술스택의 slug 로 바꾸면 409 TECH_STACK_SLUG_TAKEN 이고 표·이벤트는 그대로다', async () => {
      const target = await seedTarget();
      await insertTechStack(h.prisma, { name: 'Other', slug: 'other' });
      const before = await snapshot();

      const response = await update(target.id, { slug: 'other' });

      expectApiError(response, {
        status: CONFLICT,
        code: 'TECH_STACK_SLUG_TAKEN',
        path: techStackPath(target.id),
      });
      expect(await snapshot()).toEqual(before);
    });

    it('없는 id 는 404 TECH_STACK_NOT_FOUND 이고 표·이벤트는 그대로다', async () => {
      await seedTarget();
      const before = await snapshot();

      const response = await update(NOT_EXISTING_ID, { name: 'Ghost' });

      expectApiError(response, {
        status: NOT_FOUND,
        code: 'TECH_STACK_NOT_FOUND',
        path: techStackPath(NOT_EXISTING_ID),
      });
      expect(await snapshot()).toEqual(before);
    });
  });

  describe('삭제 DELETE /:id (T4·T5·T6)', () => {
    it('204 이고 행이 지워지며 이벤트 1건이다', async () => {
      const target = await insertTechStack(h.prisma);

      const response = await h.del(techStackPath(target.id));

      expect(response.status).toBe(NO_CONTENT);
      expect(await storedTechStacks(h.prisma)).toEqual([]);
      expect(await eventsOf(h.prisma)).toEqual([TECH_STACK_CHANGED_EVENT]);
    });

    it('프로젝트 연결은 함께 지워지고 프로젝트는 남으며, 남은 연결의 sort_order 는 다시 매기지 않는다', async () => {
      const a = await insertTechStack(h.prisma, { name: 'A' });
      const b = await insertTechStack(h.prisma, { name: 'B' });
      const c = await insertTechStack(h.prisma, { name: 'C' });
      const project = await insertProjectWith(h.prisma, [a.id, b.id, c.id]);

      const response = await h.del(techStackPath(b.id));

      expect(response.status).toBe(NO_CONTENT);
      expect(await h.prisma.project.count({ where: { id: project.id } })).toBe(1);
      const links = await h.prisma.projectTechStack.findMany({
        where: { projectId: project.id },
        orderBy: { techStackId: 'asc' },
      });
      expect(links.map((link) => [link.techStackId, link.sortOrder])).toEqual([
        [a.id, 0],
        [c.id, 2],
      ]);
    });

    it('남은 기술스택의 sortOrder 는 다시 매기지 않는다', async () => {
      const first = await insertTechStack(h.prisma, { sortOrder: 0 });
      await insertTechStack(h.prisma, { sortOrder: 1 });
      await insertTechStack(h.prisma, { sortOrder: 2 });

      await h.del(techStackPath(first.id));

      expect(await sortOrdersOf(h.prisma, 'tech_stacks')).toEqual([1, 2]);
    });

    it('없는 id 는 404 TECH_STACK_NOT_FOUND 이고 표·이벤트는 그대로다', async () => {
      await insertTechStack(h.prisma);
      const before = await snapshot();

      const response = await h.del(techStackPath(NOT_EXISTING_ID));

      expectApiError(response, {
        status: NOT_FOUND,
        code: 'TECH_STACK_NOT_FOUND',
        path: techStackPath(NOT_EXISTING_ID),
      });
      expect(await snapshot()).toEqual(before);
    });
  });

  describe('순서 PATCH /order (O1)', () => {
    it('모든 id 를 한 번씩 보내면 0 부터 다시 매기고 새 목록을 준다(이벤트 1건)', async () => {
      const a = await insertTechStack(h.prisma, { name: 'A', sortOrder: 4 });
      const b = await insertTechStack(h.prisma, { name: 'B', sortOrder: 9 });
      const c = await insertTechStack(h.prisma, { name: 'C', sortOrder: 9 });

      const response = await reorder([c.id, a.id, b.id]);

      expect(response.status).toBe(OK);
      expect(Object.keys(response.body[0]).sort()).toEqual(ADMIN_TECH_STACK_KEYS);
      expect(
        (response.body as AdminTechStackBody[]).map((item) => [item.id, item.sortOrder]),
      ).toEqual([
        [c.id, 0],
        [a.id, 1],
        [b.id, 2],
      ]);
      expect(await sortOrdersOf(h.prisma, 'tech_stacks')).toEqual([0, 1, 2]);
      const listed = await h.get(ADMIN_TECH_STACKS_PATH);
      expect((listed.body as AdminTechStackBody[]).map((item) => item.id)).toEqual([
        c.id,
        a.id,
        b.id,
      ]);
      expect(await eventsOf(h.prisma)).toEqual([TECH_STACK_CHANGED_EVENT]);
    });

    it.each([
      ['하나가 빠짐', (ids: number[]) => ids.slice(1)],
      ['없는 id 가 더해짐', (ids: number[]) => [...ids, NOT_EXISTING_ID]],
      ['하나를 없는 id 로 바꿈', (ids: number[]) => [...ids.slice(1), NOT_EXISTING_ID]],
    ])(
      '서버의 집합과 다르면(%s) 409 TECH_STACK_ORDER_OUTDATED + 현재 관리자 목록이고 표·이벤트는 그대로다',
      async (_label, mutate) => {
        const a = await insertTechStack(h.prisma, { name: 'A', sortOrder: 0 });
        const b = await insertTechStack(h.prisma, { name: 'B', sortOrder: 1 });
        const before = await snapshot();

        const response = await reorder(mutate([a.id, b.id]));

        expectApiError(response, {
          status: CONFLICT,
          code: 'TECH_STACK_ORDER_OUTDATED',
          path: TECH_STACK_ORDER_PATH,
          extraKeys: ['items'],
        });
        expect((response.body.items as AdminTechStackBody[]).map((item) => item.id)).toEqual([
          a.id,
          b.id,
        ]);
        expect(Object.keys(response.body.items[0]).sort()).toEqual(ADMIN_TECH_STACK_KEYS);
        expect(await snapshot()).toEqual(before);
      },
    );
  });

  describe('거부된 요청은 아무것도 바꾸지 않는다 (O5·O6)', () => {
    it('비로그인은 401, CSRF 헤더 없는 변경은 403 이고 표·이벤트는 그대로다', async () => {
      const target = await insertTechStack(h.prisma);
      const before = await snapshot();
      const calls: Array<[string, string, object | undefined]> = [
        ['post', ADMIN_TECH_STACKS_PATH, { name: 'Go', iconKey: 'go' }],
        ['patch', techStackPath(target.id), { name: 'X' }],
        ['delete', techStackPath(target.id), undefined],
        ['patch', TECH_STACK_ORDER_PATH, { ids: [target.id] }],
      ];

      for (const [method, url, body] of calls) {
        const anon = h.anonymous()[method as 'post'](url).set(CSRF_HEADER, 'jblog');
        const unauth = await (body ? anon.send(body) : anon);
        expectApiError(unauth, { status: UNAUTHORIZED, code: 'UNAUTHORIZED', path: url });

        const noCsrf = h
          .anonymous()
          [method as 'post'](url)
          .set('Cookie', `jb_at=${h.admin.access}`);
        const forbidden = await (body ? noCsrf.send(body) : noCsrf);
        expectApiError(forbidden, { status: FORBIDDEN, code: 'CSRF_REQUIRED', path: url });
      }
      expect(await snapshot()).toEqual(before);
    });

    it.each(BAD_ID_SAMPLES)(
      '숫자가 아닌 id(%s)는 500 이 아니며 카테고리 API 와 같은 응답이다',
      async (id) => {
        const patchTech = await update(id, { name: 'X' });
        const delTech = await h.del(techStackPath(id));
        const patchCategory = await h.patch(`${CATEGORIES_PATH}/${id}`, { name: 'X' });
        const delCategory = await h.del(`${CATEGORIES_PATH}/${id}`);

        expect(patchTech.status).toBeLessThan(SERVER_ERROR);
        expect(delTech.status).toBeLessThan(SERVER_ERROR);
        const rename = (code: unknown) =>
          typeof code === 'string' ? code.replace('CATEGORY', 'TECH_STACK') : code;
        expect([patchTech.status, patchTech.body.code]).toEqual([
          patchCategory.status,
          rename(patchCategory.body.code),
        ]);
        expect([delTech.status, delTech.body.code]).toEqual([
          delCategory.status,
          rename(delCategory.body.code),
        ]);
      },
    );

    it.each(OUT_OF_RANGE_IDS)(
      'int4 경계·범위를 넘는 id(%s)는 수정·삭제 모두 500 이 아니라 404 TECH_STACK_NOT_FOUND 다',
      async (id) => {
        const patched = await update(id, { name: 'X' });
        const deleted = await h.del(techStackPath(id));

        expectApiError(patched, {
          status: NOT_FOUND,
          code: 'TECH_STACK_NOT_FOUND',
          path: techStackPath(id),
        });
        expectApiError(deleted, {
          status: NOT_FOUND,
          code: 'TECH_STACK_NOT_FOUND',
          path: techStackPath(id),
        });
      },
    );

    it.each([2147483648, 9007199254740991, 1e21])(
      '순서 요청 ids 에 int4 범위를 넘는 정수(%s)가 섞여도 500 이 아니고 DB 는 그대로다',
      async (huge) => {
        const a = await insertTechStack(h.prisma, { sortOrder: 0 });
        const b = await insertTechStack(h.prisma, { sortOrder: 1 });
        const before = await snapshot();

        const response = await h.patch(TECH_STACK_ORDER_PATH, { ids: [b.id, a.id, huge] });

        expect([400, 409]).toContain(response.status);
        expect(await snapshot()).toEqual(before);
      },
    );
  });
});
