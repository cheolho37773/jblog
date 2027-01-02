// 조회수·좋아요(M6) 통합 테스트 공용 도구: 스위치를 켠 앱, 조회 기록 호출, DB 상태 읽기.
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { PrismaClient } from '../../src/generated/prisma/client';
import { CSRF_HEADER, CSRF_VALUE, FORWARDED_FOR_HEADER } from './auth-http';
import { createRevalidateApp, FakeRevalidateTransport } from './revalidate-app';

// 비밀이 아닌 더미 값(32자 이상).
const DUMMY_VISITOR_HASH_VALUE = 'integration-dummy-visitor-hash-value-01';
export const REACTIONS_ON_ENV = {
  FEATURE_REACTIONS: 'true',
  VISITOR_HASH_SALT: DUMMY_VISITOR_HASH_VALUE,
};
export const BROWSER_USER_AGENT = 'Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15 Safari/605.1.15';

export const viewsPath = (slug: string): string => `/api/posts/${slug}/views`;

export function createReactionsApp(
  databaseUrl: string,
  options: { logStream?: NodeJS.WritableStream; env?: Record<string, unknown> } = {},
): Promise<INestApplication> {
  return createRevalidateApp(databaseUrl, new FakeRevalidateTransport(), {
    logStream: options.logStream,
    env: { ...REACTIONS_ON_ENV, ...options.env },
  });
}

export interface VisitorInput {
  ip: string;
  userAgent?: string;
}

/** 방문자 한 명의 조회 기록 요청. CSRF 헤더를 붙인다. */
export function recordView(
  app: INestApplication,
  slug: string,
  { ip, userAgent = BROWSER_USER_AGENT }: VisitorInput,
): request.Test {
  return request(app.getHttpServer())
    .post(viewsPath(slug))
    .set(CSRF_HEADER, CSRF_VALUE)
    .set(FORWARDED_FOR_HEADER, ip)
    .set('User-Agent', userAgent);
}

export interface ViewState {
  viewCount: number;
  logs: number;
  /** 날짜(YYYY-MM-DD) → 그날 조회 수 */
  daily: Record<string, number>;
}

const dateOnly = (value: Date): string => value.toISOString().slice(0, 'YYYY-MM-DD'.length);

export async function viewStateOf(prisma: PrismaClient, postId: number): Promise<ViewState> {
  const post = await prisma.post.findUniqueOrThrow({ where: { id: postId } });
  const daily = await prisma.postViewDaily.findMany({ where: { postId } });
  return {
    viewCount: post.viewCount,
    logs: await prisma.postViewLog.count({ where: { postId } }),
    daily: Object.fromEntries(daily.map((row) => [dateOnly(row.date), row.views])),
  };
}
