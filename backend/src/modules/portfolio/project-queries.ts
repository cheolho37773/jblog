import { isPossibleRowId } from '../../common/db/int4';
import { Prisma } from '../../generated/prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import type { Tx } from '../admin-posts/admin-post-transaction';
import type {
  AdminProjectDto,
  AdminProjectListItemDto,
  AdminProjectTechStackDto,
} from './dto/portfolio-response.dto';
import type { PortfolioDb } from './portfolio-queries';
import { toAdminProject, toAdminProjectListItem } from './project-mapper';

// 프로젝트 구조(생성·순서·삭제) 전용 advisory lock 번호. 5_730_001~007(글·카테고리·기술스택·경력·프로필)과 겹치지 않는다.
const PROJECT_STRUCTURE_LOCK_ID = 5_730_008n;

export const PROJECT_ORDER = [
  { sortOrder: 'asc' },
  { id: 'asc' },
] satisfies Prisma.ProjectOrderByWithRelationInput[];

// ---------- 잠금 ----------
// 잠금 순서: 구조 잠금 → 프로젝트 행 → tech_stacks 행(id 순) → media 행(id 순) (규약 L2).

export async function lockProjectStructure(tx: Tx): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${PROJECT_STRUCTURE_LOCK_ID}::bigint)`;
}

// 같은 행의 동시 수정을 줄 세우고, 그사이 삭제되면 false다.
export async function lockProjectRow(tx: Tx, id: number): Promise<boolean> {
  if (!isPossibleRowId(id)) return false;
  const rows = await tx.$queryRaw<Array<{ id: number }>>`
    SELECT id FROM projects WHERE id = ${id} FOR UPDATE`;
  return rows.length > 0;
}

// 연결할 기술스택을 삭제되지 않게 잠그고 모두 있는지 알려 준다. 프로젝트용(PROJECT) 목록의 기술만 연결할 수 있어
// About용 기술은 없는 것으로 센다. 연결을 넣기 전에 잠가야 동시 삭제가
// 외래 키 오류(500)로 드러나지 않는다. id 순으로 잠가 저장끼리 엇갈려 기다리지 않게 한다.
export async function lockTechStacksForLink(tx: Tx, ids: number[]): Promise<boolean> {
  if (ids.length === 0) return true;
  if (!ids.every(isPossibleRowId)) return false;
  const rows = await tx.$queryRaw<Array<{ id: number }>>`
    SELECT id FROM tech_stacks WHERE id = ANY(${ids}::int[]) AND scope = 'PROJECT' ORDER BY id FOR KEY SHARE`;
  return rows.length === ids.length;
}

// ---------- 조회 ----------

// 여러 쿼리를 한 시점에서 읽는다(규약 P5, 백엔드 §5.8). REPEATABLE READ는 첫 쿼리의 스냅샷을 끝까지 유지한다.
export function readInSnapshot<T>(prisma: PrismaService, read: (tx: Tx) => Promise<T>): Promise<T> {
  return prisma.$transaction(
    async (tx) => {
      // Prisma는 읽기 전용 옵션이 없어 PostgreSQL 명령으로 설정한다. 첫 쿼리 전에 해야 한다.
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      return read(tx);
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
  );
}

type LinkedTechStackRow = AdminProjectTechStackDto & { projectId: number };

// 프로젝트별 기술을 고른 순서로 읽는다. Prisma의 관계 조회는 연결과 기술을 따로 읽어서, 그사이 기술스택이
// 지워지면 "필수 관계가 없음" 오류(500)가 난다. 그래서 조인 한 문장으로 읽는다.
export async function techStacksByProject(
  db: PortfolioDb,
  projectIds: number[],
): Promise<Map<number, AdminProjectTechStackDto[]>> {
  const stacksByProject = new Map<number, AdminProjectTechStackDto[]>(
    projectIds.map((id) => [id, []]),
  );
  if (projectIds.length === 0) return stacksByProject;
  const rows = await db.$queryRaw<LinkedTechStackRow[]>`
    SELECT link.project_id AS "projectId", stack.id, stack.name, stack.slug,
           stack.icon_key AS "iconKey"
      FROM project_tech_stacks link
      JOIN tech_stacks stack ON stack.id = link.tech_stack_id
     WHERE link.project_id = ANY(${projectIds}::int[])
       AND stack.scope = 'PROJECT'
     ORDER BY link.sort_order, link.tech_stack_id`;
  for (const { projectId, ...stack } of rows) stacksByProject.get(projectId)!.push(stack);
  return stacksByProject;
}

export async function techStacksOfProject(
  db: PortfolioDb,
  projectId: number,
): Promise<AdminProjectTechStackDto[]> {
  return (await techStacksByProject(db, [projectId])).get(projectId)!;
}

export async function listAdminProjects(db: PortfolioDb): Promise<AdminProjectListItemDto[]> {
  const rows = await db.project.findMany({ omit: { contentMd: true }, orderBy: PROJECT_ORDER });
  return rows.map(toAdminProjectListItem);
}

export async function findAdminProject(tx: Tx, id: number): Promise<AdminProjectDto | null> {
  if (!isPossibleRowId(id)) return null;
  const row = await tx.project.findUnique({ where: { id } });
  return row === null ? null : toAdminProject(row, await techStacksOfProject(tx, id));
}

// 공개 여부와 관계없이 모든 프로젝트와 비교한다. 자기 자신(exceptId)과 같은 값은 중복이 아니다.
export async function isProjectSlugTaken(
  db: PortfolioDb,
  slug: string,
  exceptId?: number,
): Promise<boolean> {
  const found = await db.project.findFirst({
    where: { slug, ...(exceptId !== undefined && { id: { not: exceptId } }) },
    select: { id: true },
  });
  return found !== null;
}

// ---------- 저장 ----------

export async function allocateProjectId(tx: Tx): Promise<number> {
  const rows = await tx.$queryRaw<Array<{ id: bigint }>>`
    SELECT nextval(pg_get_serial_sequence('projects', 'id')) AS id`;
  return Number(rows[0]!.id);
}

// 새 항목은 맨 뒤(최댓값 + 1). 없으면 0부터 시작한다.
export async function nextProjectSortOrder(tx: Tx): Promise<number> {
  const { _max } = await tx.project.aggregate({ _max: { sortOrder: true } });
  return _max.sortOrder === null ? 0 : _max.sortOrder + 1;
}

// 배열 순서대로 0부터 다시 매긴다. 내용 변경이 아니므로 updated_at은 건드리지 않는다(규약 A10).
export async function saveProjectOrder(tx: Tx, ids: number[]): Promise<void> {
  await tx.$executeRaw`
    UPDATE projects SET sort_order = ordered.position - 1
      FROM unnest(${ids}::int[]) WITH ORDINALITY AS ordered(id, position)
     WHERE projects.id = ordered.id`;
}

// 연결 전체를 배열 순서대로 바꾼다. 기술스택은 lockTechStacksForLink로 먼저 잠가 둔다.
export async function replaceTechStackLinks(
  tx: Tx,
  projectId: number,
  techStackIds: number[],
): Promise<void> {
  await tx.projectTechStack.deleteMany({ where: { projectId } });
  await tx.projectTechStack.createMany({
    data: techStackIds.map((techStackId, sortOrder) => ({ projectId, techStackId, sortOrder })),
  });
}
