import type { Prisma } from '../../generated/prisma/client';
import { slugCandidates, slugify } from './slug';

type Tx = Prisma.TransactionClient;

// 태그 생성 전용 advisory lock 키. Featured 잠금 키(featured-lock.ts)와 값이 달라야 한다.
const TAG_CREATION_LOCK_KEY = 5_730_002n;

// 태그를 쓰는 저장끼리 줄 세운다(트랜잭션이 끝나면 자동 해제). 태그 이름은 대소문자를 구분하지만 slug는
// 소문자로 만들어, 이름 순 처리만으로는 서로 다른 순서로 slug unique 대기가 맞물려 교착할 수 있다.
// 잠금 순서는 Featured → 태그 → 글 행으로 통일한다. 글 행·태그 행을 잡은 뒤에 부르면 순환 대기가 생긴다.
// 자동 slug 재시도(create)는 시도마다 새 트랜잭션이라, 이전 시도가 끝나 잠금이 풀린 뒤 이 잠금을 다시 얻는다.
export async function lockTagCreation(tx: Tx): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${TAG_CREATION_LOCK_KEY}::bigint)`;
}

// 태그 이름 정리(§5.1 저장 공통 처리): 앞뒤 공백 제거, 빈 이름 제외, 정확히 같은 이름은 하나로.
export function normalizeTagNames(names: string[]): string[] {
  const trimmed = names.map((name) => name.trim()).filter((name) => name.length > 0);
  return [...new Set(trimmed)];
}

// 새 태그의 id를 미리 받는다. 한글 이름처럼 slug 재료가 없을 때 `tag-<id>`를 쓰려면 INSERT 전에 id를 알아야 한다.
async function allocateTagId(tx: Tx): Promise<number> {
  const rows = await tx.$queryRaw<Array<{ id: bigint }>>`
    SELECT nextval(pg_get_serial_sequence('"Tag"', 'id')) AS id`;
  return Number(rows[0]!.id);
}

// ON CONFLICT DO NOTHING으로 넣는다. 같은 이름을 동시에 만드는 요청이나 slug 충돌이 오류로 트랜잭션을
// 깨뜨리지 않고 "0행"으로 돌아와, 아래에서 이름 재조회·다음 접미사 시도로 이어진다.
interface NewTag {
  id: number;
  name: string;
  slug: string;
}

async function insertTagIfFree(tx: Tx, { id, name, slug }: NewTag): Promise<boolean> {
  const inserted = await tx.$executeRaw`
    INSERT INTO "Tag" ("id", "name", "slug") VALUES (${id}, ${name}, ${slug})
    ON CONFLICT DO NOTHING`;
  return inserted === 1;
}

async function findTagIdByName(tx: Tx, name: string): Promise<number | null> {
  const tag = await tx.tag.findUnique({ where: { name }, select: { id: true } });
  return tag?.id ?? null;
}

async function createTag(tx: Tx, name: string): Promise<number> {
  const id = await allocateTagId(tx);
  const base = slugify(name) || `tag-${id}`;
  for (const slug of slugCandidates(base)) {
    if (await insertTagIfFree(tx, { id, name, slug })) return id;
    // 0행이면 같은 이름을 다른 요청이 먼저 만들었거나 slug가 이미 쓰인 것이다.
    const existingId = await findTagIdByName(tx, name);
    if (existingId !== null) return existingId;
  }
  throw new Error('unreachable: slug 후보는 끝나지 않는다');
}

async function resolveTagId(tx: Tx, name: string): Promise<number> {
  return (await findTagIdByName(tx, name)) ?? (await createTag(tx, name));
}

// 글의 태그를 주어진 이름 전체로 교체한다. 이름 순으로 처리해, 같은 태그를 서로 다른 순서로 만드는
// 동시 요청끼리 잠금을 엇갈려 잡는 교착을 피한다.
export async function replacePostTags(tx: Tx, postId: number, names: string[]): Promise<void> {
  const tagIds: number[] = [];
  for (const name of [...normalizeTagNames(names)].sort()) {
    tagIds.push(await resolveTagId(tx, name));
  }
  await tx.postTag.deleteMany({ where: { postId } });
  if (tagIds.length === 0) return;
  await tx.postTag.createMany({ data: tagIds.map((tagId) => ({ postId, tagId })) });
}
