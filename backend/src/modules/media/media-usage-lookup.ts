import { POSTGRES_INT_MAX } from '../../common/db/int4';
import type { Prisma } from '../../generated/prisma/client';
import {
  MEDIA_OWNER_TYPES,
  type MediaOwnerType,
  type MediaUsageDto,
  type MediaUsageItemDto,
} from './dto/media.dto';

type Client = Prisma.TransactionClient;
type Usage = { ownerType: string; ownerId: string };

// 사용처 보기의 종류 순서(백엔드 §5.5). 삭제 거부 목록의 정렬과는 다르다.
const OWNER_TYPE_ORDER: readonly MediaOwnerType[] = MEDIA_OWNER_TYPES;
const INT_ID = /^(0|[1-9]\d*)$/;
const UUID_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const korean = new Intl.Collator('ko');

// 추적된 사용처(MediaUsage)와, 글·작업본 텍스트에 파일 UUID가 들어 있는 곳의 합집합(중복 없음).
// 추적이 놓친 URL 표기(백틱 코드, 직접 입력한 파일명 등)가 있어도 삭제로 링크가 깨지지 않게 하는 안전장치다.
export async function findAllUsages(
  tx: Client,
  id: string,
  path: string,
): Promise<MediaUsageDto[]> {
  const tracked = await tx.mediaUsage.findMany({
    where: { mediaId: id },
    select: { ownerType: true, ownerId: true },
  });
  const byUuid = await findUsagesByUuid(tx, path);
  const unique = new Map<string, Usage>();
  for (const usage of [...tracked, ...byUuid]) {
    unique.set(`${usage.ownerType}:${usage.ownerId}`, usage);
  }
  return [...unique.values()].sort(
    (a, b) => a.ownerType.localeCompare(b.ownerType) || a.ownerId.localeCompare(b.ownerId),
  ) as MediaUsageDto[];
}

// 사용처 보기: 삭제 거부와 같은 대상에 이름을 붙여 화면 순서로 돌려준다. 이름은 종류마다 한 번에 묶어 읽는다.
export async function listUsageItems(
  client: Client,
  id: string,
  path: string,
): Promise<MediaUsageItemDto[]> {
  const usages = await findAllUsages(client, id, path);
  const names = await findOwnerNames(client, usages);
  const items = usages.map((usage) => ({
    ownerType: usage.ownerType,
    ownerId: usage.ownerId,
    title: names.get(ownerKey(usage))?.title ?? null,
    postId: names.get(ownerKey(usage))?.postId ?? null,
  }));
  return items.sort(compareItems);
}

interface OwnerName {
  title: string;
  postId: number | null;
}

function ownerKey(usage: Usage): string {
  return `${usage.ownerType}:${usage.ownerId}`;
}

// 대상 행이 없거나 ID 형식이 맞지 않는 기록은 이름 없이 둔다(조회가 실패하면 안 된다).
async function findOwnerNames(client: Client, usages: Usage[]): Promise<Map<string, OwnerName>> {
  const idsOf = (type: MediaOwnerType, isValid: (id: string) => boolean): string[] =>
    usages.filter((u) => u.ownerType === type && isValid(u.ownerId)).map((u) => u.ownerId);
  const postIds = idsOf('post', isIntId).map(Number);
  const draftIds = idsOf('post_draft', isUuidId);
  const projectIds = idsOf('project', isIntId).map(Number);
  const experienceIds = idsOf('experience', isIntId).map(Number);

  const [posts, drafts, projects, experiences] = await Promise.all([
    postIds.length === 0
      ? []
      : client.post.findMany({ where: { id: { in: postIds } }, select: { id: true, title: true } }),
    draftIds.length === 0
      ? []
      : client.postDraft.findMany({
          where: { id: { in: draftIds } },
          select: { id: true, postId: true, title: true },
        }),
    projectIds.length === 0
      ? []
      : client.project.findMany({
          where: { id: { in: projectIds } },
          select: { id: true, title: true },
        }),
    experienceIds.length === 0
      ? []
      : client.experience.findMany({
          where: { id: { in: experienceIds } },
          select: { id: true, company: true },
        }),
  ]);

  const names = new Map<string, OwnerName>();
  for (const p of posts) names.set(`post:${p.id}`, { title: p.title, postId: p.id });
  for (const d of drafts) names.set(`post_draft:${d.id}`, { title: d.title, postId: d.postId });
  for (const p of projects) names.set(`project:${p.id}`, { title: p.title, postId: null });
  for (const e of experiences) names.set(`experience:${e.id}`, { title: e.company, postId: null });
  return names;
}

function isIntId(id: string): boolean {
  return INT_ID.test(id) && Number(id) <= POSTGRES_INT_MAX;
}

function isUuidId(id: string): boolean {
  return UUID_ID.test(id);
}

// 종류 순서 → 이름순(한국어, 이름 없음은 뒤) → ownerId 문자열 순. DB 정렬 규칙에 기대지 않는다.
function compareItems(a: MediaUsageItemDto, b: MediaUsageItemDto): number {
  return (
    OWNER_TYPE_ORDER.indexOf(a.ownerType) - OWNER_TYPE_ORDER.indexOf(b.ownerType) ||
    compareTitles(a.title, b.title) ||
    a.ownerId.localeCompare(b.ownerId)
  );
}

function compareTitles(a: string | null, b: string | null): number {
  if (a === null || b === null) return Number(a === null) - Number(b === null);
  return korean.compare(a, b);
}

const UUID_IN_FILE_NAME = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

// LIKE의 와일드카드(% _)와 이스케이프 문자(\)를 글자 그대로 찾도록 이스케이프한다.
export function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, '\\$&');
}

// 글·작업본의 본문·커버에서 파일 UUID를 대소문자 무시로 찾는다. UUID가 없는 경로(시드 등)는 건너뛴다.
// 한계: 이 검사 직후에 커밋되는 저장은 볼 수 없다. 그 저장이 URL 형태로 이 파일을 참조하면 사용처 추적(FOR KEY SHARE와
// FOR UPDATE의 직렬화)이 막고, 파일명만 적은 글은 이 검사 시점까지의 커밋만 보호된다.
async function findUsagesByUuid(tx: Client, path: string): Promise<Usage[]> {
  const uuid = UUID_IN_FILE_NAME.exec(path.split('/').pop() ?? '')?.[0];
  if (uuid === undefined) return [];
  const pattern = `%${escapeLike(uuid)}%`;
  return tx.$queryRaw<Usage[]>`
    SELECT 'post'::text AS "ownerType", id::text AS "ownerId" FROM posts
    WHERE content_md ILIKE ${pattern} OR cover_image_url ILIKE ${pattern}
    UNION
    SELECT 'post_draft'::text, id::text FROM post_drafts
    WHERE content_md ILIKE ${pattern} OR cover_image_url ILIKE ${pattern}`;
}
