import { createHash, timingSafeEqual } from 'node:crypto';
import { revalidateTag } from 'next/cache';
import { z } from 'zod';
import { env } from '@/lib/env';

const REVALIDATE_AUTH_HEADER = 'x-revalidate-secret';
const MAX_TAGS = 50;
const MAX_TAG_LENGTH = 200;
// 공백·제어 문자가 없는 태그만 받는다.
const TAG_PATTERN = /^[^\s\p{Cc}]+$/u;
const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

const bodySchema = z.object({
  tags: z.array(z.string().max(MAX_TAG_LENGTH).regex(TAG_PATTERN)).min(1).max(MAX_TAGS),
});

function jsonResponse(body: unknown, status: number): Response {
  return Response.json(body, { status, headers: NO_STORE_HEADERS });
}

// 길이가 달라도 같은 경로로 비교하려고 양쪽을 SHA-256 다이제스트(고정 길이)로 바꾼 뒤 상수 시간으로 비교한다.
function isSecretValid(given: string | null): boolean {
  if (given === null) return false;
  const digestOf = (value: string) => createHash('sha256').update(value).digest();
  return timingSafeEqual(digestOf(given), digestOf(env.server.REVALIDATE_SECRET));
}

async function readTags(request: Request): Promise<string[] | null> {
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return null;
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) return null;
  return [...new Set(parsed.data.tags)];
}

// 백엔드 outbox가 호출한다 (백엔드 §5.7). 외부에서는 Nginx가 /internal/*을 막는다.
// 비밀값·받은 헤더 값은 로그와 응답에 남기지 않는다.
export async function POST(request: Request): Promise<Response> {
  if (!isSecretValid(request.headers.get(REVALIDATE_AUTH_HEADER))) {
    return jsonResponse({ error: 'UNAUTHORIZED' }, 401);
  }

  const tags = await readTags(request);
  if (tags === null) return jsonResponse({ error: 'INVALID_BODY' }, 400);

  // 즉시 만료: 다음 요청이 오래된 값을 보지 않고 새로 읽는다 (프론트엔드 §4).
  for (const tag of tags) revalidateTag(tag, { expire: 0 });
  return jsonResponse({ revalidated: tags }, 200);
}
