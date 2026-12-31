import {
  createHarness,
  eventsOf,
  type Harness,
  NOT_EXISTING_ID,
  withFailingInserts,
} from './fixtures/admin-posts-app';
import { expectApiError, insertProjectTechStack } from './fixtures/portfolio';
import {
  ADMIN_PROJECT_ITEM_KEYS,
  ADMIN_PROJECTS_PATH,
  type AdminProjectItemBody,
  adminProjectPath,
  EXTERNAL_THUMBNAIL,
  insertProject,
  PROJECT_ORDER_PATH,
  projectEvent,
  projectSortOrders,
  projectState,
} from './fixtures/projects';

// M4-03 동작 규약 A10(순서)·3절(캐시 이벤트, 백엔드 §5.7-③). 실제 PostgreSQL.
// 이벤트는 revalidate_events(outbox) 행으로 확인한다. 요청당 최대 1건, 변경과 같은 트랜잭션이다.

const OK = 200;
const CREATED = 201;
const NO_CONTENT = 204;
const CONFLICT = 409;
const SERVER_ERROR = 500;
const BASE = { title: 'Portfolio Project', summary: '한 줄 소개' };
const SLUG = 'target';

describe('관리자 프로젝트 순서와 캐시 이벤트 (실제 PostgreSQL)', () => {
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

  const events = () => eventsOf(h.prisma);
  const state = () => projectState(h.prisma);
  const reorder = (ids: number[]) => h.patch(PROJECT_ORDER_PATH, { ids });

  describe('캐시 이벤트', () => {
    it('비공개로 생성하면 이벤트가 없다', async () => {
      const response = await h.post(ADMIN_PROJECTS_PATH, { ...BASE, isFeatured: true });

      expect(response.status).toBe(CREATED);
      expect(await events()).toEqual([]);
    });

    it('공개로 생성하면 projects·project:<slug> 1건이다(기술 연결을 함께 만들어도)', async () => {
      const stack = await insertProjectTechStack(h.prisma);

      const response = await h.post(ADMIN_PROJECTS_PATH, {
        ...BASE,
        thumbnailUrl: EXTERNAL_THUMBNAIL,
        isPublished: true,
        techStackIds: [stack.id],
      });

      expect(response.status).toBe(CREATED);
      expect(await events()).toEqual([projectEvent('portfolio-project')]);
    });

    it.each([
      ['공개 프로젝트의 제목', true, { title: '바뀜' }],
      ['비공개 프로젝트의 제목', false, { title: '바뀜' }],
      [
        '여러 필드',
        true,
        { title: '바뀜', summary: '바뀐 요약', contentMd: '바뀐 본문', isFeatured: true },
      ],
      ['비공개 → 공개 전환', false, { isPublished: true }],
      ['공개 → 비공개 전환', true, { isPublished: false }],
    ])('수정(%s)은 projects·project:<slug> 1건이다', async (_label, isPublished, body) => {
      const project = await insertProject(h.prisma, {
        slug: SLUG,
        isPublished,
        thumbnailUrl: EXTERNAL_THUMBNAIL,
      });

      const response = await h.patch(adminProjectPath(project.id), body);

      expect(response.status).toBe(OK);
      expect(await events()).toEqual([projectEvent(SLUG)]);
    });

    it.each([
      ['추가', (a: number, b: number, c: number) => [a, b, c]],
      ['순서만 교체', (a: number, b: number) => [b, a]],
      ['모두 해제', () => []],
    ])('기술 연결만 바꿔도(%s) 1건이다', async (_label, idsWith) => {
      const a = (await insertProjectTechStack(h.prisma)).id;
      const b = (await insertProjectTechStack(h.prisma)).id;
      const c = (await insertProjectTechStack(h.prisma)).id;
      const project = await insertProject(h.prisma, { slug: SLUG, techStackIds: [a, b] });

      const response = await h.patch(adminProjectPath(project.id), {
        techStackIds: idsWith(a, b, c),
      });

      expect(response.status).toBe(OK);
      expect(await events()).toEqual([projectEvent(SLUG)]);
    });

    it.each([
      ['slug 만', { slug: 'renamed' }],
      ['slug 와 제목을 함께', { slug: 'renamed', title: '바뀜' }],
    ])('slug 변경(%s)은 projects 와 이전·새 slug 태그를 담은 1건이다', async (_label, body) => {
      const project = await insertProject(h.prisma, { slug: SLUG, isPublished: true });

      const response = await h.patch(adminProjectPath(project.id), body);

      expect(response.status).toBe(OK);
      expect(await events()).toEqual([projectEvent(SLUG, 'renamed')]);
    });

    it.each([true, false])(
      '삭제(공개 %s)는 projects·project:<slug> 1건이다',
      async (isPublished) => {
        const project = await insertProject(h.prisma, { slug: SLUG, isPublished });

        const response = await h.del(adminProjectPath(project.id));

        expect(response.status).toBe(NO_CONTENT);
        expect(await events()).toEqual([projectEvent(SLUG)]);
      },
    );

    it('순서 변경은 projects 태그만 담은 1건이다', async () => {
      const a = await insertProject(h.prisma, { sortOrder: 0, isPublished: true });
      const b = await insertProject(h.prisma, { sortOrder: 1 });

      const response = await reorder([b.id, a.id]);

      expect(response.status).toBe(OK);
      expect(await events()).toEqual([projectEvent()]);
    });

    it('지금과 같은 순서를 보내도 기술스택과 같게 200 이고 이벤트 1건이다', async () => {
      const a = await insertProject(h.prisma, { sortOrder: 0 });
      const b = await insertProject(h.prisma, { sortOrder: 1 });
      const { projects } = await state();

      const response = await reorder([a.id, b.id]);

      expect(response.status).toBe(OK);
      expect((await state()).projects).toEqual(projects);
      expect(await events()).toEqual([projectEvent()]);
    });

    it('이벤트 기록이 실패하면 생성·수정·순서·삭제 모두 저장되지 않는다(같은 트랜잭션)', async () => {
      const [oldStack, newStack] = [
        await insertProjectTechStack(h.prisma),
        await insertProjectTechStack(h.prisma),
      ];
      const a = await insertProject(h.prisma, {
        sortOrder: 0,
        isPublished: true,
        techStackIds: [oldStack.id],
      });
      const b = await insertProject(h.prisma, { sortOrder: 1 });
      const before = await state();
      const requests = [
        () =>
          h.post(ADMIN_PROJECTS_PATH, {
            ...BASE,
            thumbnailUrl: EXTERNAL_THUMBNAIL,
            isPublished: true,
          }),
        () => h.patch(adminProjectPath(a.id), { title: '바뀜', techStackIds: [newStack.id] }),
        () => reorder([b.id, a.id]),
        () => h.del(adminProjectPath(a.id)),
      ];

      for (const send of requests) {
        const response = await withFailingInserts(h.prisma, 'revalidate_events', send);
        // 정확히 500 이어야 한다. 501(미구현)은 롤백이 아니라 아무것도 하지 않은 것이다.
        expect(response.status).toBe(SERVER_ERROR);
      }
      expect(await state()).toEqual(before);
    });
  });

  describe('순서 PATCH /order (A10)', () => {
    it('모든 id 를 한 번씩 보내면 0부터 다시 매긴 새 목록을 주고 updatedAt 은 그대로다', async () => {
      const a = await insertProject(h.prisma, { sortOrder: 4, isPublished: true });
      const b = await insertProject(h.prisma, { sortOrder: 9 });
      const c = await insertProject(h.prisma, { sortOrder: 9 });

      const response = await reorder([c.id, a.id, b.id]);

      expect(response.status).toBe(OK);
      const items = response.body as AdminProjectItemBody[];
      expect(Object.keys(items[0]!).sort()).toEqual(ADMIN_PROJECT_ITEM_KEYS);
      expect(items.map((item) => [item.id, item.sortOrder])).toEqual([
        [c.id, 0],
        [a.id, 1],
        [b.id, 2],
      ]);
      expect((await h.get(ADMIN_PROJECTS_PATH)).body).toEqual(items);
      expect((await state()).projects).toEqual([
        { ...a, sortOrder: 1 },
        { ...b, sortOrder: 2 },
        { ...c, sortOrder: 0 },
      ]);
    });

    it.each([
      ['하나가 빠짐', (ids: number[]) => ids.slice(1)],
      ['없는 id 가 더해짐', (ids: number[]) => [...ids, NOT_EXISTING_ID]],
      ['하나를 없는 id 로 바꿈', (ids: number[]) => [...ids.slice(1), NOT_EXISTING_ID]],
    ])(
      '서버의 집합과 다르면(%s) 409 PROJECT_ORDER_OUTDATED + 현재 목록(items)이고 DB·이벤트는 그대로다',
      async (_label, mutate) => {
        const a = await insertProject(h.prisma, { sortOrder: 0 });
        const b = await insertProject(h.prisma, { sortOrder: 1, isPublished: true });
        const before = await state();

        const response = await reorder(mutate([b.id, a.id]));

        expectApiError(response, {
          status: CONFLICT,
          code: 'PROJECT_ORDER_OUTDATED',
          path: PROJECT_ORDER_PATH,
          extraKeys: ['items'],
        });
        expect(response.body.items).toEqual((await h.get(ADMIN_PROJECTS_PATH)).body);
        expect(response.body.items.map((item: { id: number }) => item.id)).toEqual([a.id, b.id]);
        expect(await state()).toEqual(before);
      },
    );

    it.each([2147483648, 9007199254740991, 1e21])(
      'ids 에 int4 범위를 넘는 정수(%s)가 섞여도 500 이 아니고 DB 는 그대로다',
      async (huge) => {
        const a = await insertProject(h.prisma, { sortOrder: 0 });
        const b = await insertProject(h.prisma, { sortOrder: 1 });
        const before = await state();

        const response = await reorder([b.id, a.id, huge]);

        expect([400, CONFLICT]).toContain(response.status);
        expect(await state()).toEqual(before);
        expect(await projectSortOrders(h.prisma)).toEqual([0, 1]);
      },
    );
  });
});
