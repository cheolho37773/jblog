import { createHarness, eventsOf, type Harness, NOT_EXISTING_ID } from './fixtures/admin-posts-app';
import { CSRF_HEADER } from './fixtures/auth-http';
import {
  expectApiError,
  insertProjectTechStack,
  insertTechStack,
  techStackPath,
} from './fixtures/portfolio';
import {
  ADMIN_PROJECT_ITEM_KEYS,
  ADMIN_PROJECT_KEYS,
  ADMIN_PROJECT_TECH_KEYS,
  ADMIN_PROJECTS_PATH,
  type AdminProjectBody,
  adminProjectPath,
  EXTERNAL_THUMBNAIL,
  insertProject,
  PROJECT_ORDER_PATH,
  projectState,
  SEEDED_UPDATED_AT,
  SLUG_MAX_LENGTH,
  storedLinks,
  storedProject,
} from './fixtures/projects';

// M4-03 동작 규약 2절(A1~A9·A11~A13): 관리자 프로젝트 조회·생성·수정·삭제 (백엔드 §4.4·§5.1-e). 실제 PostgreSQL.
// 순서·캐시 이벤트는 admin-projects-events.int-spec.ts, 미디어 사용처는 projects-media-usage.int-spec.ts 가 본다.

const OK = 200;
const CREATED = 201;
const NO_CONTENT = 204;
const BAD_REQUEST = 400;
const UNAUTHORIZED = 401;
const FORBIDDEN = 403;
const NOT_FOUND = 404;
const CONFLICT = 409;
const UNPROCESSABLE = 422;
const BASE = { title: 'Portfolio Project', summary: '한 줄 소개' };
const BAD_ID_SAMPLES = ['abc', '1.5', '-1'];
const OUT_OF_RANGE_IDS = ['2147483647', '2147483648', '99999999999999999999'];
const IMPOSSIBLE_STACK_IDS = [NOT_EXISTING_ID, 0, -1, 2147483648, 9007199254740991, 1e21];

describe('관리자 프로젝트 조회·생성·수정·삭제 (실제 PostgreSQL)', () => {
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

  const create = (body: Record<string, unknown>) => h.post(ADMIN_PROJECTS_PATH, body);
  const update = (id: number | string, body: Record<string, unknown>) =>
    h.patch(adminProjectPath(id), body);
  const state = () => projectState(h.prisma);

  async function createOk(body: Record<string, unknown>): Promise<AdminProjectBody> {
    const response = await create(body);
    expect({ status: response.status, body: response.body }).toMatchObject({ status: CREATED });
    return response.body as AdminProjectBody;
  }

  async function updateOk(id: number, body: Record<string, unknown>): Promise<AdminProjectBody> {
    const response = await update(id, body);
    expect({ status: response.status, body: response.body }).toMatchObject({ status: OK });
    return response.body as AdminProjectBody;
  }

  async function insertStackIds(count: number): Promise<number[]> {
    const ids: number[] = [];
    for (let index = 0; index < count; index += 1)
      ids.push((await insertProjectTechStack(h.prisma)).id);
    return ids;
  }

  const stackIdsOf = (body: AdminProjectBody) => body.techStacks.map((stack) => stack.id);

  describe('조회 GET', () => {
    it('목록: 빈 DB 면 200 [] 이다', async () => {
      const response = await h.get(ADMIN_PROJECTS_PATH);

      expect(response.status).toBe(OK);
      expect(response.body).toEqual([]);
    });

    it('목록: 비공개를 포함해 목록 필드만 sortOrder, id 순으로 준다', async () => {
      const last = await insertProject(h.prisma, { sortOrder: 2, isPublished: true });
      const first = await insertProject(h.prisma, { sortOrder: 0, contentMd: '원문' });
      const tieA = await insertProject(h.prisma, { sortOrder: 1 });
      const tieB = await insertProject(h.prisma, { sortOrder: 1 });

      const response = await h.get(ADMIN_PROJECTS_PATH);

      expect(response.status).toBe(OK);
      expect(response.body.map((item: { id: number }) => item.id)).toEqual([
        first.id,
        tieA.id,
        tieB.id,
        last.id,
      ]);
      for (const item of response.body) {
        expect(Object.keys(item).sort()).toEqual(ADMIN_PROJECT_ITEM_KEYS);
      }
      expect(response.body[0]).toEqual({
        id: first.id,
        slug: first.slug,
        title: first.title,
        summary: first.summary,
        thumbnailUrl: null,
        isPublished: false,
        isFeatured: false,
        sortOrder: 0,
        updatedAt: SEEDED_UPDATED_AT.toISOString(),
      });
    });

    it('상세: 비공개도 원문·전체 기술(id 포함, 고른 순서)까지 준다', async () => {
      const [a, b, c, d] = await insertStackIds(4);
      const project = await insertProject(h.prisma, {
        slug: 'detail',
        contentMd: '더미 원문',
        role: 'Backend',
        startedOn: '2024-01-01',
        endedOn: '2024-06-30',
        githubUrl: 'https://github.com/example/a',
        techStackIds: [d!, b!, a!, c!],
      });

      const response = await h.get(adminProjectPath(project.id));

      expect(response.status).toBe(OK);
      expect(Object.keys(response.body).sort()).toEqual(ADMIN_PROJECT_KEYS);
      expect(response.body).toMatchObject({
        id: project.id,
        slug: 'detail',
        contentMd: '더미 원문',
        role: 'Backend',
        startedOn: '2024-01-01',
        endedOn: '2024-06-30',
        githubUrl: 'https://github.com/example/a',
        demoUrl: null,
        isPublished: false,
      });
      expect(stackIdsOf(response.body)).toEqual([d, b, a, c]);
      expect(Object.keys(response.body.techStacks[0]).sort()).toEqual(ADMIN_PROJECT_TECH_KEYS);
    });
  });

  describe('생성 POST (A1·A2·A3)', () => {
    it('제목·요약만 보내면 201: 비공개·Featured 아님, 첫 항목은 sortOrder 0, 나머지는 null·[]', async () => {
      const response = await create(BASE);

      expect(response.status).toBe(CREATED);
      expect(Object.keys(response.body).sort()).toEqual(ADMIN_PROJECT_KEYS);
      expect(response.body).toMatchObject({
        ...BASE,
        slug: 'portfolio-project',
        isPublished: false,
        isFeatured: false,
        sortOrder: 0,
        contentMd: null,
        thumbnailUrl: null,
        role: null,
        startedOn: null,
        endedOn: null,
        githubUrl: null,
        demoUrl: null,
        techStacks: [],
      });
      expect(await storedProject(h.prisma, response.body.id)).toMatchObject({
        ...BASE,
        slug: 'portfolio-project',
        isPublished: false,
      });
    });

    it('모든 필드를 저장하고 기술 연결은 배열 순서대로 sort_order 0부터다', async () => {
      const [a, b, c] = await insertStackIds(3);
      const fields = {
        ...BASE,
        slug: 'my-project',
        contentMd: '## 개요',
        thumbnailUrl: EXTERNAL_THUMBNAIL,
        role: 'Backend',
        startedOn: '2024-02-29',
        endedOn: '2024-12-31',
        githubUrl: 'https://github.com/example/a',
        demoUrl: 'https://example.com',
        isFeatured: true,
        isPublished: true,
      };

      const body = await createOk({ ...fields, techStackIds: [c, a, b] });

      expect(body).toMatchObject(fields);
      expect(stackIdsOf(body)).toEqual([c, a, b]);
      expect(await storedLinks(h.prisma, body.id)).toEqual([
        [c, 0],
        [a, 1],
        [b, 2],
      ]);
      expect((await h.get(adminProjectPath(body.id))).body).toEqual(body);
    });

    it('새 프로젝트는 맨 뒤다(sortOrder = 최댓값 + 1)', async () => {
      await insertProject(h.prisma, { sortOrder: 5 });
      await insertProject(h.prisma, { sortOrder: 2 });

      expect((await createOk(BASE)).sortOrder).toBe(6);
    });

    it('contentMd 가 빈 문자열이면 null 로 저장한다(A8)', async () => {
      const body = await createOk({ ...BASE, contentMd: '' });

      expect(body.contentMd).toBeNull();
      expect((await storedProject(h.prisma, body.id)).contentMd).toBeNull();
    });

    describe('자동 slug (A2)', () => {
      const autoSlug = async (title: string) => (await createOk({ ...BASE, title })).slug;

      it('소문자·하이픈으로 만들고, 비공개 프로젝트의 slug 와 겹쳐도 -2·-3 을 붙인다', async () => {
        await insertProject(h.prisma, { slug: 'node-js-app', isPublished: false });

        expect(await autoSlug('Node.js & App!!')).toBe('node-js-app-2');
        expect(await autoSlug('node js app')).toBe('node-js-app-3');
      });

      it('영문·숫자가 없는 제목이면 project-<id> 다', async () => {
        const body = await createOk({ ...BASE, title: '한글 프로젝트' });

        expect(body.slug).toBe(`project-${body.id}`);
      });

      it('project-<id> 도 이미 쓰였으면 -2 를 붙인다', async () => {
        const existing = await insertProject(h.prisma);
        const nextId = existing.id + 1;
        await h.prisma.project.update({
          where: { id: existing.id },
          data: { slug: `project-${nextId}` },
        });

        const body = await createOk({ ...BASE, title: '한글' });

        expect(body.id).toBe(nextId);
        expect(body.slug).toBe(`project-${nextId}-2`);
      });

      it('제목이 200자여도 100자로 자르고, 겹치면 접미사를 포함해 100자다', async () => {
        const title = 'a'.repeat(200);

        const slugs = [await autoSlug(title), await autoSlug(title), await autoSlug(title)];

        expect(slugs).toEqual([
          'a'.repeat(SLUG_MAX_LENGTH),
          `${'a'.repeat(SLUG_MAX_LENGTH - 2)}-2`,
          `${'a'.repeat(SLUG_MAX_LENGTH - 2)}-3`,
        ]);
      });

      it('접미사가 두 자리(-10)가 되면 앞부분을 한 글자 더 자른다', async () => {
        const base = 'a'.repeat(SLUG_MAX_LENGTH);
        await insertProject(h.prisma, { slug: base });
        for (let suffix = 2; suffix <= 9; suffix += 1) {
          await insertProject(h.prisma, { slug: `${base.slice(0, -2)}-${suffix}` });
        }

        expect(await autoSlug(base)).toBe(`${base.slice(0, -3)}-10`);
      });

      it('자른 끝이 하이픈이면 뺀다', async () => {
        const title = `${'a'.repeat(SLUG_MAX_LENGTH - 1)} ${'b'.repeat(50)}`;

        expect(await autoSlug(title)).toBe('a'.repeat(SLUG_MAX_LENGTH - 1));
      });

      it('접미사 자리를 내느라 자른 끝이 하이픈이어도 뺀다(하이픈이 겹치지 않는다)', async () => {
        const head = 'a'.repeat(SLUG_MAX_LENGTH - 3);
        const title = `${head} ${'b'.repeat(50)}`;

        expect(await autoSlug(title)).toBe(`${head}-bb`);
        expect(await autoSlug(title)).toBe(`${head}-2`);
      });
    });
  });

  describe('수정 PATCH /:id (A3·A4·A8·A9)', () => {
    async function insertFull(overrides: Parameters<typeof insertProject>[1] = {}) {
      const techStackIds = await insertStackIds(3);
      const project = await insertProject(h.prisma, {
        slug: 'full',
        title: '원래 제목',
        summary: '원래 요약',
        contentMd: '원래 본문',
        thumbnailUrl: EXTERNAL_THUMBNAIL,
        role: 'Backend',
        startedOn: '2024-01-01',
        endedOn: '2024-12-31',
        githubUrl: 'https://github.com/example/a',
        demoUrl: 'https://example.com',
        isFeatured: true,
        isPublished: true,
        sortOrder: 3,
        techStackIds,
        ...overrides,
      });
      return { project, techStackIds };
    }

    it('보낸 필드만 바꾸고 나머지(slug·기술·순서 포함)는 그대로 두며 updatedAt 을 갱신한다', async () => {
      const { project, techStackIds } = await insertFull();
      const before = (await h.get(adminProjectPath(project.id))).body as AdminProjectBody;

      const body = await updateOk(project.id, { title: 'Brand New Title' });

      expect(body).toEqual({ ...before, title: 'Brand New Title', updatedAt: body.updatedAt });
      expect(body.slug).toBe('full');
      expect(stackIdsOf(body)).toEqual(techStackIds);
      expect(new Date(body.updatedAt).getTime()).toBeGreaterThan(SEEDED_UPDATED_AT.getTime());
    });

    it('비울 수 있는 필드는 null 로 비운다', async () => {
      const { project } = await insertFull({ isPublished: false });
      const cleared = {
        contentMd: null,
        thumbnailUrl: null,
        role: null,
        startedOn: null,
        endedOn: null,
        githubUrl: null,
        demoUrl: null,
      };

      const body = await updateOk(project.id, cleared);

      expect(body).toMatchObject({ ...cleared, title: '원래 제목' });
      expect(await storedProject(h.prisma, project.id)).toMatchObject(cleared);
    });

    it('contentMd 를 빈 문자열로 보내면 null 로 저장한다', async () => {
      const { project } = await insertFull();

      expect((await updateOk(project.id, { contentMd: '' })).contentMd).toBeNull();
      expect((await storedProject(h.prisma, project.id)).contentMd).toBeNull();
    });

    it('techStackIds 는 연결 전체를 그 배열 순서로 바꾸고, [] 는 모두 해제한다(A7)', async () => {
      const { project, techStackIds } = await insertFull();
      const [a, , c] = techStackIds;
      const added = (await insertProjectTechStack(h.prisma)).id;

      const replaced = await updateOk(project.id, { techStackIds: [added, c, a] });
      const linksAfterReplace = await storedLinks(h.prisma, project.id);
      const emptied = await updateOk(project.id, { techStackIds: [] });

      expect(stackIdsOf(replaced)).toEqual([added, c, a]);
      expect(linksAfterReplace).toEqual([
        [added, 0],
        [c, 1],
        [a, 2],
      ]);
      expect(emptied.techStacks).toEqual([]);
      expect(await storedLinks(h.prisma, project.id)).toEqual([]);
    });

    it('기술 순서만 바꿔도 변경이다: 순서가 저장되고 updatedAt 을 갱신한다', async () => {
      const { project, techStackIds } = await insertFull();
      const reversed = [...techStackIds].reverse();

      const body = await updateOk(project.id, { techStackIds: reversed });

      expect(stackIdsOf(body)).toEqual(reversed);
      expect(new Date(body.updatedAt).getTime()).toBeGreaterThan(SEEDED_UPDATED_AT.getTime());
    });

    it.each([
      ['빈 본문 {}', () => ({})],
      ['같은 title', () => ({ title: '원래 제목' })],
      ['같은 slug', () => ({ slug: 'full' })],
      ['같은 기술·같은 순서', (ids: number[]) => ({ techStackIds: ids })],
      [
        '모든 필드가 같은 값',
        (ids: number[]) => ({
          title: '원래 제목',
          summary: '원래 요약',
          slug: 'full',
          contentMd: '원래 본문',
          thumbnailUrl: EXTERNAL_THUMBNAIL,
          role: 'Backend',
          startedOn: '2024-01-01',
          endedOn: '2024-12-31',
          githubUrl: 'https://github.com/example/a',
          demoUrl: 'https://example.com',
          isFeatured: true,
          isPublished: true,
          techStackIds: ids,
        }),
      ],
    ])(
      '값이 그대로인 수정(%s)은 200 현재 값이고 updatedAt·이벤트가 그대로다(A9)',
      async (_label, bodyWith) => {
        const { project, techStackIds } = await insertFull();
        const before = await state();
        const current = (await h.get(adminProjectPath(project.id))).body;

        const body = await updateOk(project.id, bodyWith(techStackIds));

        expect(body).toEqual(current);
        expect(await state()).toEqual(before);
      },
    );

    it('이미 비어 있는 본문을 빈 문자열·null 로 보내도 같은 값이다', async () => {
      const project = await insertProject(h.prisma, { contentMd: null });
      const before = await state();

      await updateOk(project.id, { contentMd: '' });
      await updateOk(project.id, { contentMd: null, techStackIds: [] });

      expect(await state()).toEqual(before);
    });

    it('slug 를 바꾸면 이전 slug 는 예약되지 않아 다른 프로젝트가 바로 쓸 수 있다(A3)', async () => {
      const { project } = await insertFull();
      const other = await insertProject(h.prisma, { slug: 'other' });

      expect((await updateOk(project.id, { slug: 'renamed' })).slug).toBe('renamed');
      expect((await updateOk(other.id, { slug: 'full' })).slug).toBe('full');
      expect((await createOk({ ...BASE, slug: 'other' })).slug).toBe('other');
    });
  });

  describe('썸네일과 공개 (A5)', () => {
    const expectThumbnailRequired = (response: Awaited<ReturnType<typeof create>>, path: string) =>
      expectApiError(response, { status: UNPROCESSABLE, code: 'THUMBNAIL_REQUIRED', path });

    it.each([
      ['썸네일 생략', { ...BASE, isPublished: true }],
      ['썸네일 null', { ...BASE, isPublished: true, thumbnailUrl: null }],
    ])('공개로 생성하는데 %s → 422 이고 DB 는 그대로다', async (_label, body) => {
      const before = await state();

      const response = await create(body);

      expectThumbnailRequired(response, ADMIN_PROJECTS_PATH);
      expect(await state()).toEqual(before);
    });

    it.each([
      ['썸네일 없는 프로젝트의 공개 전환', { isPublished: false }, { isPublished: true }],
      ['공개 중 썸네일 비우기', { isPublished: true }, { thumbnailUrl: null }],
      [
        '공개 전환과 썸네일 비우기를 한 번에',
        { isPublished: false, thumbnailUrl: EXTERNAL_THUMBNAIL },
        { isPublished: true, thumbnailUrl: null },
      ],
    ])('%s → 422 이고 함께 보낸 다른 변경도 저장되지 않는다', async (_label, seed, body) => {
      const [stack] = await insertStackIds(1);
      const project = await insertProject(h.prisma, seed);
      const before = await state();

      const response = await update(project.id, { ...body, title: '바뀜', techStackIds: [stack] });

      expectThumbnailRequired(response, adminProjectPath(project.id));
      expect(await state()).toEqual(before);
    });

    it.each([
      [
        '한 요청에서 썸네일을 넣고 공개',
        { isPublished: false },
        { isPublished: true, thumbnailUrl: EXTERNAL_THUMBNAIL },
      ],
      [
        '비공개로 바꾸며 썸네일 비우기',
        { isPublished: true },
        { isPublished: false, thumbnailUrl: null },
      ],
      [
        '썸네일이 이미 있는 프로젝트의 공개 전환',
        { thumbnailUrl: EXTERNAL_THUMBNAIL },
        { isPublished: true },
      ],
      ['비공개인 채로 썸네일 비우기', { thumbnailUrl: EXTERNAL_THUMBNAIL }, { thumbnailUrl: null }],
    ])('%s는 된다', async (_label, seed, body) => {
      const project = await insertProject(h.prisma, seed);

      expect(await updateOk(project.id, body)).toMatchObject(body);
    });
  });

  describe('날짜 (A6)', () => {
    const DATES = { startedOn: '2024-03-01', endedOn: '2024-06-30' };

    it.each([
      ['endedOn 만 시작보다 앞으로', { endedOn: '2024-02-29' }],
      ['startedOn 만 종료보다 뒤로', { startedOn: '2024-07-01' }],
      ['둘 다 보내며 역전', { startedOn: '2025-02-01', endedOn: '2025-01-31' }],
    ])(
      '저장될 최종 값이 역전되면(%s) 400 VALIDATION_FAILED 이고 그대로다',
      async (_label, body) => {
        const project = await insertProject(h.prisma, DATES);
        const before = await state();

        const response = await update(project.id, { ...body, title: '바뀜' });

        expectApiError(response, {
          status: BAD_REQUEST,
          code: 'VALIDATION_FAILED',
          path: adminProjectPath(project.id),
        });
        expect(await state()).toEqual(before);
      },
    );

    it.each([
      ['같은 날', { startedOn: '2024-06-30' }],
      ['시작을 비우고 종료를 앞당김', { startedOn: null, endedOn: '2020-01-01' }],
      ['종료를 비우고 시작을 늦춤', { startedOn: '2030-01-01', endedOn: null }],
      ['둘 다 새 범위로', { startedOn: '2025-01-01', endedOn: '2025-02-01' }],
    ])('%s은 된다', async (_label, body) => {
      const project = await insertProject(h.prisma, DATES);

      expect(await updateOk(project.id, body)).toMatchObject({ ...DATES, ...body });
    });

    it.each([
      { startedOn: '2024-01-01', endedOn: '2024-01-01' },
      { startedOn: null, endedOn: '2024-01-01' },
      { startedOn: '2024-01-01', endedOn: null },
    ])('생성: %o 은 된다', async (dates) => {
      expect(await createOk({ ...BASE, ...dates })).toMatchObject(dates);
    });
  });

  describe('거부된 요청은 아무것도 바꾸지 않는다 (A3·A7·A12·A13)', () => {
    it.each([true, false])(
      '직접 적은 slug 가 다른 프로젝트(공개 %s)와 겹치면 생성·수정 모두 409 PROJECT_SLUG_TAKEN',
      async (isPublished) => {
        await insertProject(h.prisma, { slug: 'taken', isPublished });
        const target = await insertProject(h.prisma, { slug: 'target' });
        const before = await state();

        const created = await create({ ...BASE, slug: 'taken' });
        const updated = await update(target.id, { slug: 'taken', title: '바뀜' });

        const expected = { status: CONFLICT, code: 'PROJECT_SLUG_TAKEN' };
        expectApiError(created, { ...expected, path: ADMIN_PROJECTS_PATH });
        expectApiError(updated, { ...expected, path: adminProjectPath(target.id) });
        expect(await state()).toEqual(before);
      },
    );

    it.each(IMPOSSIBLE_STACK_IDS)(
      '없는 기술스택 id(%s)가 섞이면 생성·수정 모두 400 VALIDATION_FAILED(500 아님)',
      async (missingId) => {
        const [existing, linked] = await insertStackIds(2);
        const target = await insertProject(h.prisma, { techStackIds: [linked!] });
        const before = await state();

        const created = await create({ ...BASE, techStackIds: [existing, missingId] });
        const updated = await update(target.id, {
          title: '바뀜',
          techStackIds: [existing, missingId],
        });

        const expected = { status: BAD_REQUEST, code: 'VALIDATION_FAILED' };
        expectApiError(created, { ...expected, path: ADMIN_PROJECTS_PATH });
        expectApiError(updated, { ...expected, path: adminProjectPath(target.id) });
        expect(await state()).toEqual(before);
      },
    );

    it('About 목록의 기술스택 id 가 섞이면 없는 기술과 같은 400 VALIDATION_FAILED 이고 프로젝트·연결·이벤트는 그대로다(M4-09b 규약 5)', async () => {
      const [mine] = await insertStackIds(1);
      const aboutOnly = (await insertTechStack(h.prisma, { name: 'About only' })).id;
      const target = await insertProject(h.prisma, { techStackIds: [mine!] });
      const before = await state();

      const created = await create({ ...BASE, techStackIds: [mine, aboutOnly] });
      const updated = await update(target.id, { title: '바뀜', techStackIds: [aboutOnly] });
      const onlyAbout = await create({ ...BASE, techStackIds: [aboutOnly] });

      const expected = { status: BAD_REQUEST, code: 'VALIDATION_FAILED' };
      expectApiError(created, { ...expected, path: ADMIN_PROJECTS_PATH });
      expectApiError(updated, { ...expected, path: adminProjectPath(target.id) });
      expectApiError(onlyAbout, { ...expected, path: ADMIN_PROJECTS_PATH });
      expect(updated.body.message).toBe(created.body.message);
      expect(await state()).toEqual(before);
      expect(await eventsOf(h.prisma)).toEqual([]);
    });

    it('프로젝트 목록의 기술스택만 연결하면 생성·수정이 성공한다(M4-09b 규약 5)', async () => {
      const ids = await insertStackIds(2);
      await insertTechStack(h.prisma, { name: 'About only' });

      const created = await createOk({ ...BASE, techStackIds: ids });
      const updated = await updateOk(created.id, { techStackIds: [...ids].reverse() });

      expect(stackIdsOf(created)).toEqual(ids);
      expect(stackIdsOf(updated)).toEqual([...ids].reverse());
    });

    it.each([String(NOT_EXISTING_ID), ...OUT_OF_RANGE_IDS])(
      '없는 id(%s)는 상세·수정·삭제 모두 404 PROJECT_NOT_FOUND',
      async (id) => {
        await insertProject(h.prisma);
        const before = await state();

        const responses = [
          await h.get(adminProjectPath(id)),
          await update(id, { title: 'Ghost' }),
          await h.del(adminProjectPath(id)),
        ];

        for (const response of responses) {
          expectApiError(response, {
            status: NOT_FOUND,
            code: 'PROJECT_NOT_FOUND',
            path: adminProjectPath(id),
          });
        }
        expect(await state()).toEqual(before);
      },
    );

    it.each(BAD_ID_SAMPLES)('숫자가 아닌 id(%s)는 기술스택 API 와 같은 응답이다', async (id) => {
      const reference = await h.patch(techStackPath(id), { name: 'X' });
      expect(reference.status).toBe(BAD_REQUEST);

      const responses = [
        await h.get(adminProjectPath(id)),
        await update(id, { title: 'X' }),
        await h.del(adminProjectPath(id)),
      ];

      for (const response of responses) {
        expect([response.status, response.body.code]).toEqual([
          reference.status,
          reference.body.code,
        ]);
      }
    });

    it('비로그인은 401(조회 포함), CSRF 헤더 없는 변경은 403 이고 DB·이벤트는 그대로다', async () => {
      const target = await insertProject(h.prisma, { isPublished: true });
      const before = await state();
      const path = adminProjectPath(target.id);

      for (const url of [ADMIN_PROJECTS_PATH, path]) {
        const response = await h.anonymous().get(url);
        expectApiError(response, { status: UNAUTHORIZED, code: 'UNAUTHORIZED', path: url });
      }
      const mutations: ['post' | 'patch' | 'delete', string, object][] = [
        ['post', ADMIN_PROJECTS_PATH, BASE],
        ['patch', path, { title: 'X' }],
        ['delete', path, {}],
        ['patch', PROJECT_ORDER_PATH, { ids: [target.id] }],
      ];
      for (const [method, url, body] of mutations) {
        const unauthorized = await h.anonymous()[method](url).set(CSRF_HEADER, 'jblog').send(body);
        expectApiError(unauthorized, { status: UNAUTHORIZED, code: 'UNAUTHORIZED', path: url });

        const noCsrf = await h
          .anonymous()
          [method](url)
          .set('Cookie', `jb_at=${h.admin.access}`)
          .send(body);
        expectApiError(noCsrf, { status: FORBIDDEN, code: 'CSRF_REQUIRED', path: url });
      }
      expect(await state()).toEqual(before);
    });
  });

  describe('삭제 DELETE /:id (A11)', () => {
    it('204 이고 기술 연결도 지워지며, 기술스택과 다른 프로젝트·그 순서는 그대로다', async () => {
      const [a, b] = await insertStackIds(2);
      const target = await insertProject(h.prisma, { sortOrder: 0, techStackIds: [a!, b!] });
      const other = await insertProject(h.prisma, { sortOrder: 1, techStackIds: [b!] });

      const response = await h.del(adminProjectPath(target.id));

      expect(response.status).toBe(NO_CONTENT);
      const after = await state();
      expect(after.projects).toEqual([other]);
      expect(after.links.map((link) => link.projectId)).toEqual([other.id]);
      expect(await h.prisma.techStack.count()).toBe(2);
      expect(await eventsOf(h.prisma)).toHaveLength(1);
    });

    it('지운 프로젝트의 slug 는 바로 다시 쓸 수 있다', async () => {
      const target = await insertProject(h.prisma, { slug: 'reuse' });
      await h.del(adminProjectPath(target.id));

      expect((await createOk({ ...BASE, slug: 'reuse' })).slug).toBe('reuse');
    });
  });
});
