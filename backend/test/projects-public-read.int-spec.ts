import { CACHE_CONTROL_NO_STORE, CACHE_CONTROL_PUBLIC } from '../src/common/http/cache-control';
import { createHarness, type Harness } from './fixtures/admin-posts-app';
import { INTERNAL_KEY_HEADER_NAME, TEST_INTERNAL_KEY } from './fixtures/internal-key';
import { expectApiError, insertProjectTechStack, insertTechStack } from './fixtures/portfolio';
import {
  adminProjectPath,
  EXTERNAL_THUMBNAIL,
  insertProject,
  INTERNAL_PROJECT_KEYS,
  internalProjectPath,
  PROJECT_DETAIL_KEYS,
  PROJECT_SUMMARY_KEYS,
  PROJECT_TECH_KEYS,
  PROJECTS_PATH,
  publicProjectPath,
  SEEDED_UPDATED_AT,
} from './fixtures/projects';

// M4-03 동작 규약 1절(P1~P4·P6): 공개·내부 프로젝트 조회 (백엔드 §4.2·§4.5·§5.1-e). 실제 PostgreSQL.
// 한 시점 읽기(P5)는 projects-snapshot.int-spec.ts 가 본다.

const OK = 200;
const NOT_FOUND = 404;
const CACHE_CONTROL_INTERNAL = 'private, no-store';
const HIDDEN_KEYS = ['contentMd', 'id', 'isPublished', 'sortOrder'];

describe('공개·내부 프로젝트 조회 (실제 PostgreSQL)', () => {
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

  const get = (path: string) => h.anonymous().get(path);
  const getInternal = (slug: string) =>
    get(internalProjectPath(slug)).set(INTERNAL_KEY_HEADER_NAME, TEST_INTERNAL_KEY);
  const slugsOf = (body: { slug: string }[]) => body.map((item) => item.slug);

  /** 이름 순서대로 기술스택을 만들고 id 를 돌려준다(slug 는 이름의 소문자). */
  async function insertStacks(...names: string[]): Promise<number[]> {
    const ids: number[] = [];
    for (const name of names) {
      const slug = name.toLowerCase();
      ids.push((await insertProjectTechStack(h.prisma, { name, slug, iconKey: slug })).id);
    }
    return ids;
  }

  describe('목록 GET /api/projects', () => {
    it('0개면 200 [] + CACHE_CONTROL_PUBLIC 이다', async () => {
      const response = await get(PROJECTS_PATH);

      expect(response.status).toBe(OK);
      expect(response.body).toEqual([]);
      expect(response.headers['cache-control']).toBe(CACHE_CONTROL_PUBLIC);
    });

    it('비공개 프로젝트만 있으면 [] 이다', async () => {
      await insertProject(h.prisma, { thumbnailUrl: EXTERNAL_THUMBNAIL, isFeatured: true });

      const response = await get(PROJECTS_PATH);

      expect(response.status).toBe(OK);
      expect(response.body).toEqual([]);
    });

    it('공개 프로젝트만 카드 필드로 주고 contentMd·id·isPublished·sortOrder 는 없다', async () => {
      const [go] = await insertStacks('Go');
      await insertProject(h.prisma, {
        slug: 'full',
        title: '전체 필드',
        summary: '한 줄',
        contentMd: '비밀 아닌 더미 원문',
        role: 'Backend',
        startedOn: '2024-02-29',
        endedOn: '2024-12-31',
        githubUrl: 'https://github.com/example/full',
        isFeatured: true,
        isPublished: true,
        sortOrder: 0,
        techStackIds: [go!],
      });
      await insertProject(h.prisma, { slug: 'minimal', isPublished: true, sortOrder: 1 });
      await insertProject(h.prisma, { slug: 'hidden', isPublished: false, sortOrder: 2 });

      const response = await get(PROJECTS_PATH);

      expect(response.status).toBe(OK);
      expect(slugsOf(response.body)).toEqual(['full', 'minimal']);
      expect(response.body[0]).toEqual({
        slug: 'full',
        title: '전체 필드',
        summary: '한 줄',
        thumbnailUrl: EXTERNAL_THUMBNAIL,
        role: 'Backend',
        startedOn: '2024-02-29',
        endedOn: '2024-12-31',
        isFeatured: true,
        techStacks: [{ name: 'Go', slug: 'go', iconKey: 'go' }],
      });
      expect(response.body[1]).toMatchObject({
        role: null,
        startedOn: null,
        endedOn: null,
        isFeatured: false,
        techStacks: [],
      });
      for (const item of response.body) {
        expect(Object.keys(item).sort()).toEqual(PROJECT_SUMMARY_KEYS);
      }
    });

    it('sortOrder, id 순이다(같은 sortOrder 는 id 순)', async () => {
      await insertProject(h.prisma, { slug: 'c', isPublished: true, sortOrder: 2 });
      await insertProject(h.prisma, { slug: 'a', isPublished: true, sortOrder: 0 });
      await insertProject(h.prisma, { slug: 'b1', isPublished: true, sortOrder: 1 });
      await insertProject(h.prisma, { slug: 'b2', isPublished: true, sortOrder: 1 });

      const response = await get(PROJECTS_PATH);

      expect(response.status).toBe(OK);
      expect(slugsOf(response.body)).toEqual(['a', 'b1', 'b2', 'c']);
    });

    it('기술은 프로젝트마다 고른 순서로 앞 3개만 준다(기술스택 자체의 순서·id 와 무관)', async () => {
      const [a, b, c, d] = await insertStacks('A', 'B', 'C', 'D');
      await insertProject(h.prisma, {
        slug: 'four',
        isPublished: true,
        sortOrder: 0,
        techStackIds: [d!, b!, a!, c!],
      });
      await insertProject(h.prisma, {
        slug: 'two',
        isPublished: true,
        sortOrder: 1,
        techStackIds: [c!, a!],
      });

      const response = await get(PROJECTS_PATH);

      expect(response.status).toBe(OK);
      const [four, two] = response.body as { techStacks: { slug: string }[] }[];
      expect(slugsOf(four!.techStacks)).toEqual(['d', 'b', 'a']);
      expect(slugsOf(two!.techStacks)).toEqual(['c', 'a']);
      expect(Object.keys(four!.techStacks[0]!).sort()).toEqual(PROJECT_TECH_KEYS);
    });

    it('연결 sort_order 가 같으면 techStackId 순이다', async () => {
      const [a, b] = await insertStacks('A', 'B');
      const project = await insertProject(h.prisma, { isPublished: true });
      await h.prisma.projectTechStack.createMany({
        data: [b!, a!].map((techStackId) => ({ projectId: project.id, techStackId, sortOrder: 0 })),
      });

      const response = await get(PROJECTS_PATH);

      expect(response.status).toBe(OK);
      expect(slugsOf(response.body[0].techStacks)).toEqual(['a', 'b']);
    });

    describe('필터 featured·tech', () => {
      const ALL = ['featured-go', 'plain-go', 'featured-rust'];

      beforeEach(async () => {
        const [go, rust, x, y, z] = await insertStacks('Go', 'Rust', 'X', 'Y', 'Z');
        // Go 는 네 번째라 카드(앞 3개)에는 보이지 않는다.
        await insertProject(h.prisma, {
          slug: 'featured-go',
          isPublished: true,
          isFeatured: true,
          sortOrder: 0,
          techStackIds: [x!, y!, z!, go!],
        });
        await insertProject(h.prisma, {
          slug: 'plain-go',
          isPublished: true,
          sortOrder: 1,
          techStackIds: [go!],
        });
        await insertProject(h.prisma, {
          slug: 'featured-rust',
          isPublished: true,
          isFeatured: true,
          sortOrder: 2,
          techStackIds: [rust!],
        });
        await insertProject(h.prisma, {
          slug: 'hidden-featured-go',
          isPublished: false,
          isFeatured: true,
          sortOrder: 3,
          techStackIds: [go!],
        });
      });

      it('featured=true 는 공개된 Featured 만 순서대로 준다', async () => {
        const response = await get(`${PROJECTS_PATH}?featured=true`);

        expect(response.status).toBe(OK);
        expect(slugsOf(response.body)).toEqual(['featured-go', 'featured-rust']);
        expect(response.headers['cache-control']).toBe(CACHE_CONTROL_PUBLIC);
      });

      it.each([
        'featured=false',
        'featured=',
        'featured=1',
        'featured=TRUE',
        'featured=true&featured=false',
        'featured=true&featured=true',
      ])('%s 는 400 이 아니라 필터 없음(공개 전부)이다', async (query) => {
        const response = await get(`${PROJECTS_PATH}?${query}`);

        expect(response.status).toBe(OK);
        expect(slugsOf(response.body)).toEqual(ALL);
      });

      it('tech=<slug> 는 연결된 전체 기술에서 찾는다(앞 3개에 없어도). 응답의 기술은 그대로 앞 3개다', async () => {
        const response = await get(`${PROJECTS_PATH}?tech=go`);

        expect(response.status).toBe(OK);
        expect(slugsOf(response.body)).toEqual(['featured-go', 'plain-go']);
        expect(slugsOf(response.body[0].techStacks)).toEqual(['x', 'y', 'z']);
      });

      it('featured 와 tech 는 함께 적용한다', async () => {
        const both = await get(`${PROJECTS_PATH}?featured=true&tech=go`);
        const ignoredFeatured = await get(`${PROJECTS_PATH}?featured=no&tech=go`);

        expect([both.status, ignoredFeatured.status]).toEqual([OK, OK]);
        expect(slugsOf(both.body)).toEqual(['featured-go']);
        expect(slugsOf(ignoredFeatured.body)).toEqual(['featured-go', 'plain-go']);
      });

      it.each([
        'tech=no-such-tech',
        'tech=',
        'tech=Not_A_Slug!!',
        'tech=Go',
        'tech=go&tech=rust',
        'tech=go&tech=go',
        `tech=${'a'.repeat(500)}`,
      ])('%s 는 400 이 아니라 200 [] 이다', async (query) => {
        const response = await get(`${PROJECTS_PATH}?${query}`);

        expect(response.status).toBe(OK);
        expect(response.body).toEqual([]);
        expect(response.headers['cache-control']).toBe(CACHE_CONTROL_PUBLIC);
      });
    });
  });

  describe('상세 GET /api/projects/:slug · 내부 GET /internal/projects/:slug', () => {
    async function insertFull() {
      const ids = await insertStacks('A', 'B', 'C', 'D');
      return insertProject(h.prisma, {
        slug: 'full',
        title: '전체 필드',
        summary: '한 줄',
        contentMd: '## 개요\n\n더미 원문',
        role: 'Backend',
        startedOn: '2024-01-01',
        endedOn: null,
        githubUrl: 'https://github.com/example/full',
        demoUrl: 'https://example.com/demo',
        isPublished: true,
        techStackIds: [...ids].reverse(),
      });
    }
    const FULL_DETAIL = {
      slug: 'full',
      title: '전체 필드',
      summary: '한 줄',
      thumbnailUrl: EXTERNAL_THUMBNAIL,
      role: 'Backend',
      startedOn: '2024-01-01',
      endedOn: null,
      isFeatured: false,
      githubUrl: 'https://github.com/example/full',
      demoUrl: 'https://example.com/demo',
      updatedAt: SEEDED_UPDATED_AT.toISOString(),
      techStacks: ['D', 'C', 'B', 'A'].map((name) => ({
        name,
        slug: name.toLowerCase(),
        iconKey: name.toLowerCase(),
      })),
    };

    it('공개 상세: 메타와 전체 기술(고른 순서)을 주고 contentMd·id·isPublished·sortOrder 는 없다', async () => {
      await insertFull();

      const response = await get(publicProjectPath('full'));

      expect(response.status).toBe(OK);
      expect(response.headers['cache-control']).toBe(CACHE_CONTROL_PUBLIC);
      expect(Object.keys(response.body).sort()).toEqual(PROJECT_DETAIL_KEYS);
      for (const key of HIDDEN_KEYS) expect(response.body).not.toHaveProperty(key);
      expect(response.body).toEqual(FULL_DETAIL);
      expect(response.text).not.toContain('더미 원문');
    });

    it('로그인한 관리자가 불러도 공개 상세에 contentMd 가 없다', async () => {
      await insertFull();

      const response = await h.get(publicProjectPath('full'));

      expect(response.status).toBe(OK);
      expect(Object.keys(response.body).sort()).toEqual(PROJECT_DETAIL_KEYS);
    });

    it('내부 상세: { project } 에 메타·전체 기술·contentMd 를 담고 private, no-store 다', async () => {
      await insertFull();

      const response = await getInternal('full');

      expect(response.status).toBe(OK);
      expect(response.headers['cache-control']).toBe(CACHE_CONTROL_INTERNAL);
      expect(Object.keys(response.body)).toEqual(['project']);
      expect(Object.keys(response.body.project).sort()).toEqual(INTERNAL_PROJECT_KEYS);
      expect(response.body.project).toEqual({
        ...FULL_DETAIL,
        contentMd: '## 개요\n\n더미 원문',
      });
    });

    it('비운 값은 필드를 빼지 않고 null 이다(내부 contentMd 포함)', async () => {
      await insertProject(h.prisma, { slug: 'minimal', isPublished: true });

      const detail = await get(publicProjectPath('minimal'));
      const internal = await getInternal('minimal');

      const empty = {
        role: null,
        startedOn: null,
        endedOn: null,
        githubUrl: null,
        demoUrl: null,
        techStacks: [],
      };
      expect([detail.status, internal.status]).toEqual([OK, OK]);
      expect(detail.body).toMatchObject(empty);
      expect(internal.body.project).toMatchObject({ ...empty, contentMd: null });
    });

    it('없는·비공개·이전 slug 는 공개·내부 모두 본문으로 구분할 수 없는 같은 404 PROJECT_NOT_FOUND 다', async () => {
      await insertProject(h.prisma, { slug: 'hidden', thumbnailUrl: EXTERNAL_THUMBNAIL });
      const renamed = await insertProject(h.prisma, { slug: 'old-slug', isPublished: true });
      const patched = await h.patch(adminProjectPath(renamed.id), { slug: 'new-slug' });
      expect(patched.status).toBe(OK);

      const targets = ['no-such-project', 'hidden', 'old-slug'];
      const messages = new Set<string>();
      for (const slug of targets) {
        const detail = await get(publicProjectPath(slug));
        const internal = await getInternal(slug);

        expectApiError(detail, {
          status: NOT_FOUND,
          code: 'PROJECT_NOT_FOUND',
          path: publicProjectPath(slug),
        });
        expectApiError(internal, {
          status: NOT_FOUND,
          code: 'PROJECT_NOT_FOUND',
          path: internalProjectPath(slug),
        });
        expect(detail.headers['cache-control']).toBe(CACHE_CONTROL_NO_STORE);
        expect(internal.headers['cache-control']).toBe(CACHE_CONTROL_INTERNAL);
        messages.add(detail.body.message).add(internal.body.message);
      }
      expect(messages.size).toBe(1);
      expect((await get(publicProjectPath('new-slug'))).status).toBe(OK);
    });

    it('비공개로 바꾸면 목록·필터·상세·내부 어디에서도 바로 사라진다', async () => {
      const [go] = await insertStacks('Go');
      const project = await insertProject(h.prisma, {
        slug: 'was-public',
        title: '숨긴 제목',
        isPublished: true,
        isFeatured: true,
        techStackIds: [go!],
      });
      const lists = ['', '?featured=true', '?tech=go', '?featured=true&tech=go'].map(
        (query) => `${PROJECTS_PATH}${query}`,
      );
      for (const path of lists) expect((await get(path)).body).toHaveLength(1);

      const patched = await h.patch(adminProjectPath(project.id), { isPublished: false });
      expect(patched.status).toBe(OK);

      for (const path of lists) expect((await get(path)).body).toEqual([]);
      const detail = await get(publicProjectPath('was-public'));
      const internal = await getInternal('was-public');
      expect([detail.status, internal.status]).toEqual([NOT_FOUND, NOT_FOUND]);
      expect(`${detail.text}${internal.text}`).not.toContain('숨긴 제목');
      expect((await get('/api/tech-stacks')).text).not.toContain('projectCount');
    });

    it.each(['Not_A_Slug', '%00', '%ED%95%9C%EA%B8%80', 'a'.repeat(500)])(
      '형식에 맞지 않거나 너무 긴 slug(%s)도 500 이 아니라 같은 404 다',
      async (slug) => {
        const detail = await get(publicProjectPath(slug));
        const internal = await getInternal(slug);

        for (const response of [detail, internal]) {
          expect([response.status, response.body.code]).toEqual([NOT_FOUND, 'PROJECT_NOT_FOUND']);
        }
      },
    );
  });

  // M4-09b 규약 6: 프로젝트의 기술 표시와 ?tech= 는 프로젝트 목록(PROJECT)의 기술만 본다.
  // 관리자 API 는 ABOUT 기술의 연결을 막지만, 어떤 경로로든 남은 연결이 공개 응답에 새지 않는지 DB 로 직접 넣어 본다.
  describe('프로젝트 목록(PROJECT)의 기술만 보인다 (M4-09b)', () => {
    it('ABOUT 기술의 연결은 목록·상세·내부 API 의 techStacks 에 나오지 않고 ?tech= 에도 걸리지 않는다', async () => {
      const [go] = await insertStacks('Go');
      const aboutRust = await insertTechStack(h.prisma, { name: 'Rust', slug: 'rust' });
      const project = await insertProject(h.prisma, { slug: 'mixed', isPublished: true });
      await h.prisma.projectTechStack.createMany({
        data: [
          { projectId: project.id, techStackId: aboutRust.id, sortOrder: 0 },
          { projectId: project.id, techStackId: go!, sortOrder: 1 },
        ],
      });

      const list = await get(PROJECTS_PATH);
      const detail = await get(publicProjectPath('mixed'));
      const internal = await getInternal('mixed');
      const byAbout = await get(`${PROJECTS_PATH}?tech=rust`);
      const byProject = await get(`${PROJECTS_PATH}?tech=go`);

      expect(slugsOf(list.body[0].techStacks)).toEqual(['go']);
      expect(slugsOf(detail.body.techStacks)).toEqual(['go']);
      expect(slugsOf(internal.body.project.techStacks)).toEqual(['go']);
      expect(byAbout.body).toEqual([]);
      expect(slugsOf(byProject.body)).toEqual(['mixed']);
    });

    it('같은 slug 가 두 목록에 있어도 ?tech= 는 연결된 프로젝트 기술로 판단한다', async () => {
      await insertTechStack(h.prisma, { name: 'Go', slug: 'go' });
      const [projectGo] = await insertStacks('Go');
      await insertProject(h.prisma, {
        slug: 'linked',
        isPublished: true,
        techStackIds: [projectGo!],
      });
      await insertProject(h.prisma, { slug: 'unlinked', isPublished: true });

      const response = await get(`${PROJECTS_PATH}?tech=go`);

      expect(slugsOf(response.body)).toEqual(['linked']);
    });
  });
});
