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

// 기준 URL이 나오는 모든 위치를 후보로 본다(앞 문자 경계를 두지 않는다). 강조(**…**)·취소선·따옴표 안처럼 어떤 문자에
// 둘러싸여도 놓치지 않기 위해서다. 다른 사이트 주소 안의 같은 경로가 후보가 되어도, 존재하는 Media 행만
// 사용처가 되므로 잘못된 기록이 아니라 넉넉한 삭제 보호일 뿐이다.
// 경로는 URL이 끝나는 문자(공백·괄호·따옴표·백틱·꺾쇠·쿼리·해시)에서 멈춘다.
const URL_PATH_CHARS = '([^\\s)"\'`<>\\]?#]+)';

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

// 프로필·경력처럼 Markdown 없이 URL 값만 가진 소유자용. 글 커버와 같은 해석(pathOfDestination)을 쓴다.
export function findUploadPathsOfUrls(urls: Array<string | null>, baseUrl: string): string[] {
  const found = new Set<string>();
  for (const url of urls) {
    if (url === null) continue;
    const path = pathOfDestination(url, baseUrl);
    if (path !== null) found.add(path);
  }
  return [...found];
}

// 상대 기준(`/uploads`)은 문자열 앞부분으로, 외부 호스트 기준(`https://…`)은 URL 전체를 파싱해 판정한다.
function isRelativeBase(baseUrl: string): boolean {
  return baseUrl.startsWith('/');
}

// URL 하나(링크 목적지·커버)를 Media.path로 바꾼다. 기준 밖이면 null.
function pathOfDestination(destination: string, baseUrl: string): string | null {
  if (!isRelativeBase(baseUrl)) return pathOfAbsoluteUrl(destination, baseUrl);
  const prefix = `${baseUrl}/`;
  if (!destination.startsWith(prefix)) return null;
  const rawPath = destination.slice(prefix.length).split(/[?#]/)[0]!;
  return toMediaPath(rawPath, baseUrl);
}

// 대소문자 호스트·기본 포트·`./`·`x/../`처럼 문자열은 달라도 같은 주소인 URL을 놓치지 않으려고,
// 비교 전에 WHATWG URL로 파싱해 출처(origin)와 경로 범위를 본다.
function pathOfAbsoluteUrl(candidate: string, baseUrl: string): string | null {
  if (!URL.canParse(candidate)) return null;
  return mediaPathInBase(new URL(candidate), new URL(baseUrl));
}

// http(s)로 시작해 URL이 끝나는 문자(공백·괄호·따옴표·백틱·꺾쇠·대괄호)에서 멈춘 후보. 쿼리·해시는 URL 파싱에 맡긴다.
const ABSOLUTE_URL_CANDIDATE = /https?:\/\/[^\s)"'`<>\]]+/gi;

// 텍스트에서 업로드 URL 후보의 path 부분을 중복 없이 모은다.
function findPathsInText(text: string, baseUrl: string): string[] {
  const found = new Set<string>();
  const addPath = (path: string | null): void => {
    if (path !== null) found.add(path);
  };
  if (isRelativeBase(baseUrl)) {
    // 기준 URL이 나오는 모든 위치를 후보로 본다(앞 문자 경계를 두지 않는다). 강조·취소선·따옴표 안처럼 어떤 문자에
    // 둘러싸여도 놓치지 않기 위해서다. 존재하는 Media 행만 사용처가 되므로 넉넉한 후보는 삭제 보호에만 쓰인다.
    const pattern = new RegExp(`${escapeRegExp(baseUrl)}/${URL_PATH_CHARS}`, 'g');
    for (const match of text.matchAll(pattern)) {
      for (const candidate of withoutTrailingPunctuation(match[1]!)) {
        addPath(toMediaPath(candidate, baseUrl));
      }
    }
    return [...found];
  }
  for (const match of text.matchAll(ABSOLUTE_URL_CANDIDATE)) {
    for (const candidate of withoutTrailingPunctuation(match[0])) {
      addPath(pathOfAbsoluteUrl(candidate, baseUrl));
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
  return mediaPathInBase(new URL(`${baseUrl}/${rawPath}`, PLACEHOLDER_ORIGIN), base);
}

// 해석된 URL이 기준과 같은 출처이고 기준 경로 안일 때만 그 아래 경로를 Media.path 형태로 돌려준다.
function mediaPathInBase(resolved: URL, base: URL): string | null {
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
export const profileOwner = (): UsageOwner => ({ ownerType: 'profile', ownerId: '1' });
export const experienceOwner = (experienceId: number): UsageOwner => ({
  ownerType: 'experience',
  ownerId: String(experienceId),
});
export const projectOwner = (projectId: number): UsageOwner => ({
  ownerType: 'project',
  ownerId: String(projectId),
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
    await this.replaceByPaths(tx, owner, findUploadPaths(content, this.baseUrl));
  }

  // 프로필(아바타·이력서)·경력(로고)처럼 URL 값 목록만 가진 소유자의 사용처를 통째로 바꾼다.
  async replaceUsagesOfUrls(tx: Tx, owner: UsageOwner, urls: Array<string | null>): Promise<void> {
    await this.replaceByPaths(tx, owner, findUploadPathsOfUrls(urls, this.baseUrl));
  }

  private async replaceByPaths(tx: Tx, owner: UsageOwner, paths: string[]): Promise<void> {
    const mediaIds = await this.lockExistingMedia(tx, paths);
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
