import type request from 'supertest';
import {
  HOLDER_TRANSACTION_TIMEOUT_MS,
  inFlight,
  waitForLockWaiters,
} from './fixtures/admin-categories';
import { createHarness, type Harness } from './fixtures/admin-posts-app';
import { INTERNAL_KEY_HEADER_NAME, TEST_INTERNAL_KEY } from './fixtures/internal-key';
import { insertProjectTechStack } from './fixtures/portfolio';
import {
  adminProjectPath,
  insertProject,
  internalProjectPath,
  publicProjectPath,
} from './fixtures/projects';

// M4-03 규약 P5(백엔드 §5.8 "상세 응답"): 상세의 메타·원문·기술은 한 시점의 값이다. 실제 PostgreSQL.
//
// 방법: 다른 연결이 기술 쪽 표를 ACCESS EXCLUSIVE 로 잠근 채 상세를 부른다. 조회는 프로젝트 행을 읽은 뒤
// 기술을 읽으려다 멈춘다. 그사이 본문·기술을 함께 바꿔 커밋하면, 트랜잭션 없이 나눠 읽는 구현은
// "이전 메타 + 새 기술"을 섞어 준다. 응답 전체가 변경 전 또는 변경 후와 정확히 같아야 통과한다
// (어느 시점이든 한 시점이면 되므로 단일 쿼리 구현도 받아들인다).

const OK = 200;
const SLUG = 'target';
const BLOCKED_TABLES = ['project_tech_stacks', 'tech_stacks'] as const;
const STRESS_ROUNDS = 25;

describe('프로젝트 상세의 한 시점 읽기 (실제 PostgreSQL)', () => {
  let h: Harness;
  let projectId: number;
  let oldStackIds: number[];
  let newStackIds: number[];

  beforeAll(async () => {
    h = await createHarness();
  });
  afterAll(async () => {
    await h?.close();
  });
  beforeEach(async () => {
    await h.reset();
    const insertPair = async (names: string[]) => {
      const rows = [];
      for (const name of names)
        rows.push(await insertProjectTechStack(h.prisma, { name, slug: name }));
      return rows.map((row) => row.id);
    };
    oldStackIds = await insertPair(['old-a', 'old-b']);
    newStackIds = await insertPair(['new-a', 'new-b']);
    const project = await insertProject(h.prisma, {
      slug: SLUG,
      title: '이전 제목',
      contentMd: '이전 본문',
      isPublished: true,
      techStackIds: oldStackIds,
    });
    projectId = project.id;
  });

  const READERS: [string, () => request.Test][] = [
    ['공개 상세', () => h.anonymous().get(publicProjectPath(SLUG))],
    [
      '내부 상세',
      () =>
        h
          .anonymous()
          .get(internalProjectPath(SLUG))
          .set(INTERNAL_KEY_HEADER_NAME, TEST_INTERNAL_KEY),
    ],
  ];
  const cases = READERS.flatMap(([label, read]) =>
    BLOCKED_TABLES.map((table) => ({ label, read, table })),
  );

  it.each(cases)(
    '$label: 조회가 $table 앞에서 멈춘 사이 본문·기술이 함께 바뀌어도 응답은 한 시점이다',
    async ({ read, table }) => {
      const before = await read();
      expect(before.status).toBe(OK);

      const { pending, readerWaited } = await h.prisma.$transaction(
        async (tx) => {
          await tx.$executeRawUnsafe(`LOCK TABLE "${table}" IN ACCESS EXCLUSIVE MODE`);
          const inFlightRead = inFlight(read());
          const waited = await waitForLockWaiters(h.prisma);
          await tx.project.update({
            where: { id: projectId },
            data: { title: '새 제목', contentMd: '새 본문' },
          });
          // 연결까지 읽고 tech_stacks 앞에서 멈춘 조회도 섞임이 드러나도록 이전 기술의 값도 바꾼다.
          await tx.techStack.updateMany({
            where: { id: { in: oldStackIds } },
            data: { iconKey: 'changed' },
          });
          await tx.projectTechStack.deleteMany({ where: { projectId } });
          await tx.projectTechStack.createMany({
            data: newStackIds.map((techStackId, sortOrder) => ({
              projectId,
              techStackId,
              sortOrder,
            })),
          });
          // Promise 를 그대로 돌려주면 커밋 전에 응답을 기다리게 되므로 객체에 담는다.
          return { pending: inFlightRead, readerWaited: waited };
        },
        { timeout: HOLDER_TRANSACTION_TIMEOUT_MS },
      );
      const during = await pending;
      const after = await read();

      expect(readerWaited).toBe(true);
      expect(during.status).toBe(OK);
      expect(after.body).not.toEqual(before.body);
      expect([before.body, after.body]).toContainEqual(during.body);
    },
  );

  it('본문·기술을 함께 바꾸는 저장과 상세 조회를 계속 겹쳐도 섞인 응답이 없다', async () => {
    const read = () => READERS[1]![1]();
    const VERSIONS = [
      { title: '제목 0', contentMd: '본문 0', techStackIds: oldStackIds },
      { title: '제목 1', contentMd: '본문 1', techStackIds: newStackIds },
    ];
    const SLUGS_BY_TITLE: Record<string, { contentMd: string; slugs: string[] }> = {
      '제목 0': { contentMd: '본문 0', slugs: ['old-a', 'old-b'] },
      '제목 1': { contentMd: '본문 1', slugs: ['new-a', 'new-b'] },
    };
    expect((await h.patch(adminProjectPath(projectId), VERSIONS[0])).status).toBe(OK);

    for (let round = 1; round <= STRESS_ROUNDS; round += 1) {
      const [saved, ...reads] = await Promise.all([
        h.patch(adminProjectPath(projectId), VERSIONS[round % VERSIONS.length]),
        read(),
        read(),
        read(),
      ]);

      expect(saved.status).toBe(OK);
      for (const response of reads) {
        expect(response.status).toBe(OK);
        const { title, contentMd, techStacks } = response.body.project as {
          title: string;
          contentMd: string;
          techStacks: { slug: string }[];
        };
        expect({ contentMd, slugs: techStacks.map((stack) => stack.slug) }).toEqual(
          SLUGS_BY_TITLE[title],
        );
      }
    }
  });
});
