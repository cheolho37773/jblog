// 미디어 API 테스트(M3-08) 공용 도구: 앱·관리자 세션(글 API 도구 재사용), 업로드 호출, 임시 업로드 폴더 조회, Media 시드.
import { randomUUID } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import request from 'supertest';
import type { PrismaClient } from '../../src/generated/prisma/client';
import { createHarness, type Harness } from './admin-posts-app';
import { CSRF_HEADER, CSRF_VALUE } from './auth-http';
import { withAccess } from './auth-session';
import { resetUploadDir, TEST_PUBLIC_UPLOAD_BASE_URL, TEST_UPLOAD_DIR } from './upload-env';

export const MEDIA_PATH = '/api/admin/media';
export const mediaPath = (id: string): string => `${MEDIA_PATH}/${id}`;
export const UPLOAD_BASE = TEST_PUBLIC_UPLOAD_BASE_URL;
export { TEST_UPLOAD_DIR as UPLOAD_DIR };

export interface MediaBody {
  id: string;
  kind: 'IMAGE' | 'DOCUMENT';
  url: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  createdAt: string;
}
export interface MediaListItem extends MediaBody {
  usageCount: number;
}
export interface MediaListBody {
  items: MediaListItem[];
  page: number;
  size: number;
  totalItems: number;
  totalPages: number;
}

export interface UploadInput {
  file?: Buffer;
  filename?: string;
  /** 요청이 선언하는 MIME(Content-Type). */
  contentType?: string;
  kind?: string;
}

export interface MediaHarness extends Harness {
  /** 관리자 쿠키·CSRF 헤더로 multipart 업로드. file 이 없으면 kind 필드만 보낸다. */
  upload(input: UploadInput): request.Test;
  /** 쿠키·CSRF 없이 업로드(가드 확인용). */
  uploadWith(options: { cookie: boolean; csrf: boolean }, input: UploadInput): request.Test;
}

/** 글 API 하네스에 업로드 호출을 더한다. reset 은 임시 업로드 폴더도 비운다. */
export async function createMediaHarness(): Promise<MediaHarness> {
  const base = await createHarness();
  const send = (options: { cookie: boolean; csrf: boolean }, input: UploadInput): request.Test => {
    let call = request(base.app.getHttpServer()).post(MEDIA_PATH);
    if (options.cookie) call = withAccess(call, base.admin.access);
    if (options.csrf) call = call.set(CSRF_HEADER, CSRF_VALUE);
    if (input.kind !== undefined) call = call.field('kind', input.kind);
    if (input.file !== undefined) {
      call = call.attach('file', input.file, {
        filename: input.filename ?? 'upload.bin',
        contentType: input.contentType ?? 'application/octet-stream',
      });
    }
    return call;
  };
  const harness = Object.assign(base, {
    upload: (input: UploadInput) => send({ cookie: true, csrf: true }, input),
    uploadWith: send,
  });
  const resetBase = base.reset;
  harness.reset = async () => {
    await resetBase();
    resetUploadDir();
  };
  return harness;
}

// ---------- 임시 업로드 폴더 ----------

/** UPLOAD_DIR 아래의 모든 파일(UPLOAD_DIR 기준 상대 경로, 슬래시 구분). */
export function storedFiles(dir: string = TEST_UPLOAD_DIR): string[] {
  const found: string[] = [];
  const walk = (current: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else found.push(relative(dir, full).split('\\').join('/'));
    }
  };
  if (existsSync(dir)) walk(dir);
  return found.sort();
}

export const fileOf = (path: string): string => join(TEST_UPLOAD_DIR, path);
export const fileExists = (path: string): boolean => existsSync(fileOf(path));
export const readStored = (path: string): Buffer => readFileSync(fileOf(path));
export const storedSize = (path: string): number => statSync(fileOf(path)).size;

/** 응답의 url 에서 저장 경로(path)를 꺼낸다. */
export const pathFromUrl = (url: string): string => url.slice(`${UPLOAD_BASE}/`.length);

// ---------- 시드 ----------

let seedCounter = 0;
const SEED_DIMENSION = 10;

export interface MediaSeed {
  path?: string;
  kind?: 'IMAGE' | 'DOCUMENT';
  originalName?: string;
  mimeType?: string;
  sizeBytes?: number;
  createdAt?: Date;
  withFile?: boolean;
}

const defaultMimeType = (kind: 'IMAGE' | 'DOCUMENT'): string =>
  kind === 'IMAGE' ? 'image/webp' : 'application/pdf';

/** Media 행을 DB 에 직접 넣는다. withFile 이면 같은 경로에 작은 파일도 만든다. */
export async function seedMedia(prisma: PrismaClient, seed: MediaSeed = {}) {
  seedCounter += 1;
  const path = seed.path ?? `2026/12/${randomUUID()}.webp`;
  const kind = seed.kind ?? 'IMAGE';
  const isImage = kind === 'IMAGE';
  const dimension = isImage ? SEED_DIMENSION : null;
  const media = await prisma.media.create({
    data: {
      path,
      kind,
      originalName: seed.originalName ?? `seed-${seedCounter}.png`,
      mimeType: seed.mimeType ?? defaultMimeType(kind),
      sizeBytes: seed.sizeBytes ?? SEED_DIMENSION,
      width: dimension,
      height: dimension,
      createdAt: seed.createdAt ?? new Date(),
    },
  });
  if (seed.withFile) await writeSeedFile(path);
  return media;
}

async function writeSeedFile(path: string): Promise<void> {
  const { mkdir, writeFile } = await import('node:fs/promises');
  const full = fileOf(path);
  await mkdir(join(full, '..'), { recursive: true });
  await writeFile(full, 'seed');
}

/** 본문·커버에 넣을 공개 URL. */
export const urlOf = (path: string): string => `${UPLOAD_BASE}/${path}`;
export const imageMarkdown = (path: string): string => `![사진](${urlOf(path)})`;

export interface UsageRow {
  ownerType: string;
  ownerId: string;
}

/** 한 Media 의 사용처(정렬된 목록). */
export async function usagesOfMedia(prisma: PrismaClient, mediaId: string): Promise<UsageRow[]> {
  const rows = await prisma.mediaUsage.findMany({ where: { mediaId } });
  return rows
    .map(({ ownerType, ownerId }) => ({ ownerType, ownerId }))
    .sort((a, b) => `${a.ownerType}${a.ownerId}`.localeCompare(`${b.ownerType}${b.ownerId}`));
}

/** 한 소유자가 쓰는 Media path 목록(정렬). */
export async function usedPathsOf(
  prisma: PrismaClient,
  ownerType: string,
  ownerId: string | number,
): Promise<string[]> {
  const rows = await prisma.mediaUsage.findMany({
    where: { ownerType, ownerId: String(ownerId) },
    include: { media: { select: { path: true } } },
  });
  return rows.map((row) => row.media.path).sort();
}

/** media 표의 INSERT 를 예외로 막는 트리거를 건다(롤백 검증). 끝나면 해제한다. */
export async function withFailingMediaInserts<T>(
  prisma: PrismaClient,
  run: () => Promise<T>,
): Promise<T> {
  await prisma.$executeRawUnsafe(
    `CREATE OR REPLACE FUNCTION force_fail_media_insert() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'forced failure for rollback test'; END $$`,
  );
  await prisma.$executeRawUnsafe(
    `CREATE TRIGGER force_fail_media BEFORE INSERT ON "media" FOR EACH ROW EXECUTE FUNCTION force_fail_media_insert()`,
  );
  try {
    return await run();
  } finally {
    await prisma.$executeRawUnsafe(`DROP TRIGGER IF EXISTS force_fail_media ON "media"`);
  }
}
