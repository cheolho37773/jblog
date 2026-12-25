import { createHarness, eventsOf, type Harness, NOT_EXISTING_ID } from './fixtures/admin-posts-app';
import { CATEGORIES_PATH } from './fixtures/admin-categories';
import { CSRF_HEADER } from './fixtures/auth-http';
import {
  ADMIN_EXPERIENCE_KEYS,
  ADMIN_EXPERIENCES_PATH,
  type AdminExperienceBody,
  EXPERIENCE_CHANGED_EVENT,
  EXPERIENCE_ORDER_PATH,
  experienceDates,
  experiencePath,
  expectApiError,
  insertExperience,
  sortOrdersOf,
  storedExperiences,
} from './fixtures/portfolio';

// M4-02 동작 규약 E1~E4·O1·O5·O6: 관리자 경력 (백엔드 §4.4·§5.1-b·§5.7). 실제 PostgreSQL.

const OK = 200;
const CREATED = 201;
const NO_CONTENT = 204;
const BAD_REQUEST = 400;
const UNAUTHORIZED = 401;
const FORBIDDEN = 403;
const NOT_FOUND = 404;
const CONFLICT = 409;
const SERVER_ERROR = 500;
const BAD_ID_SAMPLES = ['abc', '1.5', '-1'];
// int4 범위를 넘는 id 는 있을 수 없는 행이라 404 다(카테고리 API 는 이 id 에 500 을 내는 기존 결함이 있어 비교하지 않는다).
const OUT_OF_RANGE_IDS = ['2147483647', '2147483648', '99999999999999999999'];

const VALID = {
  company: 'Acme',
  role: 'Engineer',
  startedOn: '2024-01-01',
  description: '더미 업무 설명',
};

describe('관리자 경력 (실제 PostgreSQL)', () => {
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

  const create = (body: Record<string, unknown>) => h.post(ADMIN_EXPERIENCES_PATH, body);
  const update = (id: number | string, body: Record<string, unknown>) =>
    h.patch(experiencePath(id), body);
  const reorder = (ids: unknown) => h.patch(EXPERIENCE_ORDER_PATH, { ids });

  async function createOk(body: Record<string, unknown>): Promise<AdminExperienceBody> {
    const response = await create(body);
    expect({ status: response.status, body: response.body }).toMatchObject({ status: CREATED });
    return response.body as AdminExperienceBody;
  }

  async function snapshot() {
    return { rows: await storedExperiences(h.prisma), events: await eventsOf(h.prisma) };
  }

  describe('조회 GET /api/admin/experiences', () => {
    it('빈 DB 면 200 [] 이다', async () => {
      const response = await h.get(ADMIN_EXPERIENCES_PATH);

      expect(response.status).toBe(OK);
      expect(response.body).toEqual([]);
    });

    it('공개와 같은 순서(sortOrder, startedOn 내림차순, id)로 sortOrder 를 더해 준다', async () => {
      const late = await insertExperience(h.prisma, { company: 'Late', sortOrder: 1 });
      const old = await insertExperience(h.prisma, {
        company: 'Old',
        sortOrder: 0,
        startedOn: '2020-01-01',
      });
      const recent = await insertExperience(h.prisma, {
        company: 'Recent',
        sortOrder: 0,
        startedOn: '2023-01-01',
      });

      const response = await h.get(ADMIN_EXPERIENCES_PATH);

      expect(response.status).toBe(OK);
      expect(Object.keys(response.body[0]).sort()).toEqual(ADMIN_EXPERIENCE_KEYS);
      expect((response.body as AdminExperienceBody[]).map((item) => item.id)).toEqual([
        recent.id,
        old.id,
        late.id,
      ]);
      expect(response.body[2]).toMatchObject({ sortOrder: 1, startedOn: '2024-01-01' });
    });
  });

  describe('생성 POST (E1·E4)', () => {
    it('필수만 보내면 201, endedOn·logoUrl 은 null(Present), 첫 행이라 sortOrder 0 이다', async () => {
      const response = await create(VALID);

      expect(response.status).toBe(CREATED);
      expect(Object.keys(response.body).sort()).toEqual(ADMIN_EXPERIENCE_KEYS);
      expect(response.body).toMatchObject({
        ...VALID,
        endedOn: null,
        logoUrl: null,
        sortOrder: 0,
      });
      const stored = await storedExperiences(h.prisma);
      expect(stored).toHaveLength(1);
      expect(experienceDates(stored[0]!)).toEqual({ startedOn: '2024-01-01', endedOn: null });
    });

    it('endedOn 을 null 로 보내도 Present 다', async () => {
      const body = await createOk({ ...VALID, endedOn: null });

      expect(body.endedOn).toBeNull();
    });

    it('endedOn·logoUrl 을 주면 그대로 저장하고 날짜는 YYYY-MM-DD 로 돌려준다', async () => {
      const body = await createOk({
        ...VALID,
        startedOn: '2021-02-03',
        endedOn: '2022-12-31',
        logoUrl: 'https://example.com/logo.png',
      });

      expect(body).toMatchObject({
        startedOn: '2021-02-03',
        endedOn: '2022-12-31',
        logoUrl: 'https://example.com/logo.png',
      });
      expect(experienceDates((await storedExperiences(h.prisma))[0]!)).toEqual({
        startedOn: '2021-02-03',
        endedOn: '2022-12-31',
      });
    });

    it('시작일과 종료일이 같은 날이면 허용한다', async () => {
      const body = await createOk({ ...VALID, startedOn: '2024-05-05', endedOn: '2024-05-05' });

      expect(body).toMatchObject({ startedOn: '2024-05-05', endedOn: '2024-05-05' });
    });

    it('새 경력은 맨 뒤다(sortOrder = 최댓값 + 1)', async () => {
      await insertExperience(h.prisma, { sortOrder: 7 });
      await insertExperience(h.prisma, { sortOrder: 3 });

      const body = await createOk(VALID);

      expect(body.sortOrder).toBe(8);
    });

    it('문자열 앞뒤 공백은 제거해 저장한다', async () => {
      const body = await createOk({
        ...VALID,
        company: '  Acme  ',
        role: ' Dev ',
        description: '  설명  ',
      });

      expect(body).toMatchObject({ company: 'Acme', role: 'Dev', description: '설명' });
    });

    it('생성은 이벤트 1건(태그 experiences, 이유 experience_changed)이다', async () => {
      await createOk(VALID);

      expect(await eventsOf(h.prisma)).toEqual([EXPERIENCE_CHANGED_EVENT]);
    });

    it('endedOn 이 startedOn 보다 앞이면 400 VALIDATION_FAILED 이고 표·이벤트는 그대로다', async () => {
      const before = await snapshot();

      const response = await create({ ...VALID, startedOn: '2024-02-01', endedOn: '2024-01-31' });

      expectApiError(response, {
        status: BAD_REQUEST,
        code: 'VALIDATION_FAILED',
        path: ADMIN_EXPERIENCES_PATH,
      });
      expect(await snapshot()).toEqual(before);
    });
  });

  describe('수정 PATCH /:id (E2·E3·E4)', () => {
    const seedTarget = () =>
      insertExperience(h.prisma, {
        company: 'Acme',
        role: 'Engineer',
        logoUrl: 'https://example.com/logo.png',
        startedOn: '2022-01-10',
        endedOn: '2023-01-10',
        description: '설명',
        sortOrder: 4,
      });

    it('보낸 필드만 바꾸고 나머지는 그대로 둔다', async () => {
      const target = await seedTarget();

      const response = await update(target.id, { role: 'Lead' });

      expect(response.status).toBe(OK);
      expect(response.body).toMatchObject({
        id: target.id,
        company: 'Acme',
        role: 'Lead',
        logoUrl: 'https://example.com/logo.png',
        startedOn: '2022-01-10',
        endedOn: '2023-01-10',
        description: '설명',
        sortOrder: 4,
      });
      expect(await eventsOf(h.prisma)).toEqual([EXPERIENCE_CHANGED_EVENT]);
    });

    it('endedOn 을 null 로 보내면 Present 로 바꾸고, logoUrl null 은 비운다', async () => {
      const target = await seedTarget();

      const response = await update(target.id, { endedOn: null, logoUrl: null });

      expect(response.body).toMatchObject({ endedOn: null, logoUrl: null });
      const stored = (await storedExperiences(h.prisma))[0]!;
      expect(stored.endedOn).toBeNull();
      expect(stored.logoUrl).toBeNull();
      expect(await eventsOf(h.prisma)).toEqual([EXPERIENCE_CHANGED_EVENT]);
    });

    it('지금 값과 모두 같으면 200 이고 이벤트가 없다', async () => {
      const target = await seedTarget();

      const response = await update(target.id, {
        company: 'Acme',
        startedOn: '2022-01-10',
        endedOn: '2023-01-10',
        logoUrl: 'https://example.com/logo.png',
      });

      expect(response.status).toBe(OK);
      expect(response.body).toMatchObject({ company: 'Acme', sortOrder: 4 });
      expect(await eventsOf(h.prisma)).toEqual([]);
    });

    it('빈 본문 {} 은 200 이고 이벤트가 없다', async () => {
      const target = await seedTarget();

      const response = await update(target.id, {});

      expect(response.status).toBe(OK);
      expect(await eventsOf(h.prisma)).toEqual([]);
    });

    it('endedOn 이 이미 null 인 행에 null 을 보내도 같은 값이라 이벤트가 없다', async () => {
      const target = await insertExperience(h.prisma, { endedOn: null });

      const response = await update(target.id, { endedOn: null });

      expect(response.status).toBe(OK);
      expect(await eventsOf(h.prisma)).toEqual([]);
    });

    it('날짜 순서는 저장될 최종 값으로 본다: startedOn 만 보내도 저장된 endedOn 보다 뒤면 400 이고 표·이벤트는 그대로다', async () => {
      const target = await seedTarget();
      const before = await snapshot();

      const response = await update(target.id, { startedOn: '2023-01-11' });

      expectApiError(response, {
        status: BAD_REQUEST,
        code: 'VALIDATION_FAILED',
        path: experiencePath(target.id),
      });
      expect(await snapshot()).toEqual(before);
    });

    it('endedOn 만 보내도 저장된 startedOn 보다 앞이면 400 이고 표·이벤트는 그대로다', async () => {
      const target = await seedTarget();
      const before = await snapshot();

      const response = await update(target.id, { endedOn: '2022-01-09' });

      expectApiError(response, {
        status: BAD_REQUEST,
        code: 'VALIDATION_FAILED',
        path: experiencePath(target.id),
      });
      expect(await snapshot()).toEqual(before);
    });

    it('둘 다 보내면 그 둘로 판정한다(저장된 값과 어긋나도 새 값끼리 맞으면 통과)', async () => {
      const target = await seedTarget();

      const response = await update(target.id, { startedOn: '2030-01-01', endedOn: '2030-06-01' });

      expect(response.status).toBe(OK);
      expect(response.body).toMatchObject({ startedOn: '2030-01-01', endedOn: '2030-06-01' });
    });

    it('같은 날은 허용한다(startedOn 만 저장된 endedOn 과 같은 날로)', async () => {
      const target = await seedTarget();

      const response = await update(target.id, { startedOn: '2023-01-10' });

      expect(response.status).toBe(OK);
      expect(response.body.startedOn).toBe('2023-01-10');
    });

    it('endedOn 이 null(Present)이면 startedOn 은 얼마든지 늦출 수 있다', async () => {
      const target = await insertExperience(h.prisma, { startedOn: '2020-01-01', endedOn: null });

      const response = await update(target.id, { startedOn: '2035-01-01' });

      expect(response.status).toBe(OK);
      expect(response.body.startedOn).toBe('2035-01-01');
    });

    it('없는 id 는 404 EXPERIENCE_NOT_FOUND 이고 표·이벤트는 그대로다', async () => {
      await seedTarget();
      const before = await snapshot();

      const response = await update(NOT_EXISTING_ID, { role: 'Ghost' });

      expectApiError(response, {
        status: NOT_FOUND,
        code: 'EXPERIENCE_NOT_FOUND',
        path: experiencePath(NOT_EXISTING_ID),
      });
      expect(await snapshot()).toEqual(before);
    });
  });

  describe('삭제 DELETE /:id (E4)', () => {
    it('204 이고 행이 지워지며 이벤트 1건이다, 남은 sortOrder 는 다시 매기지 않는다', async () => {
      const first = await insertExperience(h.prisma, { sortOrder: 0 });
      await insertExperience(h.prisma, { sortOrder: 1 });
      await insertExperience(h.prisma, { sortOrder: 2 });

      const response = await h.del(experiencePath(first.id));

      expect(response.status).toBe(NO_CONTENT);
      expect(await sortOrdersOf(h.prisma, 'experiences')).toEqual([1, 2]);
      expect(await eventsOf(h.prisma)).toEqual([EXPERIENCE_CHANGED_EVENT]);
    });

    it('없는 id 는 404 EXPERIENCE_NOT_FOUND 이고 표·이벤트는 그대로다', async () => {
      await insertExperience(h.prisma);
      const before = await snapshot();

      const response = await h.del(experiencePath(NOT_EXISTING_ID));

      expectApiError(response, {
        status: NOT_FOUND,
        code: 'EXPERIENCE_NOT_FOUND',
        path: experiencePath(NOT_EXISTING_ID),
      });
      expect(await snapshot()).toEqual(before);
    });
  });

  describe('순서 PATCH /order (O1)', () => {
    it('모든 id 를 한 번씩 보내면 0 부터 다시 매기고 새 목록을 준다(이벤트 1건)', async () => {
      const a = await insertExperience(h.prisma, { company: 'A', sortOrder: 4 });
      const b = await insertExperience(h.prisma, { company: 'B', sortOrder: 9 });
      const c = await insertExperience(h.prisma, { company: 'C', sortOrder: 9 });

      const response = await reorder([b.id, c.id, a.id]);

      expect(response.status).toBe(OK);
      expect(
        (response.body as AdminExperienceBody[]).map((item) => [item.id, item.sortOrder]),
      ).toEqual([
        [b.id, 0],
        [c.id, 1],
        [a.id, 2],
      ]);
      expect(await sortOrdersOf(h.prisma, 'experiences')).toEqual([0, 1, 2]);
      expect(await eventsOf(h.prisma)).toEqual([EXPERIENCE_CHANGED_EVENT]);
    });

    it.each([
      ['하나가 빠짐', (ids: number[]) => ids.slice(1)],
      ['없는 id 가 더해짐', (ids: number[]) => [...ids, NOT_EXISTING_ID]],
      ['하나를 없는 id 로 바꿈', (ids: number[]) => [...ids.slice(1), NOT_EXISTING_ID]],
    ])(
      '서버의 집합과 다르면(%s) 409 EXPERIENCE_ORDER_OUTDATED + 현재 관리자 목록이고 표·이벤트는 그대로다',
      async (_label, mutate) => {
        const a = await insertExperience(h.prisma, { company: 'A', sortOrder: 0 });
        const b = await insertExperience(h.prisma, { company: 'B', sortOrder: 1 });
        const before = await snapshot();

        const response = await reorder(mutate([a.id, b.id]));

        expectApiError(response, {
          status: CONFLICT,
          code: 'EXPERIENCE_ORDER_OUTDATED',
          path: EXPERIENCE_ORDER_PATH,
          extraKeys: ['items'],
        });
        expect((response.body.items as AdminExperienceBody[]).map((item) => item.id)).toEqual([
          a.id,
          b.id,
        ]);
        expect(Object.keys(response.body.items[0]).sort()).toEqual(ADMIN_EXPERIENCE_KEYS);
        expect(await snapshot()).toEqual(before);
      },
    );
  });

  describe('거부된 요청은 아무것도 바꾸지 않는다 (O5·O6)', () => {
    it('비로그인은 401, CSRF 헤더 없는 변경은 403 이고 표·이벤트는 그대로다', async () => {
      const target = await insertExperience(h.prisma);
      const before = await snapshot();
      const calls: Array<[string, string, object | undefined]> = [
        ['post', ADMIN_EXPERIENCES_PATH, VALID],
        ['patch', experiencePath(target.id), { role: 'X' }],
        ['delete', experiencePath(target.id), undefined],
        ['patch', EXPERIENCE_ORDER_PATH, { ids: [target.id] }],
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
        const patchExp = await update(id, { role: 'X' });
        const delExp = await h.del(experiencePath(id));
        const patchCategory = await h.patch(`${CATEGORIES_PATH}/${id}`, { name: 'X' });
        const delCategory = await h.del(`${CATEGORIES_PATH}/${id}`);

        expect(patchExp.status).toBeLessThan(SERVER_ERROR);
        expect(delExp.status).toBeLessThan(SERVER_ERROR);
        const rename = (code: unknown) =>
          typeof code === 'string' ? code.replace('CATEGORY', 'EXPERIENCE') : code;
        expect([patchExp.status, patchExp.body.code]).toEqual([
          patchCategory.status,
          rename(patchCategory.body.code),
        ]);
        expect([delExp.status, delExp.body.code]).toEqual([
          delCategory.status,
          rename(delCategory.body.code),
        ]);
      },
    );

    it.each(OUT_OF_RANGE_IDS)(
      'int4 경계·범위를 넘는 id(%s)는 수정·삭제 모두 500 이 아니라 404 EXPERIENCE_NOT_FOUND 다',
      async (id) => {
        const patched = await update(id, { role: 'X' });
        const deleted = await h.del(experiencePath(id));

        expectApiError(patched, {
          status: NOT_FOUND,
          code: 'EXPERIENCE_NOT_FOUND',
          path: experiencePath(id),
        });
        expectApiError(deleted, {
          status: NOT_FOUND,
          code: 'EXPERIENCE_NOT_FOUND',
          path: experiencePath(id),
        });
      },
    );

    it.each([2147483648, 9007199254740991, 1e21])(
      '순서 요청 ids 에 int4 범위를 넘는 정수(%s)가 섞여도 500 이 아니고 DB 는 그대로다',
      async (huge) => {
        const a = await insertExperience(h.prisma, { sortOrder: 0 });
        const b = await insertExperience(h.prisma, { sortOrder: 1 });
        const before = await snapshot();

        const response = await h.patch(EXPERIENCE_ORDER_PATH, { ids: [b.id, a.id, huge] });

        expect([400, 409]).toContain(response.status);
        expect(await snapshot()).toEqual(before);
      },
    );
  });
});
