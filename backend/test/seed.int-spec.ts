import { SAMPLE_PROJECTS } from '../prisma/seed-content';
import {
  closeIntegrationDatabase,
  type IntegrationDatabase,
  prepareIntegrationDatabase,
  resetDatabase,
  runSeed,
} from './support/integration-db';

// seed 검증 (M0-06 규약 5 + M2-03 규약 7·8, 백엔드 §3.3, 개요 Q3).
const SEED_CATEGORY_NAMES = ['Backend', 'DevOps', 'Frontend', 'Retrospect'];
const MIN_PUBLISHED_POSTS = 12;
const MIN_TAGS = 5;
const MAX_TAGS_PER_POST = 3;
const SEED_COVER_PREFIX = '/uploads/seed/';
const PROFILE_SINGLETON_ID = 1;
describe('seed (실제 PostgreSQL)', () => {
  let db: IntegrationDatabase;

  beforeAll(async () => {
    db = await prepareIntegrationDatabase();
  });

  beforeEach(async () => {
    await resetDatabase(db.prisma);
  });

  afterAll(async () => {
    if (db) await closeIntegrationDatabase(db);
  });

  async function seededCounts(): Promise<Record<string, number>> {
    return {
      profile: await db.prisma.profile.count(),
      category: await db.prisma.category.count(),
      post: await db.prisma.post.count(),
      postSlug: await db.prisma.postSlug.count(),
      tag: await db.prisma.tag.count(),
      postTag: await db.prisma.postTag.count(),
      user: await db.prisma.user.count(),
    };
  }

  // 재실행 비교용 상태. 개수만 같고 내용이 바뀌는 경우(중복 생성 후 삭제, slug 교체 등)도 잡는다.
  async function seededSnapshot(): Promise<unknown> {
    return {
      profileIds: await db.prisma.profile.findMany({ select: { id: true } }),
      categories: await db.prisma.category.findMany({
        select: { id: true, name: true, slug: true },
        orderBy: { id: 'asc' },
      }),
      posts: await db.prisma.post.findMany({
        select: {
          id: true,
          slug: true,
          status: true,
          publishedAt: true,
          categoryId: true,
          isFeatured: true,
          coverImageUrl: true,
        },
        orderBy: { id: 'asc' },
      }),
      postTags: await db.prisma.postTag.findMany({
        orderBy: [{ postId: 'asc' }, { tagId: 'asc' }],
      }),
      postSlugs: await db.prisma.postSlug.findMany({
        select: { slug: true, postId: true, isCurrent: true },
        orderBy: { slug: 'asc' },
      }),
    };
  }

  it('Profile 1행(id=1)을 넣는다', async () => {
    await runSeed(db.databaseUrl);

    const profiles = await db.prisma.profile.findMany({ select: { id: true } });
    expect(profiles).toEqual([{ id: PROFILE_SINGLETON_ID }]);
  });

  it('기본 카테고리 4개(Backend, Frontend, DevOps, Retrospect)를 넣는다', async () => {
    await runSeed(db.databaseUrl);

    const categories: { name: string }[] = await db.prisma.category.findMany({
      select: { name: true },
    });
    const names = categories.map((category) => category.name).sort();
    expect(names).toEqual(SEED_CATEGORY_NAMES);
  });

  it('각 글은 자기 slug 를 현재 PostSlug(isCurrent=true)로 정확히 1개 가진다', async () => {
    await runSeed(db.databaseUrl);

    const posts = await db.prisma.post.findMany({
      select: { slug: true, slugs: { where: { isCurrent: true }, select: { slug: true } } },
    });
    expect(posts.length).toBeGreaterThan(0);
    for (const post of posts) {
      expect(post.slugs).toEqual([{ slug: post.slug }]);
    }
  });

  it('발행 글이 12개 이상이고 그중 Featured 는 정확히 1개다', async () => {
    await runSeed(db.databaseUrl);

    const published = { status: 'PUBLISHED' as const, publishedAt: { lte: new Date() } };
    expect(await db.prisma.post.count({ where: published })).toBeGreaterThanOrEqual(
      MIN_PUBLISHED_POSTS,
    );
    expect(await db.prisma.post.count({ where: { ...published, isFeatured: true } })).toBe(1);
  });

  it('공개 발행 글은 모두 publishedAt 이 있다', async () => {
    await runSeed(db.databaseUrl);

    const published: { publishedAt: Date | null }[] = await db.prisma.post.findMany({
      where: { status: 'PUBLISHED' },
      select: { publishedAt: true },
    });
    expect(published.every((post) => post.publishedAt !== null)).toBe(true);
  });

  it('예약 글(PUBLISHED + 미래 publishedAt)이 정확히 1개 있고 먼 미래다', async () => {
    await runSeed(db.databaseUrl);

    const scheduled: { publishedAt: Date | null }[] = await db.prisma.post.findMany({
      where: { status: 'PUBLISHED', publishedAt: { gt: new Date() } },
      select: { publishedAt: true },
    });
    expect(scheduled).toHaveLength(1);
    const MS_PER_DAY = 24 * 60 * 60 * 1000;
    const ONE_YEAR_DAYS = 365;
    expect((scheduled[0]?.publishedAt?.getTime() ?? 0) - Date.now()).toBeGreaterThan(
      ONE_YEAR_DAYS * MS_PER_DAY,
    );
  });

  it('초안(DRAFT)이 정확히 1개 있다', async () => {
    await runSeed(db.databaseUrl);

    expect(await db.prisma.post.count({ where: { status: 'DRAFT' } })).toBe(1);
  });

  it('태그가 5개 이상이고 글마다 태그는 0~3개다', async () => {
    await runSeed(db.databaseUrl);

    expect(await db.prisma.tag.count()).toBeGreaterThanOrEqual(MIN_TAGS);
    const posts = await db.prisma.post.findMany({ select: { _count: { select: { tags: true } } } });
    for (const post of posts) {
      expect(post._count.tags).toBeLessThanOrEqual(MAX_TAGS_PER_POST);
    }
    expect(posts.some((post) => post._count.tags > 0)).toBe(true);
  });

  it('이전 slug 가 정확히 1개 있고 그 글의 현재 slug 와 다르다', async () => {
    await runSeed(db.databaseUrl);

    const oldSlugs = await db.prisma.postSlug.findMany({ where: { isCurrent: false } });
    expect(oldSlugs).toHaveLength(1);
    const post = await db.prisma.post.findUniqueOrThrow({
      where: { id: oldSlugs[0]?.postId ?? -1 },
    });
    expect(post.slug).not.toBe(oldSlugs[0]?.slug);
    expect(post.status).toBe('PUBLISHED');
  });

  it('시드 커버 이미지는 /uploads/seed/<파일>.png 형식이다 (공개 글 중 1개 이상)', async () => {
    await runSeed(db.databaseUrl);

    const covers: { coverImageUrl: string | null }[] = await db.prisma.post.findMany({
      where: { coverImageUrl: { not: null } },
      select: { coverImageUrl: true },
    });
    expect(covers.length).toBeGreaterThan(0);
    for (const cover of covers) {
      expect(cover.coverImageUrl).toMatch(new RegExp(`^${SEED_COVER_PREFIX}[\\w.-]+\\.png$`));
    }
  });

  it('본문에 코드 블록과 h2·h3 을 담은 글이 1개 이상 있다', async () => {
    await runSeed(db.databaseUrl);

    const posts: { contentMd: string }[] = await db.prisma.post.findMany({
      select: { contentMd: true },
    });
    const rich = posts.filter(
      (post) =>
        post.contentMd.includes('```') &&
        /^## /m.test(post.contentMd) &&
        /^### /m.test(post.contentMd),
    );
    expect(rich.length).toBeGreaterThanOrEqual(1);
  });

  it('본문에 콜아웃(> [!NOTE])과 이미지 캡션(![alt](url "캡션")) 문법을 담은 글이 1개 이상 있다', async () => {
    await runSeed(db.databaseUrl);

    const posts: { contentMd: string }[] = await db.prisma.post.findMany({
      select: { contentMd: true },
    });
    const withCallout = posts.filter((post) => /^> \[!NOTE\]/m.test(post.contentMd));
    const withCaption = posts.filter((post) =>
      /!\[[^\]]*\]\([^)\s]+ "[^"]+"\)/.test(post.contentMd),
    );
    expect(withCallout.length).toBeGreaterThanOrEqual(1);
    expect(withCaption.length).toBeGreaterThanOrEqual(1);
  });

  it('관리자 계정(User)을 시드하지 않는다', async () => {
    await runSeed(db.databaseUrl);

    expect(await db.prisma.user.count()).toBe(0);
  });

  it('두 번 실행해도 오류 없이 같은 상태다 (개수와 태그·커버·예약·이전 slug 내용까지)', async () => {
    await runSeed(db.databaseUrl);
    const afterFirst = await seededCounts();
    const snapshotAfterFirst = await seededSnapshot();

    await runSeed(db.databaseUrl);

    expect(afterFirst).toMatchObject({ profile: 1, category: SEED_CATEGORY_NAMES.length, user: 0 });
    expect(await seededCounts()).toEqual(afterFirst);
    expect(await seededSnapshot()).toEqual(snapshotAfterFirst);
  });

  // M4-02 규약 S1: 기술스택·경력 샘플(명백한 더미 값).
  describe('기술스택·경력 샘플 (M4-02 S1)', () => {
    const MIN_TECH_STACKS = 6;
    const EXPERIENCE_COUNT = 3;
    const ICON_KEY_PATTERN = /^[a-z0-9]+$/;
    const SLUG_PATTERN = /^[a-z0-9-]+$/;

    // scope 열은 아직 Prisma 타입에 없을 수 있어(구현 전) 원시 SQL 로 읽는다. 값은 Prisma 모델과 같은 이름으로 준다.
    interface TechRow {
      id: number;
      name: string;
      slug: string;
      iconKey: string;
      category: string | null;
      showOnHome: boolean;
      sortOrder: number;
      scope: 'ABOUT' | 'PROJECT';
    }
    const techSnapshot = () =>
      db.prisma.$queryRaw<TechRow[]>`
        SELECT id, name, slug, icon_key AS "iconKey", category, show_on_home AS "showOnHome",
               sort_order AS "sortOrder", scope::text AS scope FROM tech_stacks ORDER BY id`;
    const techOf = async (scope: TechRow['scope']) =>
      (await techSnapshot()).filter((stack) => stack.scope === scope);
    const experienceSnapshot = () => db.prisma.experience.findMany({ orderBy: { id: 'asc' } });

    it(`About 기술스택 ${MIN_TECH_STACKS}개 이상이고 showOnHome=false 가 1개 이상, 이름·slug 는 목록 안에서 유일하고 형식에 맞는다`, async () => {
      await runSeed(db.databaseUrl);

      const stacks = await techOf('ABOUT');
      expect(stacks.length).toBeGreaterThanOrEqual(MIN_TECH_STACKS);
      expect(stacks.some((stack) => !stack.showOnHome)).toBe(true);
      expect(stacks.some((stack) => stack.showOnHome)).toBe(true);
      expect(new Set(stacks.map((stack) => stack.name)).size).toBe(stacks.length);
      expect(new Set(stacks.map((stack) => stack.slug)).size).toBe(stacks.length);
      for (const stack of stacks) {
        expect(stack.slug).toMatch(SLUG_PATTERN);
        expect(stack.iconKey).toMatch(ICON_KEY_PATTERN);
        expect(stack.name.trim()).not.toBe('');
      }
    });

    // M4-09b 규약 10: 시드는 두 목록을 모두 채운다.
    it(`프로젝트 목록(PROJECT)도 ${MIN_TECH_STACKS}개 이상이고 showOnHome 은 모두 false 이며 이름·slug 가 목록 안에서 유일하다`, async () => {
      await runSeed(db.databaseUrl);

      const stacks = await techOf('PROJECT');
      expect(stacks.length).toBeGreaterThanOrEqual(MIN_TECH_STACKS);
      expect(stacks.every((stack) => !stack.showOnHome)).toBe(true);
      expect(new Set(stacks.map((stack) => stack.name)).size).toBe(stacks.length);
      expect(new Set(stacks.map((stack) => stack.slug)).size).toBe(stacks.length);
      for (const stack of stacks) {
        expect(stack.slug).toMatch(SLUG_PATTERN);
        expect(stack.iconKey).toMatch(ICON_KEY_PATTERN);
      }
    });

    it('두 목록의 sortOrder 는 각각 서로 달라 순서가 정해져 있다', async () => {
      await runSeed(db.databaseUrl);

      for (const scope of ['ABOUT', 'PROJECT'] as const) {
        const orders = (await techOf(scope)).map((stack) => stack.sortOrder);
        expect(orders.length).toBeGreaterThan(0);
        expect(new Set(orders).size).toBe(orders.length);
      }
    });

    it(`경력 ${EXPERIENCE_COUNT}개, 진행 중(endedOn 없음) 정확히 1개, 로고는 모두 null, 끝난 경력은 시작일 이후에 끝난다`, async () => {
      await runSeed(db.databaseUrl);

      const experiences = await experienceSnapshot();
      expect(experiences).toHaveLength(EXPERIENCE_COUNT);
      expect(experiences.filter((row) => row.endedOn === null)).toHaveLength(1);
      expect(experiences.every((row) => row.logoUrl === null)).toBe(true);
      for (const row of experiences) {
        if (row.endedOn !== null)
          expect(row.endedOn.getTime()).toBeGreaterThanOrEqual(row.startedOn.getTime());
        expect(row.company.trim()).not.toBe('');
        expect(row.description.trim()).not.toBe('');
      }
    });

    it('두 번 실행해도 기술스택·경력이 같은 상태다(개수와 내용)', async () => {
      await runSeed(db.databaseUrl);
      const techs = await techSnapshot();
      const experiences = await experienceSnapshot();

      await runSeed(db.databaseUrl);

      expect(await techSnapshot()).toEqual(techs);
      expect(await experienceSnapshot()).toEqual(experiences);
    });

    it('이미 있는 기술스택 값은 덮어쓰지 않는다(이름이 같은 행의 분류·아이콘·홈 노출·순서 유지)', async () => {
      await runSeed(db.databaseUrl);
      const target = (await techOf('ABOUT'))[0]!;
      await db.prisma.techStack.update({
        where: { id: target.id },
        data: {
          category: '바꿈',
          iconKey: 'changedicon',
          showOnHome: !target.showOnHome,
          sortOrder: 99,
        },
      });
      const edited = await techSnapshot();

      await runSeed(db.databaseUrl);

      expect(await techSnapshot()).toEqual(edited);
    });

    it('관리자가 추가한 기술스택은 그대로 두고 빠진 시드 기술만 채운다(중복 없음)', async () => {
      await runSeed(db.databaseUrl);
      const stacks = await techOf('ABOUT');
      const removed = stacks[0]!;
      await db.prisma.techStack.delete({ where: { id: removed.id } });
      await db.prisma.techStack.create({
        data: { name: '관리자 추가', slug: 'admin-added', iconKey: 'added', sortOrder: 50 },
      });

      await runSeed(db.databaseUrl);

      const after = await techOf('ABOUT');
      expect(after.filter((stack) => stack.name === removed.name)).toHaveLength(1);
      expect(after.some((stack) => stack.slug === 'admin-added')).toBe(true);
      expect(new Set(after.map((stack) => stack.slug)).size).toBe(after.length);
    });

    it('한 목록의 시드 기술을 지워도 다시 실행하면 그 목록만 채우고 다른 목록은 그대로다(중복 없음)', async () => {
      await runSeed(db.databaseUrl);
      const projectBefore = await techOf('PROJECT');
      const aboutBefore = await techOf('ABOUT');
      const removed = projectBefore[0]!;
      await db.prisma.techStack.delete({ where: { id: removed.id } });

      await runSeed(db.databaseUrl);

      const projectAfter = await techOf('PROJECT');
      expect(projectAfter.map((stack) => stack.name).sort()).toEqual(
        projectBefore.map((stack) => stack.name).sort(),
      );
      expect(await techOf('ABOUT')).toEqual(aboutBefore);
    });

    it('경력은 표가 비었을 때만 넣는다: 일부를 지운 뒤 다시 실행해도 채우지 않는다', async () => {
      await runSeed(db.databaseUrl);
      const first = (await experienceSnapshot())[0]!;
      await db.prisma.experience.delete({ where: { id: first.id } });

      await runSeed(db.databaseUrl);

      expect(await db.prisma.experience.count()).toBe(EXPERIENCE_COUNT - 1);
    });

    it('경력은 관리자가 직접 만든 행이 하나라도 있으면 샘플을 넣지 않는다', async () => {
      await db.prisma.experience.create({
        data: {
          company: '직접 입력',
          role: 'r',
          startedOn: new Date('2024-01-01'),
          description: 'd',
        },
      });

      await runSeed(db.databaseUrl);

      expect(await db.prisma.experience.count()).toBe(1);
    });

    it('경력이 모두 지워진 빈 표에서는 샘플 3개를 다시 넣는다', async () => {
      await runSeed(db.databaseUrl);
      await db.prisma.experience.deleteMany();

      await runSeed(db.databaseUrl);

      expect(await db.prisma.experience.count()).toBe(EXPERIENCE_COUNT);
    });
  });

  // M4-03 규약 S1: 프로젝트 샘플 4개(명백한 더미 값, 본문은 프론트 기획 §6.4 권장 구조).
  describe('프로젝트 샘플 (M4-03 S1)', () => {
    const PROJECT_COUNT = 4;
    const PUBLISHED_COUNT = 3;
    const FEATURED_COUNT = 2;
    const CARD_TECH_LIMIT = 3;
    const SUMMARY_MAX_LENGTH = 60;
    const CONTENT_SECTIONS = [
      '개요',
      '해결한 문제',
      '기술 선택 이유',
      '내가 맡은 부분',
      '트러블슈팅',
      '성과',
      '회고',
    ];

    const projectSnapshot = () =>
      db.prisma.project.findMany({
        include: { techStacks: { orderBy: [{ sortOrder: 'asc' }, { techStackId: 'asc' }] } },
        orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
      });

    it('4개: 공개 3개(Featured 2개, 진행 중 1개, 기술 4개 이상 1개), 비공개 1개다', async () => {
      await runSeed(db.databaseUrl);

      const projects = await projectSnapshot();
      const published = projects.filter((project) => project.isPublished);
      expect(projects).toHaveLength(PROJECT_COUNT);
      expect(published).toHaveLength(PUBLISHED_COUNT);
      expect(published.filter((project) => project.isFeatured)).toHaveLength(FEATURED_COUNT);
      expect(
        published.filter((project) => project.startedOn !== null && project.endedOn === null),
      ).toHaveLength(1);
      expect(
        projects.filter((project) => project.techStacks.length > CARD_TECH_LIMIT),
      ).toHaveLength(1);
    });

    it('관리자 API 가 허용하는 값이다(slug 형식·요약 60자·날짜 순서·서로 다른 순서, 공개는 시드 커버 썸네일)', async () => {
      await runSeed(db.databaseUrl);

      const projects = await projectSnapshot();
      expect(projects).toHaveLength(PROJECT_COUNT);
      expect(new Set(projects.map((project) => project.sortOrder)).size).toBe(PROJECT_COUNT);
      for (const project of projects) {
        expect(project.slug).toMatch(/^[a-z0-9-]{1,100}$/);
        expect(project.title.trim()).not.toBe('');
        expect(project.summary.trim()).not.toBe('');
        expect(project.summary.length).toBeLessThanOrEqual(SUMMARY_MAX_LENGTH);
        if (project.startedOn !== null && project.endedOn !== null) {
          expect(project.endedOn.getTime()).toBeGreaterThanOrEqual(project.startedOn.getTime());
        }
        if (project.isPublished) expect(project.thumbnailUrl).not.toBeNull();
        if (project.thumbnailUrl !== null) {
          expect(project.thumbnailUrl).toMatch(
            /^\/uploads\/seed\/cover-(indigo|teal|rose|slate)\.png$/,
          );
        }
      }
    });

    it('본문은 권장 구조의 제목을 순서대로 담고, 기술 연결의 sort_order 는 0부터 이어진다', async () => {
      await runSeed(db.databaseUrl);

      const projects = await projectSnapshot();
      expect(projects).toHaveLength(PROJECT_COUNT);
      for (const project of projects) {
        const headings = [...(project.contentMd ?? '').matchAll(/^#{2,3} +(.+)$/gm)].map((match) =>
          match[1]!.trim(),
        );
        expect(headings.filter((heading) => CONTENT_SECTIONS.includes(heading))).toEqual(
          CONTENT_SECTIONS,
        );
        expect(project.techStacks.map((link) => link.sortOrder)).toEqual(
          project.techStacks.map((_link, index) => index),
        );
      }
    });

    it('샘플 프로젝트의 기술 연결은 모두 프로젝트 목록(PROJECT)의 기술이고 시드 기술 slug 와 같다(M4-09b 규약 10)', async () => {
      await runSeed(db.databaseUrl);

      const links = await db.prisma.$queryRaw<{ project: string; slug: string; scope: string }[]>`
        SELECT p.slug AS project, t.slug, t.scope::text AS scope FROM project_tech_stacks l
          JOIN projects p ON p.id = l.project_id JOIN tech_stacks t ON t.id = l.tech_stack_id`;
      const expected = SAMPLE_PROJECTS.flatMap((project) =>
        project.techStackSlugs.map((slug) => `${project.slug}/${slug}`),
      );
      expect(links.length).toBeGreaterThan(0);
      expect(links.every((link) => link.scope === 'PROJECT')).toBe(true);
      expect(links.map((link) => `${link.project}/${link.slug}`).sort()).toEqual(expected.sort());
    });

    it('두 번 실행해도 프로젝트·연결이 같은 상태다(updatedAt 포함)', async () => {
      await runSeed(db.databaseUrl);
      const first = await projectSnapshot();

      await runSeed(db.databaseUrl);

      expect(first).toHaveLength(PROJECT_COUNT);
      expect(await projectSnapshot()).toEqual(first);
    });

    it('slug 가 이미 있으면 고친 값·연결을 덮어쓰지 않고, 지운 프로젝트만 다시 채운다', async () => {
      await runSeed(db.databaseUrl);
      const seeded = await projectSnapshot();
      expect(seeded).toHaveLength(PROJECT_COUNT);
      const [edited, removed] = seeded;
      await db.prisma.project.update({
        where: { id: edited!.id },
        data: { title: '관리자가 고침', isPublished: false, techStacks: { deleteMany: {} } },
      });
      await db.prisma.project.delete({ where: { id: removed!.id } });
      const kept = await projectSnapshot();

      await runSeed(db.databaseUrl);

      const after = await projectSnapshot();
      expect(after).toHaveLength(PROJECT_COUNT);
      expect(after.filter((project) => project.slug !== removed!.slug)).toEqual(kept);
    });

    // 시드가 이름이 같은 기술스택을 건너뛰므로, 관리자가 slug 를 바꾸면 시드 slug 의 기술스택이 없는 상태가 된다.
    it('시드 기술스택이 없으면 실패하지 않고 그 연결만 건너뛴다', async () => {
      await runSeed(db.databaseUrl);
      const linkedSlugs = async () => {
        const links = await db.prisma.projectTechStack.findMany({
          include: { project: true, techStack: true },
        });
        return links.map((link) => `${link.project.slug}/${link.techStack.slug}`).sort();
      };
      const baseline = await linkedSlugs();
      expect(baseline).not.toEqual([]);
      const missing = await db.prisma.techStack.findFirstOrThrow({
        where: { projects: { some: {} } },
      });
      await db.prisma.project.deleteMany();
      await db.prisma.techStack.update({
        where: { id: missing.id },
        data: { slug: 'renamed-by-admin' },
      });

      await runSeed(db.databaseUrl);

      expect(await db.prisma.project.count()).toBe(PROJECT_COUNT);
      const others = (await linkedSlugs()).filter((pair) => !pair.endsWith('/renamed-by-admin'));
      expect(others).toEqual(baseline.filter((pair) => !pair.endsWith(`/${missing.slug}`)));
    });
  });
});
