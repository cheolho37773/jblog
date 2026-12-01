import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Prisma } from '../../generated/prisma/client';
import type { AppEnv } from '../../config/env.validation';
import { extractDestinations } from '../posts/markdown-parser';
import type { MediaOwnerType } from './dto/media.dto';

type Tx = Prisma.TransactionClient;

export interface UsageOwner {
  ownerType: MediaOwnerType;
  ownerId: string;
}

// 본문 URL을 둘러싸는 문자 앞에서만 업로드 URL로 본다: `![](/uploads/a.webp)`, `src="/uploads/a.webp"`, 줄 맨 앞.
// 다른 사이트 주소의 일부(https://other.example/uploads/...)를 우리 업로드로 오인하지 않는다.
const URL_START_BOUNDARY = `(?<![^\\s("'<\\[=])`;
// 경로는 URL이 끝나는 문자(공백·괄호·따옴표·꺾쇠·쿼리·해시)에서 멈춘다.
const URL_PATH_CHARS = `([^\\s)"'<>\\]?#]+)`;

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export interface PostContent {
  contentMd: string;
  coverImageUrl?: string | null;
}

// 사용처는 두 출처의 합집합이다(넉넉히 기록할수록 삭제 보호가 안전하다).
// (a) 원문에서 정규식으로 찾은 URL: 일반 텍스트·HTML 속성·코드 블록 안
// (b) Markdown 파서가 해석한 이미지·링크·참조 정의 목적지: 문자 참조(&#46;)를 파서가 풀어 준 값
// 커버는 Markdown이 아닌 단일 URL이다.
export function findUploadPaths(
  { contentMd, coverImageUrl }: PostContent,
  baseUrl: string,
): string[] {
  const found = new Set<string>(findPathsInText(contentMd, baseUrl));
  for (const destination of extractDestinations(contentMd)) {
    const path = pathOfDestination(destination, baseUrl);
    if (path !== null) found.add(path);
  }
  if (coverImageUrl != null) {
    const path = pathOfDestination(coverImageUrl, baseUrl);
    if (path !== null) found.add(path);
  }
  return [...found];
}

// 목적지 하나가 `기준 URL/…`로 시작하면 쿼리·해시를 떼고 Media.path로 바꾼다.
function pathOfDestination(destination: string, baseUrl: string): string | null {
  const prefix = `${baseUrl}/`;
  if (!destination.startsWith(prefix)) return null;
  const rawPath = destination.slice(prefix.length).split(/[?#]/)[0]!;
  return toMediaPath(rawPath, baseUrl);
}

// 텍스트에서 `PUBLIC_UPLOAD_BASE_URL/…`로 시작하는 URL의 path 부분을 중복 없이 모은다.
function findPathsInText(text: string, baseUrl: string): string[] {
  const pattern = new RegExp(
    `${URL_START_BOUNDARY}${escapeRegExp(baseUrl)}/${URL_PATH_CHARS}`,
    'g',
  );
  const found = new Set<string>();
  for (const match of text.matchAll(pattern)) {
    for (const candidate of withoutTrailingPunctuation(match[1]!)) {
      const path = toMediaPath(candidate, baseUrl);
      if (path !== null) found.add(path);
    }
  }
  return [...found];
}

// GFM 자동 링크는 URL 끝의 문장부호를 링크에서 뺀다(`...pdf.` → `...pdf`). 프론트와 모든 경계가 같다고
// 보장하기 어려우므로, 경로 그대로와 끝부호를 한 글자씩 뗀 경로를 모두 후보로 둔다.
// 존재하는 Media 행만 사용처가 되므로 후보가 많아도 잘못된 기록은 생기지 않는다.
const TRAILING_PUNCTUATION = '?!.,:*_~;';
function withoutTrailingPunctuation(path: string): string[] {
  const candidates = [path];
  let current = path;
  while (current.length > 1 && TRAILING_PUNCTUATION.includes(current.at(-1)!)) {
    current = current.slice(0, -1);
    candidates.push(current);
  }
  return candidates;
}

// 상대 URL을 해석할 때 쓰는 임시 출처. 결과의 출처 비교에만 쓰이고 저장되지 않는다.
const PLACEHOLDER_ORIGIN = 'http://placeholder.invalid';

// 브라우저가 이 URL로 실제 요청하는 경로를 구해(WHATWG URL: ./.. 해석, %2e 점 처리) 업로드 기준 경로 안일 때만
// Media.path 형태로 돌려준다. 퍼센트 인코딩 글자와 중복 슬래시는 파일 시스템 경로와 같게 풀어 맞춘다.
// 기준 밖이거나 디코딩에 실패하면 null(사용처가 아님).
function toMediaPath(rawPath: string, baseUrl: string): string | null {
  const base = new URL(baseUrl, PLACEHOLDER_ORIGIN);
  const resolved = new URL(`${baseUrl}/${rawPath}`, PLACEHOLDER_ORIGIN);
  const basePrefix = `${base.pathname.replace(/\/+$/, '')}/`;
  if (resolved.origin !== base.origin || !resolved.pathname.startsWith(basePrefix)) return null;
  let decoded: string;
  try {
    decoded = decodeURIComponent(resolved.pathname.slice(basePrefix.length));
  } catch {
    return null;
  }
  const segments = decoded.split('/').filter((segment) => segment !== '');
  if (segments.some((segment) => segment === '.' || segment === '..')) return null;
  return segments.length === 0 ? null : segments.join('/');
}

// 소유자 표기 규칙(§4.4 MediaUsage): 글은 글 ID, 작업본은 작업본 ID.
export const postOwner = (postId: number): UsageOwner => ({
  ownerType: 'post',
  ownerId: String(postId),
});
export const draftOwner = (draftId: string): UsageOwner => ({
  ownerType: 'post_draft',
  ownerId: draftId,
});

// 소유자의 사용처를 모두 지운다(작업본 폐기·글 삭제처럼 더는 쓰지 않을 때).
export async function clearMediaUsages(tx: Tx, owner: UsageOwner): Promise<void> {
  await tx.mediaUsage.deleteMany({ where: owner });
}

// 글·작업본 저장 때 "이 소유자가 쓰는 Media"를 같은 트랜잭션에서 통째로 바꾼다(§5.1 저장 공통 처리 4).
@Injectable()
export class MediaUsageService {
  private readonly baseUrl: string;

  constructor(config: ConfigService<AppEnv, true>) {
    this.baseUrl = config.getOrThrow('PUBLIC_UPLOAD_BASE_URL', { infer: true });
  }

  async replaceUsages(tx: Tx, owner: UsageOwner, content: PostContent): Promise<void> {
    const mediaIds = await this.lockExistingMedia(tx, findUploadPaths(content, this.baseUrl));
    await clearMediaUsages(tx, owner);
    if (mediaIds.length === 0) return;
    await tx.mediaUsage.createMany({ data: mediaIds.map((mediaId) => ({ mediaId, ...owner })) });
  }

  // 존재하는 Media만 사용처가 된다(없는 경로·시드 이미지·외부 URL은 무시). FOR KEY SHARE는 삭제의
  // FOR UPDATE와 서로 기다리게 해, 삭제가 먼저면 이 행이 사라진 채로 읽히고 저장이 먼저면 삭제가 409가 된다(규약 6-b).
  // id 순으로 잠가 같은 행들을 여러 요청이 다른 순서로 잡지 않게 한다.
  private async lockExistingMedia(tx: Tx, paths: string[]): Promise<string[]> {
    if (paths.length === 0) return [];
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id::text AS id FROM media
      WHERE path = ANY(${paths}::text[])
      ORDER BY id
      FOR KEY SHARE`;
    return rows.map((row) => row.id);
  }
}
