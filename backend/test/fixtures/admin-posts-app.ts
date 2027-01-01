// 관리자 글 API 테스트(M3-05) 공용 도구: 앱·관리자 세션 준비, HTTP 호출, DB 직접 시드, outbox 조회, 강제 실패 트리거.
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { PrismaClient } from '../../src/generated/prisma/client';
import { CSRF_HEADER, CSRF_VALUE } from './auth-http';
import { createTestSession, withAccess, type IssuedSession } from './auth-session';
import { INTERNAL_KEY_HEADER_NAME, TEST_INTERNAL_KEY } from './internal-key';
import { createRevalidateApp, FakeRevalidateTransport, MS_PER_DAY } from './revalidate-app';
import {
  closeIntegrationDatabase,
  type IntegrationDatabase,
  prepareIntegrationDatabase,
  resetDatabase,
} from '../support/integration-db';

export const POSTS_PATH = '/api/admin/posts';
export const postPath = (id: number | string): string => `${POSTS_PATH}/${id}`;

export interface TagRef {
  name: string;
  slug: string;
}
export interface AdminPost {
  id: number;
  slug: string;
  title: string;
  excerpt: string | null;
  contentMd: string;
  coverImageUrl: string | null;
  categoryId: number | null;
  tags: TagRef[];
  isFeatured: boolean;
  seoTitle: string | null;
  seoDescription: string | null;
  state: 'DRAFT' | 'PUBLISHED' | 'SCHEDULED';
  publishedAt: string | null;
  readingMinutes: number;
  version: number;
  createdAt: string;
  updatedAt: string;
}
export interface AdminDraft {
  draftId: string;
  baseVersion: number;
  updatedAt: string;
  version: number;
  title: string;
  excerpt: string | null;
  contentMd: string;
  coverImageUrl: string | null;
  categoryId: number | null;
  seoTitle: string | null;
  seoDescription: string | null;
  tags: string[];
}
export interface AdminDetail {
  post: AdminPost;
  draft: AdminDraft | null;
}
export interface SummaryItem {
  id: number;
  slug: string;
  title: string;
  state: 'DRAFT' | 'PUBLISHED' | 'SCHEDULED';
  hasDraft: boolean;
  draftUpdatedAt: string | null;
  isFeatured: boolean;
  updatedAt: string;
  version: number;
}
export interface ListBody {
  items: SummaryItem[];
  page: number;
  size: number;
  totalItems: number;
  totalPages: number;
}

export interface Harness {
  db: IntegrationDatabase;
  prisma: PrismaClient;
  app: INestApplication;
  admin: IssuedSession;
  get(path: string): request.Test;
  post(path: string, body?: object): request.Test;
  patch(path: string, body?: object): request.Test;
  put(path: string, body?: object): request.Test;
  del(path: string): request.Test;
  /** 내부 원문 API(web SSR 용). 관리자 쿠키 없이 내부 키만 보낸다. */
  internal(slug: string): request.Test;
  /** 쿠키 없이 보낸다(인증 거부 확인용). */
  anonymous(): ReturnType<typeof request>;
  /** 테스트마다 DB 를 비우고 새 관리자 세션을 만든다. */
  reset(): Promise<void>;
  close(): Promise<void>;
}

/** 통합 DB + 앱(가짜 전송, 작업자 없음) + 관리자 세션. beforeAll 에서 한 번 만든다. */
export async function createHarness(): Promise<Harness> {
  const db = await prepareIntegrationDatabase();
  const app = await createRevalidateApp(db.databaseUrl, new FakeRevalidateTransport(), {
    env: { INTERNAL_API_KEY: TEST_INTERNAL_KEY },
  });
  const harness: Harness = {
    db,
    prisma: db.prisma,
    app,
    admin: { access: '', refresh: '' },
    get: (path) => withAccess(request(app.getHttpServer()).get(path), harness.admin.access),
    post: (path, body = {}) =>
      withAccess(request(app.getHttpServer()).post(path), harness.admin.access)
        .set(CSRF_HEADER, CSRF_VALUE)
        .send(body),
    patch: (path, body = {}) =>
      withAccess(request(app.getHttpServer()).patch(path), harness.admin.access)
        .set(CSRF_HEADER, CSRF_VALUE)
        .send(body),
    put: (path, body = {}) =>
      withAccess(request(app.getHttpServer()).put(path), harness.admin.access)
        .set(CSRF_HEADER, CSRF_VALUE)
        .send(body),
    del: (path) =>
      withAccess(request(app.getHttpServer()).delete(path), harness.admin.access).set(
        CSRF_HEADER,
        CSRF_VALUE,
      ),
    internal: (slug) =>
      request(app.getHttpServer())
        .get(`/internal/posts/${slug}`)
        .set(INTERNAL_KEY_HEADER_NAME, TEST_INTERNAL_KEY),
    anonymous: () => request(app.getHttpServer()),
    reset: async () => {
      await resetDatabase(db.prisma);
      harness.admin = await createTestSession(app);
    },
    close: async () => {
      await app.close();
      await closeIntegrationDatabase(db);
    },
  };
  return harness;
}

// ---------- 시드 ----------

export const MS_PER_HOUR = MS_PER_DAY / 24;
export const daysFromNow = (days: number): Date => new Date(Date.now() + days * MS_PER_DAY);

export interface PostSeed {
  slug?: string;
  title?: string;
  contentMd?: string;
  excerpt?: string | null;
  status?: 'DRAFT' | 'PUBLISHED';
  publishedAt?: Date | null;
  isFeatured?: boolean;
  version?: number;
  updatedAt?: Date;
  categoryId?: number | null;
  tagNames?: string[];
}

let seedCounter = 0;

/** 글과 현재 slug 행을 DB 에 직접 넣는다(상태·시각을 마음대로 정하려고). */
export async function seedPost(prisma: PrismaClient, seed: PostSeed = {}) {
  seedCounter += 1;
  const { tagNames = [], slug = `seed-post-${seedCounter}`, ...fields } = seed;
  const post = await prisma.post.create({
    data: {
      title: `시드 글 ${seedCounter}`,
      contentMd: '시드 본문',
      ...fields,
      slug,
    },
  });
  await prisma.postSlug.create({ data: { slug, postId: post.id, isCurrent: true } });
  for (const name of tagNames) {
    const tag = await prisma.tag.upsert({
      where: { name },
      update: {},
      create: { name, slug: `seed-tag-${seedCounter}-${name}` },
    });
    await prisma.postTag.create({ data: { postId: post.id, tagId: tag.id } });
  }
  return post;
}

/** 발행된 글(과거 발행일). */
export const seedPublished = (prisma: PrismaClient, seed: PostSeed = {}) =>
  seedPost(prisma, {
    ...seed,
    status: 'PUBLISHED',
    publishedAt: seed.publishedAt ?? daysFromNow(-1),
  });

/** 예약된 글(PUBLISHED + 미래 발행일). */
export const seedScheduled = (prisma: PrismaClient, seed: PostSeed = {}) =>
  seedPost(prisma, {
    ...seed,
    status: 'PUBLISHED',
    publishedAt: seed.publishedAt ?? daysFromNow(2),
  });

export interface DraftSeed {
  title?: string;
  excerpt?: string | null;
  contentMd?: string;
  coverImageUrl?: string | null;
  categoryId?: number | null;
  tags?: string[];
  seoTitle?: string | null;
  seoDescription?: string | null;
  baseVersion?: number;
  version?: number;
}

/** 작업본을 DB 에 직접 넣는다. 세 번째 인자가 숫자면 baseVersion 이다(M3-05 호환). */
export async function seedDraftOf(
  prisma: PrismaClient,
  postId: number,
  options: number | DraftSeed = {},
) {
  const seed = typeof options === 'number' ? { baseVersion: options } : options;
  return prisma.postDraft.create({
    data: {
      postId,
      title: '작업본 제목',
      contentMd: '작업본 본문',
      tags: ['작업본태그'],
      baseVersion: 1,
      ...seed,
    },
  });
}

export async function seedCategory(prisma: PrismaClient, name = '백엔드', slug = 'backend') {
  return prisma.category.create({ data: { name, slug } });
}

// ---------- 조회 ----------

export const NOT_EXISTING_ID = 999_999;

export interface EventRow {
  tags: string[];
  reason: string;
  status: string;
}

/** revalidate 이벤트를 만든 순서대로. tags 는 정렬해 비교하기 쉽게 한다. */
export async function eventsOf(prisma: PrismaClient): Promise<EventRow[]> {
  const rows = await prisma.revalidateEvent.findMany({ orderBy: { id: 'asc' } });
  return rows.map((row) => ({
    tags: [...row.tags].sort(),
    reason: row.reason,
    status: row.status,
  }));
}

export const sortedTags = (...tags: string[]): string[] => [...tags].sort();

export async function slugRowsOf(prisma: PrismaClient, postId: number) {
  return prisma.postSlug.findMany({ where: { postId }, orderBy: { createdAt: 'asc' } });
}

export async function createViaApi(
  h: Harness,
  body: Record<string, unknown>,
): Promise<AdminDetail> {
  const response = await h.post(POSTS_PATH, { contentMd: '본문', tags: [], ...body });
  if (response.status !== 201) {
    throw new Error(`글 생성 실패: ${response.status} ${JSON.stringify(response.body)}`);
  }
  return response.body as AdminDetail;
}

// ---------- 강제 실패(롤백 검증) ----------

/**
 * 표의 INSERT 를 예외로 막는 트리거를 건다. 구현 방식(Prisma 호출 순서)에 기대지 않고
 * "이 단계에서 오류가 나면 앞선 변경도 남지 않는다"를 확인하려는 장치다. 끝나면 반드시 해제한다.
 */
export async function withFailingInserts<T>(
  prisma: PrismaClient,
  table: 'revalidate_events' | 'tags' | 'post_tags' | 'post_slugs',
  run: () => Promise<T>,
): Promise<T> {
  const triggerName = `force_fail_${table.toLowerCase()}`;
  await prisma.$executeRawUnsafe(
    `CREATE OR REPLACE FUNCTION force_fail_insert() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'forced failure for rollback test'; END $$`,
  );
  await prisma.$executeRawUnsafe(
    `CREATE TRIGGER ${triggerName} BEFORE INSERT ON "${table}" FOR EACH ROW EXECUTE FUNCTION force_fail_insert()`,
  );
  try {
    return await run();
  } finally {
    await prisma.$executeRawUnsafe(`DROP TRIGGER IF EXISTS ${triggerName} ON "${table}"`);
  }
}
