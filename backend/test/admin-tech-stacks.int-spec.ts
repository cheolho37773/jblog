import { createHarness, eventsOf, type Harness, NOT_EXISTING_ID } from './fixtures/admin-posts-app';
import { CATEGORIES_PATH } from './fixtures/admin-categories';
import { CSRF_HEADER } from './fixtures/auth-http';
import {
  ADMIN_TECH_STACK_KEYS,
  ADMIN_TECH_STACKS_PATH,
  type AdminTechStackBody,
  expectApiError,
  adminTechStacksIn,
  insertProjectTechStack,
  insertProjectWith,
  insertTechStack,
  PROJECT_TECH_STACK_CHANGED_EVENT,
  storedScopes,
  type TechStackScope,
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
      const stack = await insertProjectTechStack(h.prisma, { name: 'Linked' });
      const unused = await insertProjectTechStack(h.prisma, { name: 'Unused' });
      await insertProjectWith(h.prisma, [stack.id], { isPublished: true });
      await insertProjectWith(h.prisma, [stack.id], { isPublished: false });

      const response = await h.get(adminTechStacksIn('PROJECT'));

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

    it('About 목록의 생성은 이벤트 1건(태그 tech-stacks, 이유 tech_stack_changed)이다', async () => {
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
      const target = await insertProjectTechStack(h.prisma, { name: 'TypeScript' });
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
      const a = await insertProjectTechStack(h.prisma, { name: 'A' });
      const b = await insertProjectTechStack(h.prisma, { name: 'B' });
      const c = await insertProjectTechStack(h.prisma, { name: 'C' });
      const project = await insertProjectWith(h.prisma, [a.id, b.id, c.id]);

      const response = await h.del(techStackPath(b.id));

      expect(response.status).toBe(NO_CONTENT);
      expect(await eventsOf(h.prisma)).toEqual([PROJECT_TECH_STACK_CHANGED_EVENT]);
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

  // ---------- M4-09b: 기술스택 두 목록 (규약 1~5·7) ----------

  describe('기술스택 두 목록 ABOUT·PROJECT (M4-09b)', () => {
    const BAD_REQUEST = 400;
    const BAD_SCOPES = ['', 'about', 'PROJECTS', 'ALL', '1', 'null'];
    const createIn = (scope: TechStackScope, body: Record<string, unknown>) =>
      create({ ...body, scope });
    const reorderIn = (scope: TechStackScope | undefined, ids: unknown) =>
      h.patch(TECH_STACK_ORDER_PATH, scope === undefined ? { ids } : { scope, ids });
    const listIn = async (scope?: string) =>
      (await h.get(adminTechStacksIn(scope))).body as AdminTechStackBody[];
    const idsOf = (items: AdminTechStackBody[]) => items.map((item) => item.id);
    const expectValidationFailed = (response: { status: number; body: { code?: string } }) => {
      expect({ status: response.status, code: response.body.code }).toEqual({
        status: BAD_REQUEST,
        code: 'VALIDATION_FAILED',
      });
    };

    describe('조회 ?scope', () => {
      beforeEach(async () => {
        await insertTechStack(h.prisma, { name: 'About1', slug: 'about-1', sortOrder: 0 });
        await insertTechStack(h.prisma, { name: 'About2', slug: 'about-2', sortOrder: 1 });
        await insertProjectTechStack(h.prisma, { name: 'Proj1', slug: 'proj-1', sortOrder: 0 });
      });

      it('scope 를 생략하면 About 목록이고 모든 행에 scope 가 있다', async () => {
        const body = await listIn();

        expect(body.map((item) => item.name)).toEqual(['About1', 'About2']);
        expect(body.map((item) => item.scope)).toEqual(['ABOUT', 'ABOUT']);
      });

      it('scope=ABOUT 은 About 목록, scope=PROJECT 는 프로젝트 목록만 준다', async () => {
        const about = await listIn('ABOUT');
        const project = await listIn('PROJECT');

        expect(about.map((item) => item.name)).toEqual(['About1', 'About2']);
        expect(project.map((item) => item.name)).toEqual(['Proj1']);
        expect(project[0]).toMatchObject({ scope: 'PROJECT', showOnHome: false });
        expect(Object.keys(project[0]!).sort()).toEqual(ADMIN_TECH_STACK_KEYS);
      });

      it.each(BAD_SCOPES)('알 수 없는 scope(%j)는 400 VALIDATION_FAILED 다', async (value) => {
        expectValidationFailed(await h.get(adminTechStacksIn(value)));
      });

      it('scope 를 두 번 보내도 400 VALIDATION_FAILED 다', async () => {
        expectValidationFailed(await h.get(`${ADMIN_TECH_STACKS_PATH}?scope=ABOUT&scope=PROJECT`));
      });

      it('비로그인은 scope 가 있어도 401 이다', async () => {
        const response = await h.anonymous().get(adminTechStacksIn('PROJECT'));

        expect(response.status).toBe(UNAUTHORIZED);
      });
    });

    describe('생성 scope (규약 1·2·3·4)', () => {
      it('scope 를 생략하면 ABOUT 이고 showOnHome 기본값은 true 다', async () => {
        const body = await createOk({ name: 'Go', iconKey: 'go' });

        expect(body).toMatchObject({ scope: 'ABOUT', showOnHome: true });
      });

      it('scope=PROJECT 이면 showOnHome 기본값은 false 다', async () => {
        const body = await createOk({ name: 'Go', iconKey: 'go', scope: 'PROJECT' });

        expect(body).toMatchObject({ scope: 'PROJECT', showOnHome: false, sortOrder: 0 });
        expect(await storedScopes(h.prisma)).toEqual([[body.id, 'PROJECT']]);
      });

      it('scope=PROJECT 에서 showOnHome=false 를 직접 보내는 것은 허용한다', async () => {
        const body = await createOk({
          name: 'Go',
          iconKey: 'go',
          scope: 'PROJECT',
          showOnHome: false,
        });

        expect(body.showOnHome).toBe(false);
      });

      it('scope=ABOUT 에서 showOnHome=false 는 그대로 저장한다', async () => {
        const body = await createOk({
          name: 'Go',
          iconKey: 'go',
          scope: 'ABOUT',
          showOnHome: false,
        });

        expect(body).toMatchObject({ scope: 'ABOUT', showOnHome: false });
      });

      it('새 기술은 자기 목록의 맨 뒤다(다른 목록의 sortOrder 는 세지 않는다)', async () => {
        await insertTechStack(h.prisma, { sortOrder: 9 });
        await insertProjectTechStack(h.prisma, { sortOrder: 1 });

        const project = await createIn('PROJECT', { name: 'P', iconKey: 'p' });
        const about = await createIn('ABOUT', { name: 'A', iconKey: 'a' });

        expect([project.body.sortOrder, about.body.sortOrder]).toEqual([2, 10]);
      });

      it('같은 이름·slug 를 두 목록에 모두 저장할 수 있다', async () => {
        const about = await createIn('ABOUT', { name: 'Go', iconKey: 'go', slug: 'go' });
        const project = await createIn('PROJECT', { name: 'Go', iconKey: 'go', slug: 'go' });

        expect([about.status, project.status]).toEqual([CREATED, CREATED]);
        expect(await storedScopes(h.prisma)).toEqual([
          [about.body.id, 'ABOUT'],
          [project.body.id, 'PROJECT'],
        ]);
      });

      it('이름 중복 409 는 같은 목록 안에서만 판단하고, 거부되면 표·이벤트는 그대로다', async () => {
        await insertProjectTechStack(h.prisma, { name: 'Go', slug: 'go' });
        await insertTechStack(h.prisma, { name: 'Rust', slug: 'rust' });
        const before = await snapshot();

        const duplicate = await createIn('PROJECT', { name: 'Go', iconKey: 'go', slug: 'go-2' });

        expectApiError(duplicate, {
          status: CONFLICT,
          code: 'TECH_STACK_NAME_TAKEN',
          path: ADMIN_TECH_STACKS_PATH,
        });
        expect(await snapshot()).toEqual(before);
      });

      it('slug 중복 409 는 같은 목록 안에서만 판단하고, 거부되면 표·이벤트는 그대로다', async () => {
        await insertTechStack(h.prisma, { name: 'Golang', slug: 'go' });
        const before = await snapshot();

        const duplicate = await createIn('ABOUT', { name: 'Go', iconKey: 'go', slug: 'go' });

        expectApiError(duplicate, {
          status: CONFLICT,
          code: 'TECH_STACK_SLUG_TAKEN',
          path: ADMIN_TECH_STACKS_PATH,
        });
        expect(await snapshot()).toEqual(before);
      });

      it('자동 slug 의 -2 는 같은 목록 안에서만 붙는다', async () => {
        await insertTechStack(h.prisma, { name: '자바스크립트', slug: 'javascript' });

        const otherList = await createIn('PROJECT', { name: 'JavaScript', iconKey: 'javascript' });
        const sameList = await createIn('ABOUT', { name: 'JavaScript', iconKey: 'javascript' });
        const sameListAgain = await createIn('PROJECT', { name: 'JAVASCRIPT', iconKey: 'x' });

        expect(otherList.body.slug).toBe('javascript');
        expect(sameList.body.slug).toBe('javascript-2');
        expect(sameListAgain.body.slug).toBe('javascript-2');
      });

      it('이름의 대소문자 구분은 프로젝트 목록 안에서도 같다(go 와 Go 는 다른 이름)', async () => {
        await createIn('PROJECT', { name: 'Go', iconKey: 'go', slug: 'go' });

        const response = await createIn('PROJECT', { name: 'go', iconKey: 'go', slug: 'go-lower' });

        expect(response.status).toBe(CREATED);
      });

      it('PROJECT 기술에 showOnHome=true 를 보내면 400 VALIDATION_FAILED 이고 표·이벤트는 그대로다', async () => {
        const before = await snapshot();

        const response = await createIn('PROJECT', { name: 'Go', iconKey: 'go', showOnHome: true });

        expectApiError(response, {
          status: BAD_REQUEST,
          code: 'VALIDATION_FAILED',
          path: ADMIN_TECH_STACKS_PATH,
        });
        expect(await snapshot()).toEqual(before);
      });

      it.each(BAD_SCOPES.filter((value) => value !== ''))(
        '알 수 없는 scope(%j)로 만들면 400 VALIDATION_FAILED 이고 표·이벤트는 그대로다',
        async (value) => {
          const before = await snapshot();

          const response = await create({ name: 'Go', iconKey: 'go', scope: value });

          expectApiError(response, {
            status: BAD_REQUEST,
            code: 'VALIDATION_FAILED',
            path: ADMIN_TECH_STACKS_PATH,
          });
          expect(await snapshot()).toEqual(before);
        },
      );

      it('scope 가 null 이면 400 VALIDATION_FAILED 이고 표·이벤트는 그대로다', async () => {
        const before = await snapshot();

        const response = await create({ name: 'Go', iconKey: 'go', scope: null });

        expectApiError(response, {
          status: BAD_REQUEST,
          code: 'VALIDATION_FAILED',
          path: ADMIN_TECH_STACKS_PATH,
        });
        expect(await snapshot()).toEqual(before);
      });

      it('프로젝트 목록 생성은 이벤트 1건(태그 projects·tech-stacks)이고 About 생성은 tech-stacks 뿐이다', async () => {
        await createIn('PROJECT', { name: 'P', iconKey: 'p' });
        await createIn('ABOUT', { name: 'A', iconKey: 'a' });

        expect(await eventsOf(h.prisma)).toEqual([
          PROJECT_TECH_STACK_CHANGED_EVENT,
          TECH_STACK_CHANGED_EVENT,
        ]);
      });

      it('CSRF 헤더 없는 scope 생성은 403 이고 표·이벤트는 그대로다', async () => {
        const before = await snapshot();

        const response = await h
          .anonymous()
          .post(ADMIN_TECH_STACKS_PATH)
          .set('Cookie', `jb_at=${h.admin.access}`)
          .send({ name: 'Go', iconKey: 'go', scope: 'PROJECT' });

        expectApiError(response, {
          status: FORBIDDEN,
          code: 'CSRF_REQUIRED',
          path: ADMIN_TECH_STACKS_PATH,
        });
        expect(await snapshot()).toEqual(before);
      });
    });

    describe('수정 (규약 1·2·4·7)', () => {
      it('한 목록의 기술을 고쳐도 다른 목록의 같은 이름 행은 그대로다', async () => {
        const about = await insertTechStack(h.prisma, { name: 'Go', slug: 'go' });
        const project = await insertProjectTechStack(h.prisma, { name: 'Go', slug: 'go' });

        const response = await update(project.id, { name: 'Golang', iconKey: 'golang' });

        expect(response.body).toMatchObject({ scope: 'PROJECT', name: 'Golang' });
        const stored = await storedTechStacks(h.prisma);
        expect(stored.find((row) => row.id === about.id)).toMatchObject({
          name: 'Go',
          slug: 'go',
          iconKey: about.iconKey,
        });
      });

      it('다른 목록에만 있는 이름·slug 로 바꾸는 것은 허용한다', async () => {
        await insertTechStack(h.prisma, { name: 'Other', slug: 'other' });
        const project = await insertProjectTechStack(h.prisma, { name: 'Mine', slug: 'mine' });

        const response = await update(project.id, { name: 'Other', slug: 'other' });

        expect(response.status).toBe(OK);
        expect(response.body).toMatchObject({ name: 'Other', slug: 'other', scope: 'PROJECT' });
      });

      it('같은 목록의 이름으로 바꾸면 409 TECH_STACK_NAME_TAKEN 이고 표·이벤트는 그대로다(수정은 그 행의 목록 기준)', async () => {
        await insertTechStack(h.prisma, { name: 'Mine2', slug: 'mine-2' });
        await insertProjectTechStack(h.prisma, { name: 'Other', slug: 'other' });
        const project = await insertProjectTechStack(h.prisma, { name: 'Mine', slug: 'mine' });
        const before = await snapshot();

        const response = await update(project.id, { name: 'Other' });

        expectApiError(response, {
          status: CONFLICT,
          code: 'TECH_STACK_NAME_TAKEN',
          path: techStackPath(project.id),
        });
        expect(await snapshot()).toEqual(before);
      });

      it('같은 목록의 slug 로 바꾸면 409 TECH_STACK_SLUG_TAKEN 이고 표·이벤트는 그대로다', async () => {
        await insertProjectTechStack(h.prisma, { name: 'Other', slug: 'other' });
        const project = await insertProjectTechStack(h.prisma, { name: 'Mine', slug: 'mine' });
        const before = await snapshot();

        const response = await update(project.id, { slug: 'other' });

        expectApiError(response, {
          status: CONFLICT,
          code: 'TECH_STACK_SLUG_TAKEN',
          path: techStackPath(project.id),
        });
        expect(await snapshot()).toEqual(before);
      });

      it('수정 본문에 scope 를 보내면 모르는 필드로 400 이고 표·이벤트는 그대로다', async () => {
        const target = await insertTechStack(h.prisma, { name: 'Go' });
        const before = await snapshot();

        const response = await update(target.id, { scope: 'PROJECT' });

        expect(response.status).toBe(BAD_REQUEST);
        expect(await snapshot()).toEqual(before);
      });

      it('PROJECT 기술을 showOnHome=true 로 고치면 400 VALIDATION_FAILED 이고 표·이벤트는 그대로다', async () => {
        const project = await insertProjectTechStack(h.prisma, { name: 'Go' });
        const before = await snapshot();

        const response = await update(project.id, { showOnHome: true, name: 'Golang' });

        expectApiError(response, {
          status: BAD_REQUEST,
          code: 'VALIDATION_FAILED',
          path: techStackPath(project.id),
        });
        expect(await snapshot()).toEqual(before);
      });

      it('PROJECT 기술에 showOnHome=false 는 허용하고 바뀐 것이 없으니 이벤트도 없다', async () => {
        const project = await insertProjectTechStack(h.prisma, { name: 'Go' });

        const response = await update(project.id, { showOnHome: false });

        expect(response.status).toBe(OK);
        expect(response.body).toMatchObject({ showOnHome: false, scope: 'PROJECT' });
        expect(await eventsOf(h.prisma)).toEqual([]);
      });

      it('ABOUT 기술의 showOnHome=true·false 전환은 그대로 된다(이벤트 tech-stacks)', async () => {
        const about = await insertTechStack(h.prisma, { name: 'Go', showOnHome: false });

        const response = await update(about.id, { showOnHome: true });

        expect(response.body.showOnHome).toBe(true);
        expect(await eventsOf(h.prisma)).toEqual([TECH_STACK_CHANGED_EVENT]);
      });

      it('PROJECT 기술 수정은 이벤트 1건(태그 projects·tech-stacks)이다', async () => {
        const project = await insertProjectTechStack(h.prisma, { name: 'Go' });

        await update(project.id, { iconKey: 'golang' });

        expect(await eventsOf(h.prisma)).toEqual([PROJECT_TECH_STACK_CHANGED_EVENT]);
      });
    });

    describe('삭제 (규약 1·7)', () => {
      it('About 기술을 지워도 프로젝트 목록의 같은 이름 행과 프로젝트 연결은 그대로고 이벤트는 tech-stacks 뿐이다', async () => {
        const about = await insertTechStack(h.prisma, { name: 'Go', slug: 'go' });
        const project = await insertProjectTechStack(h.prisma, { name: 'Go', slug: 'go' });
        const linked = await insertProjectWith(h.prisma, [project.id]);

        const response = await h.del(techStackPath(about.id));

        expect(response.status).toBe(NO_CONTENT);
        expect(await storedScopes(h.prisma)).toEqual([[project.id, 'PROJECT']]);
        expect(await h.prisma.projectTechStack.count({ where: { projectId: linked.id } })).toBe(1);
        expect(await eventsOf(h.prisma)).toEqual([TECH_STACK_CHANGED_EVENT]);
      });

      it('프로젝트 목록의 기술을 지워도 About 목록은 그대로다', async () => {
        const about = await insertTechStack(h.prisma, { name: 'Go', slug: 'go', sortOrder: 4 });
        const project = await insertProjectTechStack(h.prisma, { name: 'Go', slug: 'go' });

        const response = await h.del(techStackPath(project.id));

        expect(response.status).toBe(NO_CONTENT);
        expect(await storedScopes(h.prisma)).toEqual([[about.id, 'ABOUT']]);
        expect((await listIn()).map((item) => [item.id, item.sortOrder])).toEqual([[about.id, 4]]);
      });
    });

    describe('순서 변경 (규약 1·3·7)', () => {
      let about: { id: number }[];
      let project: { id: number }[];

      beforeEach(async () => {
        about = [
          await insertTechStack(h.prisma, { name: 'A1', sortOrder: 0 }),
          await insertTechStack(h.prisma, { name: 'A2', sortOrder: 1 }),
        ];
        project = [
          await insertProjectTechStack(h.prisma, { name: 'P1', sortOrder: 0 }),
          await insertProjectTechStack(h.prisma, { name: 'P2', sortOrder: 1 }),
          await insertProjectTechStack(h.prisma, { name: 'P3', sortOrder: 2 }),
        ];
      });

      it('scope=PROJECT 순서 변경은 프로젝트 목록만 바꾸고 About 목록은 그대로다(이벤트 projects·tech-stacks)', async () => {
        const ids = project.map((row) => row.id);
        const aboutBefore = await listIn('ABOUT');

        const response = await reorderIn('PROJECT', [...ids].reverse());

        expect(response.status).toBe(OK);
        expect((response.body as AdminTechStackBody[]).map((item) => item.scope)).toEqual([
          'PROJECT',
          'PROJECT',
          'PROJECT',
        ]);
        expect(idsOf(response.body)).toEqual([...ids].reverse());
        expect(await listIn('ABOUT')).toEqual(aboutBefore);
        expect(await sortOrdersOf(h.prisma, 'tech_stacks', 'PROJECT')).toEqual([0, 1, 2]);
        expect(await eventsOf(h.prisma)).toEqual([PROJECT_TECH_STACK_CHANGED_EVENT]);
      });

      // M4-03 결정: 순서 변경은 카테고리·경력·프로젝트와 같게, 지금과 같은 순서여도 이벤트를 남긴다.
      it.each([
        ['ABOUT', TECH_STACK_CHANGED_EVENT],
        ['PROJECT', PROJECT_TECH_STACK_CHANGED_EVENT],
      ] as const)(
        'scope=%s 에 지금과 같은 순서를 보내도 200 이고 순서는 그대로, 이벤트는 1건이다',
        async (scope, event) => {
          const before = await listIn(scope);
          const ids = idsOf(before);

          const response = await reorderIn(scope, ids);

          expect(response.status).toBe(OK);
          expect(response.body).toEqual(before);
          expect(await listIn(scope)).toEqual(before);
          expect(await eventsOf(h.prisma)).toEqual([event]);
        },
      );

      it('scope 를 생략한 순서 변경은 About 목록이고 프로젝트 목록은 그대로다(이벤트 tech-stacks)', async () => {
        const projectBefore = await listIn('PROJECT');

        const response = await reorderIn(undefined, about.map((row) => row.id).reverse());

        expect(response.status).toBe(OK);
        expect(idsOf(response.body)).toEqual(about.map((row) => row.id).reverse());
        expect(await listIn('PROJECT')).toEqual(projectBefore);
        expect(await eventsOf(h.prisma)).toEqual([TECH_STACK_CHANGED_EVENT]);
      });

      it('scope=ABOUT 을 명시해도 같다', async () => {
        const response = await reorderIn('ABOUT', about.map((row) => row.id).reverse());

        expect(response.status).toBe(OK);
        expect(
          (response.body as AdminTechStackBody[]).every((item) => item.scope === 'ABOUT'),
        ).toBe(true);
      });

      it.each([
        ['다른 목록의 id 가 섞임', () => [project[0]!.id, project[1]!.id, about[0]!.id]],
        ['다른 목록의 id 가 더해짐', () => [...project.map((row) => row.id), about[0]!.id]],
        ['그 목록의 id 가 빠짐', () => project.slice(1).map((row) => row.id)],
        ['다른 목록의 id 만 보냄', () => about.map((row) => row.id)],
      ])(
        'scope=PROJECT 에 %s 이면 409 TECH_STACK_ORDER_OUTDATED + 프로젝트 목록 현재 상태이고 표·이벤트는 그대로다',
        async (_label, makeIds) => {
          const before = await snapshot();

          const response = await reorderIn('PROJECT', makeIds());

          expectApiError(response, {
            status: CONFLICT,
            code: 'TECH_STACK_ORDER_OUTDATED',
            path: TECH_STACK_ORDER_PATH,
            extraKeys: ['items'],
          });
          const items = response.body.items as AdminTechStackBody[];
          expect(idsOf(items)).toEqual(project.map((row) => row.id));
          expect(items.every((item) => item.scope === 'PROJECT')).toBe(true);
          expect(await snapshot()).toEqual(before);
        },
      );

      it('scope 를 생략하고 프로젝트 목록의 id 를 보내면 409 이고 목록은 About 의 현재 상태다', async () => {
        const before = await snapshot();

        const response = await reorderIn(
          undefined,
          project.map((row) => row.id),
        );

        expect(response.status).toBe(CONFLICT);
        expect(response.body.code).toBe('TECH_STACK_ORDER_OUTDATED');
        expect(idsOf(response.body.items)).toEqual(about.map((row) => row.id));
        expect(await snapshot()).toEqual(before);
      });

      it.each(['about', 'ALL', '', 1])(
        '순서 요청의 알 수 없는 scope(%j)는 400 VALIDATION_FAILED 이고 표·이벤트는 그대로다',
        async (value) => {
          const before = await snapshot();

          const response = await h.patch(TECH_STACK_ORDER_PATH, {
            scope: value,
            ids: about.map((row) => row.id),
          });

          expectApiError(response, {
            status: BAD_REQUEST,
            code: 'VALIDATION_FAILED',
            path: TECH_STACK_ORDER_PATH,
          });
          expect(await snapshot()).toEqual(before);
        },
      );

      it('순서 요청의 scope 가 null 이면 400 VALIDATION_FAILED 이고 표·이벤트는 그대로다', async () => {
        const before = await snapshot();

        const response = await h.patch(TECH_STACK_ORDER_PATH, {
          scope: null,
          ids: about.map((row) => row.id),
        });

        expectApiError(response, {
          status: BAD_REQUEST,
          code: 'VALIDATION_FAILED',
          path: TECH_STACK_ORDER_PATH,
        });
        expect(await snapshot()).toEqual(before);
      });

      it('비로그인·CSRF 없는 scope 순서 요청은 401·403 이고 표·이벤트는 그대로다', async () => {
        const before = await snapshot();
        const payload = { scope: 'PROJECT', ids: project.map((row) => row.id) };

        const unauth = await h
          .anonymous()
          .patch(TECH_STACK_ORDER_PATH)
          .set(CSRF_HEADER, 'jblog')
          .send(payload);
        const noCsrf = await h
          .anonymous()
          .patch(TECH_STACK_ORDER_PATH)
          .set('Cookie', `jb_at=${h.admin.access}`)
          .send(payload);

        expect([unauth.status, noCsrf.status]).toEqual([UNAUTHORIZED, FORBIDDEN]);
        expect(await snapshot()).toEqual(before);
      });
    });
  });
});
