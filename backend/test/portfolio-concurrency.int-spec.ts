import { eventsOf } from './fixtures/admin-posts-app';
import {
  createMediaHarness,
  fileExists,
  type MediaHarness,
  mediaPath,
  seedMedia,
  urlOf,
  usagesOfMedia,
} from './fixtures/media-app';
import {
  ADMIN_EXPERIENCES_PATH,
  ADMIN_PROFILE_PATH,
  ADMIN_TECH_STACKS_PATH,
  type AdminExperienceBody,
  type AdminTechStackBody,
  duplicateSortOrders,
  EXPERIENCE_ORDER_PATH,
  experienceDates,
  experiencePath,
  insertExperience,
  insertProjectTechStack,
  insertTechStack,
  storedScopes,
  outcomeOf,
  PROFILE_ROW_ID,
  profileBody,
  sortOrdersOf,
  storedExperiences,
  storedTechStacks,
  TECH_STACK_ORDER_PATH,
  techStackPath,
} from './fixtures/portfolio';

// M4-02 필수 검증 "동시 실행"(백엔드 §5.8, 동작 규약 O2~O4): 실제 병렬 요청 여러 라운드. 실제 PostgreSQL.
// 순서는 무작위지만 어느 쪽이 먼저여도 지켜야 할 불변식을 본다: 500·교착 없음, 유일 값 중복 없음, 사용처와 최종 값 일치.

const OK = 200;
const CREATED = 201;
const NO_CONTENT = 204;
const BAD_REQUEST = 400;
const CONFLICT = 409;
const SERVER_ERROR = 500;
const ROUNDS = 6;
const AUTO_SLUG_NAMES = ['JavaScript', 'JAVASCRIPT', 'Javascript', 'javaScript', 'javascripT'];
const PROFILE_SAVES = 6;

describe('프로필·기술스택·경력 동시 실행 (실제 PostgreSQL)', () => {
  let h: MediaHarness;

  beforeAll(async () => {
    h = await createMediaHarness();
  });
  afterAll(async () => {
    await h?.close();
  });
  beforeEach(async () => {
    await h.reset();
  });

  const rounds = Array.from({ length: ROUNDS }, (_, index) => index + 1);

  describe('기술스택 생성', () => {
    it.each(rounds)(
      '같은 이름 생성 2개 동시(라운드 %i) → 1개 201, 1개 409 TECH_STACK_NAME_TAKEN, 행 1개·이벤트 1건',
      async () => {
        const responses = await Promise.all([
          h.post(ADMIN_TECH_STACKS_PATH, { name: 'Go', iconKey: 'go' }),
          h.post(ADMIN_TECH_STACKS_PATH, { name: 'Go', iconKey: 'go' }),
        ]);

        expect(responses.map(outcomeOf).sort((a, b) => a.status - b.status)).toEqual([
          { status: CREATED, code: undefined },
          { status: CONFLICT, code: 'TECH_STACK_NAME_TAKEN' },
        ]);
        expect(await storedTechStacks(h.prisma)).toHaveLength(1);
        expect(await eventsOf(h.prisma)).toHaveLength(1);
      },
    );

    it.each(rounds)(
      '자동 slug 가 겹치는 다른 이름 동시 생성(라운드 %i) → 모두 201, slug 는 서로 다르고 sortOrder 도 겹치지 않는다',
      async () => {
        const responses = await Promise.all(
          AUTO_SLUG_NAMES.map((name) =>
            h.post(ADMIN_TECH_STACKS_PATH, { name, iconKey: 'javascript' }),
          ),
        );

        expect(responses.map((response) => response.status)).toEqual(
          AUTO_SLUG_NAMES.map(() => CREATED),
        );
        const slugs = (responses.map((response) => response.body) as AdminTechStackBody[]).map(
          (body) => body.slug,
        );
        expect(new Set(slugs).size).toBe(AUTO_SLUG_NAMES.length);
        expect([...slugs].sort()).toEqual(
          ['javascript', 'javascript-2', 'javascript-3', 'javascript-4', 'javascript-5'].sort(),
        );
        expect(await duplicateSortOrders(h.prisma, 'tech_stacks')).toEqual([]);
        expect(await eventsOf(h.prisma)).toHaveLength(AUTO_SLUG_NAMES.length);
      },
    );

    it.each(rounds)(
      '같은 직접 slug 동시 생성(라운드 %i) → 1개 201, 나머지 409 TECH_STACK_SLUG_TAKEN',
      async () => {
        const responses = await Promise.all(
          ['A', 'B', 'C'].map((name) =>
            h.post(ADMIN_TECH_STACKS_PATH, { name, iconKey: 'x', slug: 'same-slug' }),
          ),
        );

        const outcomes = responses.map(outcomeOf).sort((a, b) => a.status - b.status);
        expect(outcomes).toEqual([
          { status: CREATED, code: undefined },
          { status: CONFLICT, code: 'TECH_STACK_SLUG_TAKEN' },
          { status: CONFLICT, code: 'TECH_STACK_SLUG_TAKEN' },
        ]);
        expect(await storedTechStacks(h.prisma)).toHaveLength(1);
      },
    );
  });

  describe('순서 변경과 생성·삭제', () => {
    it.each(rounds)(
      '기술스택: 순서 변경·생성·삭제 동시(라운드 %i) → 500 없음, sortOrder 중복 없음',
      async () => {
        const seeded = [
          await insertTechStack(h.prisma, { name: 'A', sortOrder: 0 }),
          await insertTechStack(h.prisma, { name: 'B', sortOrder: 1 }),
          await insertTechStack(h.prisma, { name: 'C', sortOrder: 2 }),
        ];

        const [reorder, created, deleted] = await Promise.all([
          h.patch(TECH_STACK_ORDER_PATH, { ids: seeded.map((row) => row.id).reverse() }),
          h.post(ADMIN_TECH_STACKS_PATH, { name: 'New', iconKey: 'new' }),
          h.del(techStackPath(seeded[1]!.id)),
        ]);

        expect([OK, CONFLICT]).toContain(reorder.status);
        if (reorder.status === CONFLICT)
          expect(reorder.body.code).toBe('TECH_STACK_ORDER_OUTDATED');
        expect(created.status).toBe(CREATED);
        expect(deleted.status).toBe(NO_CONTENT);
        for (const response of [reorder, created, deleted]) {
          expect(response.status).toBeLessThan(SERVER_ERROR);
        }
        expect(await duplicateSortOrders(h.prisma, 'tech_stacks')).toEqual([]);
        expect(await storedTechStacks(h.prisma)).toHaveLength(3);
      },
    );

    it.each(rounds)(
      '경력: 순서 변경·생성·삭제 동시(라운드 %i) → 500 없음, sortOrder 중복 없음',
      async () => {
        const seeded = [
          await insertExperience(h.prisma, { company: 'A', sortOrder: 0 }),
          await insertExperience(h.prisma, { company: 'B', sortOrder: 1 }),
          await insertExperience(h.prisma, { company: 'C', sortOrder: 2 }),
        ];

        const [reorder, created, deleted] = await Promise.all([
          h.patch(EXPERIENCE_ORDER_PATH, { ids: seeded.map((row) => row.id).reverse() }),
          h.post(ADMIN_EXPERIENCES_PATH, {
            company: 'New',
            role: 'r',
            startedOn: '2024-01-01',
            description: 'd',
          }),
          h.del(experiencePath(seeded[1]!.id)),
        ]);

        expect([OK, CONFLICT]).toContain(reorder.status);
        if (reorder.status === CONFLICT)
          expect(reorder.body.code).toBe('EXPERIENCE_ORDER_OUTDATED');
        expect(created.status).toBe(CREATED);
        expect(deleted.status).toBe(NO_CONTENT);
        expect(await duplicateSortOrders(h.prisma, 'experiences')).toEqual([]);
        expect(await storedExperiences(h.prisma)).toHaveLength(3);
      },
    );

    it.each(rounds)(
      '서로 다른 순서 변경 둘이 동시(라운드 %i) → 둘 다 200 이고 sortOrder 는 0..n-1 한 벌이다',
      async () => {
        const seeded = [
          await insertTechStack(h.prisma, { name: 'A', sortOrder: 0 }),
          await insertTechStack(h.prisma, { name: 'B', sortOrder: 1 }),
          await insertTechStack(h.prisma, { name: 'C', sortOrder: 2 }),
        ];
        const ids = seeded.map((row) => row.id);

        const responses = await Promise.all([
          h.patch(TECH_STACK_ORDER_PATH, { ids: [...ids].reverse() }),
          h.patch(TECH_STACK_ORDER_PATH, { ids: [ids[1], ids[0], ids[2]] }),
        ]);

        expect(responses.map((response) => response.status)).toEqual([OK, OK]);
        const rows = await storedTechStacks(h.prisma);
        expect(rows.map((row) => row.sortOrder).sort()).toEqual([0, 1, 2]);
      },
    );

    it.each(rounds)('같은 기술스택 삭제 둘 동시(라운드 %i) → 1개 204, 1개 404', async () => {
      const target = await insertTechStack(h.prisma);

      const responses = await Promise.all([
        h.del(techStackPath(target.id)),
        h.del(techStackPath(target.id)),
      ]);

      expect(responses.map(outcomeOf).sort((a, b) => a.status - b.status)).toEqual([
        { status: NO_CONTENT, code: undefined },
        { status: 404, code: 'TECH_STACK_NOT_FOUND' },
      ]);
    });
  });

  // M4-09b 규약 8: 유일 제약은 목록(scope)마다다. 같은 목록의 중복만 409 이고 500 은 없다.
  describe('기술스택 두 목록 동시 실행 (M4-09b)', () => {
    const scopesOf = async () => (await storedScopes(h.prisma)).map(([, scope]) => scope).sort();

    it.each(rounds)(
      '다른 목록에 같은 이름·slug 동시 생성(라운드 %i) → 둘 다 201 이고 목록마다 한 행씩이다',
      async () => {
        const responses = await Promise.all([
          h.post(ADMIN_TECH_STACKS_PATH, { name: 'Go', iconKey: 'go', slug: 'go', scope: 'ABOUT' }),
          h.post(ADMIN_TECH_STACKS_PATH, {
            name: 'Go',
            iconKey: 'go',
            slug: 'go',
            scope: 'PROJECT',
          }),
        ]);

        expect(responses.map((response) => response.status)).toEqual([CREATED, CREATED]);
        expect(await scopesOf()).toEqual(['ABOUT', 'PROJECT']);
      },
    );

    it.each(rounds)(
      '같은 목록에 같은 이름 동시 생성(라운드 %i, 프로젝트 목록) → 1개 201, 1개 409 TECH_STACK_NAME_TAKEN, 500 없음',
      async () => {
        const responses = await Promise.all(
          [1, 2, 3].map(() =>
            h.post(ADMIN_TECH_STACKS_PATH, { name: 'Go', iconKey: 'go', scope: 'PROJECT' }),
          ),
        );

        expect(responses.map(outcomeOf).sort((a, b) => a.status - b.status)).toEqual([
          { status: CREATED, code: undefined },
          { status: CONFLICT, code: 'TECH_STACK_NAME_TAKEN' },
          { status: CONFLICT, code: 'TECH_STACK_NAME_TAKEN' },
        ]);
        expect(await scopesOf()).toEqual(['PROJECT']);
        expect(await eventsOf(h.prisma)).toHaveLength(1);
      },
    );

    it.each(rounds)(
      '두 목록에 자동 slug 가 겹치는 이름을 섞어 동시 생성(라운드 %i) → 모두 201, 목록 안에서만 -2·-3 이 붙는다',
      async () => {
        const names = ['JavaScript', 'JAVASCRIPT', 'Javascript'];
        const calls = (['ABOUT', 'PROJECT'] as const).flatMap((scope) =>
          names.map((name) => h.post(ADMIN_TECH_STACKS_PATH, { name, iconKey: 'js', scope })),
        );

        const responses = await Promise.all(calls);

        expect(responses.map((response) => response.status)).toEqual(calls.map(() => CREATED));
        const bodies = responses.map((response) => response.body as AdminTechStackBody);
        for (const scope of ['ABOUT', 'PROJECT']) {
          const slugs = bodies.filter((body) => body.scope === scope).map((body) => body.slug);
          expect(slugs.sort()).toEqual(['javascript', 'javascript-2', 'javascript-3']);
        }
        expect(await duplicateSortOrders(h.prisma, 'tech_stacks', 'ABOUT')).toEqual([]);
        expect(await duplicateSortOrders(h.prisma, 'tech_stacks', 'PROJECT')).toEqual([]);
      },
    );

    it.each(rounds)(
      '같은 목록의 두 기술을 같은 이름으로 동시 수정(라운드 %i) → 1개 200, 1개 409 TECH_STACK_NAME_TAKEN',
      async () => {
        const [a, b] = [
          await insertProjectTechStack(h.prisma, { name: 'A', slug: 'a' }),
          await insertProjectTechStack(h.prisma, { name: 'B', slug: 'b' }),
        ];

        const responses = await Promise.all([
          h.patch(techStackPath(a.id), { name: 'Same' }),
          h.patch(techStackPath(b.id), { name: 'Same' }),
        ]);

        expect(responses.map(outcomeOf).sort((x, y) => x.status - y.status)).toEqual([
          { status: OK, code: undefined },
          { status: CONFLICT, code: 'TECH_STACK_NAME_TAKEN' },
        ]);
      },
    );

    it.each(rounds)(
      '다른 목록의 두 기술을 같은 이름으로 동시 수정(라운드 %i) → 둘 다 200',
      async () => {
        const about = await insertTechStack(h.prisma, { name: 'A', slug: 'a' });
        const project = await insertProjectTechStack(h.prisma, { name: 'B', slug: 'b' });

        const responses = await Promise.all([
          h.patch(techStackPath(about.id), { name: 'Same', slug: 'same' }),
          h.patch(techStackPath(project.id), { name: 'Same', slug: 'same' }),
        ]);

        expect(responses.map((response) => response.status)).toEqual([OK, OK]);
      },
    );

    it.each(rounds)(
      '두 목록의 순서 변경·생성·삭제 동시(라운드 %i) → 500 없음, 목록마다 sortOrder 중복 없음, 다른 목록은 영향 없음',
      async () => {
        const about = [
          await insertTechStack(h.prisma, { name: 'A1', sortOrder: 0 }),
          await insertTechStack(h.prisma, { name: 'A2', sortOrder: 1 }),
        ];
        const project = [
          await insertProjectTechStack(h.prisma, { name: 'P1', sortOrder: 0 }),
          await insertProjectTechStack(h.prisma, { name: 'P2', sortOrder: 1 }),
          await insertProjectTechStack(h.prisma, { name: 'P3', sortOrder: 2 }),
        ];

        const responses = await Promise.all([
          h.patch(TECH_STACK_ORDER_PATH, { ids: about.map((row) => row.id).reverse() }),
          h.patch(TECH_STACK_ORDER_PATH, {
            scope: 'PROJECT',
            ids: project.map((row) => row.id).reverse(),
          }),
          h.post(ADMIN_TECH_STACKS_PATH, { name: 'P4', iconKey: 'p', scope: 'PROJECT' }),
          h.del(techStackPath(about[0]!.id)),
        ]);

        for (const response of responses) expect(response.status).toBeLessThan(SERVER_ERROR);
        expect(await duplicateSortOrders(h.prisma, 'tech_stacks', 'ABOUT')).toEqual([]);
        expect(await duplicateSortOrders(h.prisma, 'tech_stacks', 'PROJECT')).toEqual([]);
        expect((await scopesOf()).filter((scope) => scope === 'PROJECT')).toHaveLength(4);
      },
    );

    it.each(rounds)(
      '같은 목록의 서로 다른 순서 변경 둘 동시(라운드 %i, 프로젝트 목록) → 둘 다 200 이고 sortOrder 는 0..n-1 한 벌이다',
      async () => {
        const project = [
          await insertProjectTechStack(h.prisma, { name: 'P1', sortOrder: 0 }),
          await insertProjectTechStack(h.prisma, { name: 'P2', sortOrder: 1 }),
          await insertProjectTechStack(h.prisma, { name: 'P3', sortOrder: 2 }),
        ];
        const ids = project.map((row) => row.id);

        const responses = await Promise.all([
          h.patch(TECH_STACK_ORDER_PATH, { scope: 'PROJECT', ids: [...ids].reverse() }),
          h.patch(TECH_STACK_ORDER_PATH, { scope: 'PROJECT', ids: [ids[1], ids[0], ids[2]] }),
        ]);

        expect(responses.map((response) => response.status)).toEqual([OK, OK]);
        expect(await sortOrdersOf(h.prisma, 'tech_stacks', 'PROJECT')).toEqual([0, 1, 2]);
      },
    );
  });

  describe('경력 startedOn·endedOn 동시 수정', () => {
    it.each(rounds)(
      '각각은 맞지만 합치면 역전되는 두 수정 동시(라운드 %i) → 저장된 날짜는 절대 역전되지 않는다(하나는 400)',
      async () => {
        const target = await insertExperience(h.prisma, {
          startedOn: '2024-01-01',
          endedOn: '2024-12-31',
        });

        const [lateStart, earlyEnd] = await Promise.all([
          h.patch(experiencePath(target.id), { startedOn: '2024-10-01' }),
          h.patch(experiencePath(target.id), { endedOn: '2024-03-01' }),
        ]);

        expect([lateStart.status, earlyEnd.status].sort()).toEqual([OK, BAD_REQUEST]);
        const stored = experienceDates((await storedExperiences(h.prisma))[0]!);
        expect(stored.endedOn).not.toBeNull();
        expect((stored.startedOn as string) <= (stored.endedOn as string)).toBe(true);
        expect(await eventsOf(h.prisma)).toHaveLength(1);
      },
    );
  });

  describe('프로필 저장', () => {
    it.each(rounds)(
      '행이 없는 첫 저장 여러 개 동시(라운드 %i) → 모두 200, 행 1개, 사용처는 최종 값의 것 하나뿐이다',
      async () => {
        const medias = await Promise.all(
          Array.from({ length: PROFILE_SAVES }, () => seedMedia(h.prisma)),
        );

        const responses = await Promise.all(
          medias.map((media, index) =>
            h.put(
              ADMIN_PROFILE_PATH,
              profileBody({ name: `저장 ${index}`, avatarUrl: urlOf(media.path) }),
            ),
          ),
        );

        expect(responses.map((response) => response.status)).toEqual(medias.map(() => OK));
        const rows = await h.prisma.profile.findMany();
        expect(rows.map((row) => row.id)).toEqual([PROFILE_ROW_ID]);
        const finalAvatar = rows[0]?.avatarUrl;
        const usages = await h.prisma.mediaUsage.findMany({
          where: { ownerType: 'profile' },
          include: { media: { select: { path: true } } },
        });
        expect(usages.map((usage) => [usage.ownerId, urlOf(usage.media.path)])).toEqual([
          [String(PROFILE_ROW_ID), finalAvatar],
        ]);
        expect(await eventsOf(h.prisma)).toHaveLength(PROFILE_SAVES);
      },
    );
  });

  describe('사용처를 만드는 저장과 그 파일 삭제 (O4)', () => {
    /** 결과가 어느 쪽이든: 사용처 있는 파일은 남고, 지워진 파일의 사용처는 없다. */
    async function expectConsistent(outcome: {
      media: { id: string; path: string };
      removed: { status: number };
      saved: { status: number };
    }) {
      const { media, removed, saved } = outcome;
      const mediaId = media.id;
      const path = media.path;
      expect(saved.status).toBeLessThan(SERVER_ERROR);
      expect(removed.status).toBeLessThan(SERVER_ERROR);
      expect([NO_CONTENT, CONFLICT]).toContain(removed.status);
      const usages = await usagesOfMedia(h.prisma, mediaId);
      const mediaRows = await h.prisma.media.count({ where: { id: mediaId } });
      if (removed.status === NO_CONTENT) {
        expect(mediaRows).toBe(0);
        expect(usages).toEqual([]);
        expect(fileExists(path)).toBe(false);
      } else {
        expect(mediaRows).toBe(1);
        expect(usages.length).toBeGreaterThan(0);
        expect(fileExists(path)).toBe(true);
      }
    }

    it.each(rounds)(
      '프로필 저장과 그 아바타 파일 삭제 동시(라운드 %i) → 둘 중 하나의 일관된 결과, 500·교착 없음',
      async () => {
        const media = await seedMedia(h.prisma, { withFile: true });

        const [saved, removed] = await Promise.all([
          h.put(ADMIN_PROFILE_PATH, profileBody({ avatarUrl: urlOf(media.path) })),
          h.del(mediaPath(media.id)),
        ]);

        expect(saved.status).toBe(OK);
        await expectConsistent({ media, removed, saved });
      },
    );

    it.each(rounds)(
      '경력 생성과 그 로고 파일 삭제 동시(라운드 %i) → 둘 중 하나의 일관된 결과',
      async () => {
        const media = await seedMedia(h.prisma, { withFile: true });

        const [saved, removed] = await Promise.all([
          h.post(ADMIN_EXPERIENCES_PATH, {
            company: 'Acme',
            role: 'r',
            startedOn: '2024-01-01',
            description: 'd',
            logoUrl: urlOf(media.path),
          }),
          h.del(mediaPath(media.id)),
        ]);

        expect(saved.status).toBe(CREATED);
        await expectConsistent({ media, removed, saved });
      },
    );

    it.each(rounds)(
      '경력 로고 교체 수정과 새 로고 파일 삭제 동시(라운드 %i) → 둘 중 하나의 일관된 결과',
      async () => {
        const oldMedia = await seedMedia(h.prisma);
        const newMedia = await seedMedia(h.prisma, { withFile: true });
        const experience = await insertExperience(h.prisma, { logoUrl: urlOf(oldMedia.path) });
        await h.prisma.mediaUsage.create({
          data: { mediaId: oldMedia.id, ownerType: 'experience', ownerId: String(experience.id) },
        });

        const [saved, removed] = await Promise.all([
          h.patch(experiencePath(experience.id), { logoUrl: urlOf(newMedia.path) }),
          h.del(mediaPath(newMedia.id)),
        ]);

        expect(saved.status).toBe(OK);
        await expectConsistent({ media: newMedia, removed, saved });
        expect(await usagesOfMedia(h.prisma, oldMedia.id)).toEqual([]);
      },
    );

    it.each(rounds)(
      '경력 삭제와 그 로고 파일 삭제 동시(라운드 %i) → 경력은 204, 파일은 204 또는 409, 남는 사용처가 없다',
      async () => {
        const media = await seedMedia(h.prisma, { withFile: true });
        const created = await h.post(ADMIN_EXPERIENCES_PATH, {
          company: 'Acme',
          role: 'r',
          startedOn: '2024-01-01',
          description: 'd',
          logoUrl: urlOf(media.path),
        });
        const id = (created.body as AdminExperienceBody).id;

        const [deletedExperience, removed] = await Promise.all([
          h.del(experiencePath(id)),
          h.del(mediaPath(media.id)),
        ]);

        expect(deletedExperience.status).toBe(NO_CONTENT);
        expect([NO_CONTENT, CONFLICT]).toContain(removed.status);
        expect(await usagesOfMedia(h.prisma, media.id)).toEqual([]);
        if (removed.status === NO_CONTENT) {
          expect(await h.prisma.media.count({ where: { id: media.id } })).toBe(0);
        }
      },
    );
  });
});
