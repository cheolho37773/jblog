import { Prisma, type TechStackScope } from '../../generated/prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import type { Tx } from '../admin-posts/admin-post-transaction';
import { toAdminExperience, toAdminTechStack } from './portfolio-mapper';
import type { AdminExperienceDto, AdminTechStackDto } from './dto/portfolio-response.dto';

export type PortfolioDb = Tx | PrismaService;

// id 컬럼은 1부터 시작하는 int4다. 범위를 벗어난 id는 DB가 "범위 초과" 오류를 내 500이 되므로, 어떤 행도 가질 수 없는 id로 보고 없는 것으로 다룬다.
const MAX_ROW_ID = 2_147_483_647;
export const isPossibleRowId = (id: number): boolean => id >= 1 && id <= MAX_ROW_ID;

// 구조(생성·순서·삭제) 전용 advisory lock 번호. 5_730_001~004(Featured·태그·slug·카테고리)와 겹치지 않는다.
const TECH_STACK_STRUCTURE_LOCK_ID = 5_730_005n;
const EXPERIENCE_STRUCTURE_LOCK_ID = 5_730_006n;
const PROFILE_SAVE_LOCK_ID = 5_730_007n;

// 잠금 순서는 모두 "구조 잠금 → 콘텐츠 행 → media 행(id 순)"이다(규약 O4). 트랜잭션이 끝나면 자동 해제된다.
export async function lockTechStackStructure(tx: Tx): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${TECH_STACK_STRUCTURE_LOCK_ID}::bigint)`;
}

export async function lockExperienceStructure(tx: Tx): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${EXPERIENCE_STRUCTURE_LOCK_ID}::bigint)`;
}

// 프로필은 행이 없는 첫 저장도 줄 세워야 해서 행 잠금 대신 advisory 잠금을 쓴다(규약 O3).
export async function lockProfileSave(tx: Tx): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${PROFILE_SAVE_LOCK_ID}::bigint)`;
}

export function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

// ---------- 기술스택 ----------

const TECH_STACK_ORDER = [{ sortOrder: 'asc' }, { id: 'asc' }] as const;
const WITH_PROJECT_COUNT = { _count: { select: { projects: true } } } as const;

export async function listAdminTechStacks(
  db: PortfolioDb,
  scope: TechStackScope,
): Promise<AdminTechStackDto[]> {
  const rows = await db.techStack.findMany({
    where: { scope },
    include: WITH_PROJECT_COUNT,
    orderBy: [...TECH_STACK_ORDER],
  });
  return rows.map(toAdminTechStack);
}

export async function findAdminTechStack(
  db: PortfolioDb,
  id: number,
): Promise<AdminTechStackDto | null> {
  const row = await db.techStack.findUnique({ where: { id }, include: WITH_PROJECT_COUNT });
  return row === null ? null : toAdminTechStack(row);
}

// 수정할 행을 FOR UPDATE로 잠근다. 같은 행의 동시 수정을 줄 세우고, 그사이 삭제되면 false다.
export async function lockTechStackRow(tx: Tx, id: number): Promise<boolean> {
  if (!isPossibleRowId(id)) return false;
  const rows = await tx.$queryRaw<Array<{ id: number }>>`
    SELECT id FROM tech_stacks WHERE id = ${id} FOR UPDATE`;
  return rows.length > 0;
}

// 이름·slug는 목록(scope) 안에서만 유일하다. 앞뒤 공백을 뺀 뒤 정확히 같은 문자열을 중복으로 본다(DB 유일 제약과 같다, 대소문자 구분).
export async function isTechStackNameTaken(
  db: PortfolioDb,
  { scope, name }: { scope: TechStackScope; name: string },
  exceptId?: number,
): Promise<boolean> {
  const found = await db.techStack.findFirst({
    where: { scope, name, ...(exceptId !== undefined && { id: { not: exceptId } }) },
    select: { id: true },
  });
  return found !== null;
}

export async function isTechStackSlugTaken(
  db: PortfolioDb,
  { scope, slug }: { scope: TechStackScope; slug: string },
  exceptId?: number,
): Promise<boolean> {
  const found = await db.techStack.findFirst({
    where: { scope, slug, ...(exceptId !== undefined && { id: { not: exceptId } }) },
    select: { id: true },
  });
  return found !== null;
}

// base와 base-N 꼴로 이미 쓰인 기술스택 slug.
export async function techStackSlugsLike(
  tx: Tx,
  scope: TechStackScope,
  base: string,
): Promise<Set<string>> {
  const rows = await tx.techStack.findMany({
    where: { scope, OR: [{ slug: base }, { slug: { startsWith: `${base}-` } }] },
    select: { slug: true },
  });
  return new Set(rows.map((row) => row.slug));
}

export async function allocateTechStackId(tx: Tx): Promise<number> {
  const rows = await tx.$queryRaw<Array<{ id: bigint }>>`
    SELECT nextval(pg_get_serial_sequence('tech_stacks', 'id')) AS id`;
  return Number(rows[0]!.id);
}

// 새 항목은 자기 목록의 맨 뒤(최댓값 + 1). 없으면 0부터 시작한다.
export async function nextTechStackSortOrder(tx: Tx, scope: TechStackScope): Promise<number> {
  const { _max } = await tx.techStack.aggregate({ where: { scope }, _max: { sortOrder: true } });
  return _max.sortOrder === null ? 0 : _max.sortOrder + 1;
}

// ---------- 경력 ----------

const EXPERIENCE_ORDER = [{ sortOrder: 'asc' }, { startedOn: 'desc' }, { id: 'asc' }] as const;

export async function listAdminExperiences(db: PortfolioDb): Promise<AdminExperienceDto[]> {
  const rows = await db.experience.findMany({ orderBy: [...EXPERIENCE_ORDER] });
  return rows.map(toAdminExperience);
}

export async function findAdminExperience(
  db: PortfolioDb,
  id: number,
): Promise<AdminExperienceDto | null> {
  const row = await db.experience.findUnique({ where: { id } });
  return row === null ? null : toAdminExperience(row);
}

export async function lockExperienceRow(tx: Tx, id: number): Promise<boolean> {
  if (!isPossibleRowId(id)) return false;
  const rows = await tx.$queryRaw<Array<{ id: number }>>`
    SELECT id FROM experiences WHERE id = ${id} FOR UPDATE`;
  return rows.length > 0;
}

export async function nextExperienceSortOrder(tx: Tx): Promise<number> {
  const { _max } = await tx.experience.aggregate({ _max: { sortOrder: true } });
  return _max.sortOrder === null ? 0 : _max.sortOrder + 1;
}

// ---------- 순서 ----------

export function isSameIdSet(requested: number[], current: number[]): boolean {
  const currentIds = new Set(current);
  return requested.length === currentIds.size && requested.every((id) => currentIds.has(id));
}
