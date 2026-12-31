import type request from 'supertest';
import type { Prisma } from '../src/generated/prisma/client';
import {
  HOLDER_TRANSACTION_TIMEOUT_MS,
  inFlight,
  waitForLockWaiters,
} from './fixtures/admin-categories';
import { eventsOf } from './fixtures/admin-posts-app';
import {
  createMediaHarness,
  fileExists,
  imageMarkdown,
  type MediaHarness,
  mediaPath,
  seedMedia,
  urlOf,
  usagesOfMedia,
} from './fixtures/media-app';
import {
  insertProjectTechStack,
  outcomeOf,
  TECH_STACK_ORDER_PATH,
  techStackPath,
} from './fixtures/portfolio';
import {
  ADMIN_PROJECTS_PATH,
  type AdminProjectBody,
  adminProjectPath,
  EXTERNAL_THUMBNAIL,
  insertProject,
  PROJECT_ORDER_PATH,
  projectSortOrders,
  projectState,
  storedLinks,
  storedProject,
} from './fixtures/projects';

// M4-03 동작 규약 5절(L1~L3, 백엔드 §5.8): 실제 병렬 요청. 실제 PostgreSQL.
// 앞부분은 여러 라운드로 겹쳐 어느 쪽이 먼저여도 지켜야 할 불변식을 본다(500·교착 없음).
// 뒷부분은 다른 연결이 잠금을 쥐고 있게 해 "먼저 커밋된 쪽"을 고정하고 진 쪽의 응답을 정확히 본다.

const OK = 200;
const CREATED = 201;
const NO_CONTENT = 204;
const BAD_REQUEST = 400;
const NOT_FOUND = 404;
const CONFLICT = 409;
const UNPROCESSABLE = 422;
const NOT_IMPLEMENTED = 501;
const ROUNDS = 6;
const AUTO_SLUG_COUNT = 5;
const BASE = { title: 'Portfolio Project', summary: '한 줄 소개' };

const byStatus = (a: { status: number }, b: { status: number }) => a.status - b.status;
const hasDuplicates = (values: number[]) => new Set(values).size !== values.length;

describe('프로젝트 동시 실행 (실제 PostgreSQL)', () => {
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
  const create = (body: Record<string, unknown> = {}) =>
    h.post(ADMIN_PROJECTS_PATH, { ...BASE, ...body });
  const update = (id: number, body: Record<string, unknown>) => h.patch(adminProjectPath(id), body);

  describe('slug', () => {
    it.each(rounds)(
      '같은 slug 를 직접 적은 생성 2개(라운드 %i) → 1개 201, 1개 409 PROJECT_SLUG_TAKEN',
      async () => {
        const responses = await Promise.all([create({ slug: 'same' }), create({ slug: 'same' })]);

        expect(responses.map(outcomeOf).sort(byStatus)).toEqual([
          { status: CREATED, code: undefined },
          { status: CONFLICT, code: 'PROJECT_SLUG_TAKEN' },
        ]);
        expect(await h.prisma.project.count()).toBe(1);
      },
    );

    it.each(rounds)(
      '같은 제목의 자동 slug 생성 여러 개(라운드 %i) → 모두 201, slug 는 -2·-3… 으로 다르고 순서도 겹치지 않는다',
      async () => {
        const responses = await Promise.all(
          Array.from({ length: AUTO_SLUG_COUNT }, () => create()),
        );

        expect(responses.map((response) => response.status)).toEqual(responses.map(() => CREATED));
        const slugs = responses.map((response) => (response.body as AdminProjectBody).slug);
        expect(slugs.sort()).toEqual([
          'portfolio-project',
          'portfolio-project-2',
          'portfolio-project-3',
          'portfolio-project-4',
          'portfolio-project-5',
        ]);
        expect(await projectSortOrders(h.prisma)).toEqual([0, 1, 2, 3, 4]);
      },
    );

    it.each(rounds)(
      '두 프로젝트를 같은 slug 로 바꾸는 수정 2개(라운드 %i) → 1개 200, 1개 409',
      async () => {
        const a = await insertProject(h.prisma);
        const b = await insertProject(h.prisma);

        const responses = await Promise.all([
          update(a.id, { slug: 'same' }),
          update(b.id, { slug: 'same' }),
        ]);

        expect(responses.map(outcomeOf).sort(byStatus)).toEqual([
          { status: OK, code: undefined },
          { status: CONFLICT, code: 'PROJECT_SLUG_TAKEN' },
        ]);
        expect(await eventsOf(h.prisma)).toHaveLength(1);
      },
    );
  });

  describe('순서와 생성·삭제', () => {
    it.each(rounds)(
      '순서 변경·생성·삭제 동시(라운드 %i) → 순서는 200 또는 409, 나머지는 성공, sortOrder 중복 없음',
      async () => {
        const seeded = [];
        for (const sortOrder of [0, 1, 2]) {
          seeded.push(await insertProject(h.prisma, { sortOrder }));
        }

        const [reordered, created, deleted] = await Promise.all([
          h.patch(PROJECT_ORDER_PATH, { ids: seeded.map((row) => row.id).reverse() }),
          create(),
          h.del(adminProjectPath(seeded[1]!.id)),
        ]);

        expect([OK, CONFLICT]).toContain(reordered.status);
        if (reordered.status === CONFLICT) {
          expect(reordered.body.code).toBe('PROJECT_ORDER_OUTDATED');
        }
        expect(created.status).toBe(CREATED);
        expect(deleted.status).toBe(NO_CONTENT);
        const orders = await projectSortOrders(h.prisma);
        expect(orders).toHaveLength(3);
        expect(hasDuplicates(orders)).toBe(false);
      },
    );

    it.each(rounds)(
      '서로 다른 순서 변경 2개와 내용 수정 동시(라운드 %i) → 모두 200, 순서는 0..n-1 한 벌이고 수정도 남는다',
      async () => {
        const ids: number[] = [];
        for (const sortOrder of [0, 1, 2]) {
          ids.push((await insertProject(h.prisma, { sortOrder })).id);
        }

        const responses = await Promise.all([
          h.patch(PROJECT_ORDER_PATH, { ids: [...ids].reverse() }),
          h.patch(PROJECT_ORDER_PATH, { ids: [ids[1], ids[0], ids[2]] }),
          update(ids[0]!, { title: '바뀜' }),
        ]);

        expect(responses.map((response) => response.status)).toEqual([OK, OK, OK]);
        expect(await projectSortOrders(h.prisma)).toEqual([0, 1, 2]);
        expect((await storedProject(h.prisma, ids[0]!)).title).toBe('바뀜');
      },
    );

    it.each(rounds)('같은 프로젝트 삭제 2개(라운드 %i) → 1개 204, 1개 404', async () => {
      const target = await insertProject(h.prisma);

      const responses = await Promise.all([
        h.del(adminProjectPath(target.id)),
        h.del(adminProjectPath(target.id)),
      ]);

      expect(responses.map(outcomeOf).sort(byStatus)).toEqual([
        { status: NO_CONTENT, code: undefined },
        { status: NOT_FOUND, code: 'PROJECT_NOT_FOUND' },
      ]);
      expect(await eventsOf(h.prisma)).toHaveLength(1);
    });

    it.each(rounds)(
      '삭제와 기술·썸네일을 넣는 수정 동시(라운드 %i) → 삭제 204, 수정 200 또는 404, 남는 연결·사용처가 없다',
      async () => {
        const media = await seedMedia(h.prisma);
        const stack = await insertProjectTechStack(h.prisma);
        const target = await insertProject(h.prisma);

        const [deleted, updated] = await Promise.all([
          h.del(adminProjectPath(target.id)),
          update(target.id, { thumbnailUrl: urlOf(media.path), techStackIds: [stack.id] }),
        ]);

        expect(deleted.status).toBe(NO_CONTENT);
        expect([OK, NOT_FOUND]).toContain(updated.status);
        const { projects, links, usages, events } = await projectState(h.prisma);
        expect({ projects, links, usages }).toEqual({ projects: [], links: [], usages: [] });
        expect(events).toHaveLength(updated.status === OK ? 2 : 1);
      },
    );
  });

  describe('같은 프로젝트의 동시 수정 (L3)', () => {
    it.each(rounds)(
      '서로 다른 필드를 고친 2개(라운드 %i) → 둘 다 200 이고 둘 다 남는다',
      async () => {
        const stack = await insertProjectTechStack(h.prisma);
        const target = await insertProject(h.prisma, { title: '원래', contentMd: '원래' });

        const responses = await Promise.all([
          update(target.id, { title: '새 제목', techStackIds: [stack.id] }),
          update(target.id, { contentMd: '새 본문', role: 'Backend' }),
        ]);

        expect(responses.map((response) => response.status)).toEqual([OK, OK]);
        expect(await storedProject(h.prisma, target.id)).toMatchObject({
          title: '새 제목',
          contentMd: '새 본문',
          role: 'Backend',
        });
        expect(await storedLinks(h.prisma, target.id)).toEqual([[stack.id, 0]]);
        expect(await eventsOf(h.prisma)).toHaveLength(2);
      },
    );

    it.each(rounds)(
      '같은 필드(제목·본문·기술)를 고친 2개(라운드 %i) → 둘 다 200, 최종 값은 어느 한쪽 전체이고 사용처도 그쪽 것이다',
      async () => {
        const target = await insertProject(h.prisma);
        const versions = [];
        for (const title of ['A', 'B']) {
          const media = await seedMedia(h.prisma);
          const stacks = [
            await insertProjectTechStack(h.prisma),
            await insertProjectTechStack(h.prisma),
          ];
          versions.push({
            title,
            mediaId: media.id,
            contentMd: imageMarkdown(media.path),
            techStackIds: stacks.map((stack) => stack.id),
          });
        }

        const responses = await Promise.all(
          versions.map(({ title, contentMd, techStackIds }) =>
            update(target.id, { title, contentMd, techStackIds }),
          ),
        );

        expect(responses.map((response) => response.status)).toEqual([OK, OK]);
        const stored = await storedProject(h.prisma, target.id);
        const winner = versions.find((version) => version.title === stored.title)!;
        expect(stored.contentMd).toBe(winner.contentMd);
        expect((await storedLinks(h.prisma, target.id)).map(([id]) => id)).toEqual(
          winner.techStackIds,
        );
        const usages = await h.prisma.mediaUsage.findMany();
        expect(usages.map((usage) => usage.mediaId)).toEqual([winner.mediaId]);
      },
    );

    it.each(rounds)(
      '공개 전환과 썸네일 비우기 동시(라운드 %i) → 하나는 200, 하나는 422. 공개인데 썸네일 없는 상태가 남지 않는다',
      async () => {
        const target = await insertProject(h.prisma, { thumbnailUrl: EXTERNAL_THUMBNAIL });

        const responses = await Promise.all([
          update(target.id, { isPublished: true }),
          update(target.id, { thumbnailUrl: null }),
        ]);

        expect(responses.map(outcomeOf).sort(byStatus)).toEqual([
          { status: OK, code: undefined },
          { status: UNPROCESSABLE, code: 'THUMBNAIL_REQUIRED' },
        ]);
        const stored = await storedProject(h.prisma, target.id);
        expect(stored.isPublished && stored.thumbnailUrl === null).toBe(false);
        expect(await eventsOf(h.prisma)).toHaveLength(1);
      },
    );

    it.each(rounds)(
      '합치면 날짜가 역전되는 수정 2개(라운드 %i) → 하나는 200, 하나는 400',
      async () => {
        const target = await insertProject(h.prisma, {
          startedOn: '2024-01-01',
          endedOn: '2024-12-31',
        });

        const responses = await Promise.all([
          update(target.id, { startedOn: '2024-10-01' }),
          update(target.id, { endedOn: '2024-03-01' }),
        ]);

        expect(responses.map(outcomeOf).sort(byStatus)).toEqual([
          { status: OK, code: undefined },
          { status: BAD_REQUEST, code: 'VALIDATION_FAILED' },
        ]);
        const { startedOn, endedOn } = await storedProject(h.prisma, target.id);
        expect(startedOn!.getTime()).toBeLessThanOrEqual(endedOn!.getTime());
      },
    );
  });

  describe('저장과 기술스택·파일 삭제 (L2)', () => {
    it.each(rounds)(
      '생성·수정과 그 기술스택 삭제 동시(라운드 %i) → 삭제 204, 저장은 성공 또는 400, 끊긴 연결이 없다',
      async () => {
        const kept = await insertProjectTechStack(h.prisma);
        const removed = await insertProjectTechStack(h.prisma);
        const target = await insertProject(h.prisma, { techStackIds: [removed.id] });
        const techStackIds = [removed.id, kept.id];

        const [created, updated, deleted] = await Promise.all([
          create({ techStackIds }),
          update(target.id, { title: '바뀜', techStackIds }),
          h.del(techStackPath(removed.id)),
        ]);

        expect(deleted.status).toBe(NO_CONTENT);
        expect([CREATED, BAD_REQUEST]).toContain(created.status);
        expect([OK, BAD_REQUEST]).toContain(updated.status);
        for (const response of [created, updated]) {
          if (response.status === BAD_REQUEST) expect(response.body.code).toBe('VALIDATION_FAILED');
        }
        // 저장이 먼저였으면 삭제의 CASCADE 가 연결을 지웠고, 삭제가 먼저였으면 저장이 거부됐다.
        const expectedLinks = updated.status === OK ? [[kept.id, 1]] : [];
        expect(await storedLinks(h.prisma, target.id)).toEqual(expectedLinks);
        expect(await h.prisma.projectTechStack.count({ where: { techStackId: removed.id } })).toBe(
          0,
        );
      },
    );

    it.each(rounds)(
      '같은 기술들을 반대 순서로 저장하는 두 프로젝트와 두 기술스택 삭제 동시(라운드 %i) → 교착·500 없음',
      async () => {
        const stacks = [
          await insertProjectTechStack(h.prisma),
          await insertProjectTechStack(h.prisma),
        ];
        const ids = stacks.map((stack) => stack.id);
        const first = await insertProject(h.prisma, { techStackIds: ids });
        const second = await insertProject(h.prisma, { techStackIds: [...ids].reverse() });

        const [savedFirst, savedSecond, ...deletions] = await Promise.all([
          update(first.id, { techStackIds: [...ids].reverse() }),
          update(second.id, { techStackIds: ids }),
          ...ids.map((id) => h.del(techStackPath(id))),
        ]);

        for (const saved of [savedFirst, savedSecond]) {
          expect([OK, BAD_REQUEST]).toContain(saved.status);
        }
        expect(deletions.map((response) => response.status)).toEqual([NO_CONTENT, NO_CONTENT]);
        expect(await h.prisma.projectTechStack.count()).toBe(0);
      },
    );

    it.each(
      rounds.flatMap((round) => [
        { round, field: '썸네일', bodyWith: (path: string) => ({ thumbnailUrl: urlOf(path) }) },
        { round, field: '본문', bodyWith: (path: string) => ({ contentMd: imageMarkdown(path) }) },
      ]),
    )(
      '$field 저장과 그 파일 삭제 동시(라운드 $round) → 저장 200, 파일은 지워졌거나 사용처와 함께 남는다',
      async ({ bodyWith }) => {
        const media = await seedMedia(h.prisma, { withFile: true });
        const target = await insertProject(h.prisma);

        const [saved, removed] = await Promise.all([
          update(target.id, bodyWith(media.path)),
          h.del(mediaPath(media.id)),
        ]);

        expect(saved.status).toBe(OK);
        expect([NO_CONTENT, CONFLICT]).toContain(removed.status);
        const isKept = removed.status === CONFLICT;
        expect(await h.prisma.media.count()).toBe(isKept ? 1 : 0);
        expect(fileExists(media.path)).toBe(isKept);
        expect(await usagesOfMedia(h.prisma, media.id)).toEqual(
          isKept ? [{ ownerType: 'project', ownerId: String(target.id) }] : [],
        );
      },
    );
  });

  describe('프로젝트·기술스택·파일 변경을 한꺼번에 섞는다 (L2)', () => {
    it.each(rounds)(
      '저장·생성·순서·삭제와 기술스택 수정·순서·삭제, 파일 삭제 동시(라운드 %i) → 교착·500 없음, 끊긴 연결·사용처 없음',
      async () => {
        const stacks = [];
        const medias = [];
        for (let index = 0; index < 3; index += 1) {
          stacks.push(await insertProjectTechStack(h.prisma, { sortOrder: index }));
          medias.push(await seedMedia(h.prisma, { withFile: true }));
        }
        const stackIds = stacks.map((stack) => stack.id);
        const projects = [];
        for (const sortOrder of [0, 1, 2]) {
          projects.push(await insertProject(h.prisma, { sortOrder, techStackIds: stackIds }));
        }
        const [first, second, third] = projects.map((project) => project.id) as [
          number,
          number,
          number,
        ];
        const reversedStacks = [...stackIds].reverse();
        const contentMd = medias.map((media) => imageMarkdown(media.path)).join('\n\n');
        const reversedContent = [...medias]
          .reverse()
          .map((media) => imageMarkdown(media.path))
          .join('\n\n');

        const responses = await Promise.all([
          update(first, { slug: 'mixed', contentMd, techStackIds: reversedStacks }),
          update(second, {
            slug: 'mixed',
            contentMd: reversedContent,
            techStackIds: [stackIds[2]],
          }),
          update(first, { title: '바뀜', techStackIds: stackIds.slice(1) }),
          create({ title: 'Mixed', contentMd, techStackIds: reversedStacks }),
          h.patch(PROJECT_ORDER_PATH, { ids: [third, second, first] }),
          h.del(adminProjectPath(third)),
          h.patch(techStackPath(stackIds[1]!), { name: 'Renamed', slug: 'renamed' }),
          h.patch(TECH_STACK_ORDER_PATH, { ids: reversedStacks }),
          h.del(techStackPath(stackIds[0]!)),
          h.del(mediaPath(medias[0]!.id)),
          h.del(mediaPath(medias[2]!.id)),
        ]);

        const ALLOWED = [OK, CREATED, NO_CONTENT, BAD_REQUEST, CONFLICT];
        for (const response of responses) expect(ALLOWED).toContain(response.status);
        const { links, usages } = await projectState(h.prisma);
        const projectIds = (await h.prisma.project.findMany()).map((project) => project.id);
        expect(projectIds).not.toContain(third);
        for (const usage of usages) expect(projectIds).toContain(Number(usage.ownerId));
        expect(links.map((link) => link.techStackId)).not.toContain(stackIds[0]);
        expect(hasDuplicates(await projectSortOrders(h.prisma))).toBe(false);
      },
    );
  });

  describe('먼저 커밋된 쪽을 고정한 경우', () => {
    /** 다른 연결이 holdWork 를 커밋하지 않은 채 요청을 보내고, 요청이 잠금을 기다리는 것을 본 뒤 커밋한다. */
    async function sendWhileHolding(
      holdWork: (tx: Prisma.TransactionClient) => Promise<unknown>,
      send: () => request.Test,
    ): Promise<request.Response> {
      const { pending, requestWaited } = await h.prisma.$transaction(
        async (tx) => {
          await holdWork(tx);
          const inFlightRequest = inFlight(send());
          // Promise 를 그대로 돌려주면 커밋 전에 응답을 기다리게 되므로 객체에 담는다.
          return { pending: inFlightRequest, requestWaited: await waitForLockWaiters(h.prisma) };
        },
        { timeout: HOLDER_TRANSACTION_TIMEOUT_MS },
      );
      const response = await pending;
      // 구현 전에는 501 로 바로 끝나 기다리지 않는다. 실패 이유가 드러나도록 상태를 먼저 본다.
      expect(response.status).not.toBe(NOT_IMPLEMENTED);
      expect(requestWaited).toBe(true);
      return response;
    }

    it.each([
      ['수정', (id: number, techStackIds: number[]) => () => update(id, { techStackIds })],
      ['생성', (_id: number, techStackIds: number[]) => () => create({ techStackIds })],
    ])(
      '기술스택이 먼저 지워지면 %s은 외래 키 오류(500)가 아니라 400 이고 DB 는 그대로다',
      async (_label, sendWith) => {
        const kept = await insertProjectTechStack(h.prisma);
        const removed = await insertProjectTechStack(h.prisma);
        const target = await insertProject(h.prisma, { techStackIds: [kept.id] });
        const before = await projectState(h.prisma);

        const response = await sendWhileHolding(
          (tx) => tx.techStack.delete({ where: { id: removed.id } }),
          sendWith(target.id, [kept.id, removed.id]),
        );

        expect(outcomeOf(response)).toEqual({ status: BAD_REQUEST, code: 'VALIDATION_FAILED' });
        expect(await projectState(h.prisma)).toEqual(before);
      },
    );

    it('썸네일 비우기가 먼저 커밋되면 기다리던 공개 전환은 새 값으로 검사해 422 다', async () => {
      const target = await insertProject(h.prisma, { thumbnailUrl: EXTERNAL_THUMBNAIL });

      const response = await sendWhileHolding(
        (tx) => tx.project.update({ where: { id: target.id }, data: { thumbnailUrl: null } }),
        () => update(target.id, { isPublished: true }),
      );

      expect(outcomeOf(response)).toEqual({ status: UNPROCESSABLE, code: 'THUMBNAIL_REQUIRED' });
      expect((await storedProject(h.prisma, target.id)).isPublished).toBe(false);
    });

    it('프로젝트가 먼저 지워지면 기다리던 수정은 404 PROJECT_NOT_FOUND 다', async () => {
      const target = await insertProject(h.prisma);

      const response = await sendWhileHolding(
        (tx) => tx.project.delete({ where: { id: target.id } }),
        () => update(target.id, { title: '바뀜' }),
      );

      expect(outcomeOf(response)).toEqual({ status: NOT_FOUND, code: 'PROJECT_NOT_FOUND' });
    });

    describe('다른 저장이 같은 slug 를 먼저 커밋한다', () => {
      const takeSlug = (slug: string) => (tx: Prisma.TransactionClient) =>
        tx.project.create({ data: { ...BASE, slug } });

      it.each([
        ['생성', () => () => create({ slug: 'race' })],
        ['수정', (id: number) => () => update(id, { slug: 'race' })],
      ])(
        '직접 적은 slug 의 %s은 500 이 아니라 409 PROJECT_SLUG_TAKEN 이다',
        async (_l, sendWith) => {
          const target = await insertProject(h.prisma, { slug: 'target' });

          const response = await sendWhileHolding(takeSlug('race'), sendWith(target.id));

          expect(outcomeOf(response)).toEqual({ status: CONFLICT, code: 'PROJECT_SLUG_TAKEN' });
          expect((await storedProject(h.prisma, target.id)).slug).toBe('target');
          expect(await eventsOf(h.prisma)).toEqual([]);
        },
      );

      it('자동 slug 생성은 다음 번호로 다시 시도해 201 이다', async () => {
        const response = await sendWhileHolding(takeSlug('portfolio-project'), () => create());

        expect(response.status).toBe(CREATED);
        expect(response.body.slug).toBe('portfolio-project-2');
      });
    });
  });
});
