import { createHmac, timingSafeEqual } from 'node:crypto';

// 관리자 1차 관문(proxy)이 jb_at을 검증한다 (지시서 M3-10 규약 3, 접근 통제 04 §1.3·§1.4).
// 백엔드 access-token.service.ts(HS256, sub·tv·sid·exp)와 같은 형식만 받는다. 새 의존성 없이 node:crypto만 쓴다.
// tokenVersion 폐기는 DB를 모르는 여기서 알 수 없다 — 첫 API 호출의 401로 처리된다.
// 서버 전용이다: proxy만 부르고, 서명 값은 호출 쪽이 env.server에서 읽어 넘긴다.
// 토큰·서명 값은 어떤 경우에도 로그에 남기지 않는다(실패는 이유 없이 false).

const ACCEPTED_ALGORITHM = 'HS256';
const HMAC_HASH = 'sha256';
const JWT_PART_COUNT = 3;
const MS_PER_SECOND = 1000;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// base64url 문자만. Buffer.from(…, 'base64url')은 잘못된 문자를 조용히 건너뛰므로 먼저 거른다.
const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/;

type JsonObject = Record<string, unknown>;

function decodeJsonObject(part: string): JsonObject | undefined {
  if (!BASE64URL_PATTERN.test(part)) return undefined;
  try {
    const parsed: unknown = JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
    const isPlainObject = typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed);
    return isPlainObject ? (parsed as JsonObject) : undefined;
  } catch {
    return undefined;
  }
}

// 서명을 바이트로 비교한다. 길이가 다르면 timingSafeEqual이 던지므로 먼저 거부한다.
function hasValidSignature(signingInput: string, signature: string, signingValue: string): boolean {
  if (!BASE64URL_PATTERN.test(signature)) return false;
  const expected = createHmac(HMAC_HASH, signingValue).update(signingInput).digest();
  const received = Buffer.from(signature, 'base64url');
  if (received.length !== expected.length) return false;
  return timingSafeEqual(received, expected);
}

function hasRequiredClaims(payload: JsonObject, nowSeconds: number): boolean {
  const { sub, tv, sid, exp } = payload;
  if (typeof sub !== 'string' || sub.length === 0) return false;
  if (!Number.isInteger(tv)) return false;
  if (typeof sid !== 'string' || !UUID_PATTERN.test(sid)) return false;
  // 여유 시간 없이 현재 시각보다 커야 한다(백엔드와 같은 만료 판단).
  return typeof exp === 'number' && exp > nowSeconds;
}

type JwtParts = { headerPart: string; payloadPart: string; signature: string };

function splitJwt(token: string | undefined): JwtParts | undefined {
  const parts = token?.split('.') ?? [];
  if (parts.length !== JWT_PART_COUNT) return undefined;
  const [headerPart = '', payloadPart = '', signature = ''] = parts;
  return { headerPart, payloadPart, signature };
}

// 서명이 맞는 토큰의 payload만 돌려준다. alg를 먼저 확인해 none·다른 알고리즘은 서명 검사 전에 거부한다.
function verifiedPayload(
  { headerPart, payloadPart, signature }: JwtParts,
  signingValue: string,
): JsonObject | undefined {
  const header = decodeJsonObject(headerPart);
  if (header?.alg !== ACCEPTED_ALGORITHM) return undefined;
  if (!hasValidSignature(`${headerPart}.${payloadPart}`, signature, signingValue)) return undefined;
  return decodeJsonObject(payloadPart);
}

export function verifyAccessToken(
  token: string | undefined,
  signingValue: string,
  nowSeconds: number = Math.floor(Date.now() / MS_PER_SECOND),
): boolean {
  const parts = splitJwt(token);
  if (!parts) return false;
  const payload = verifiedPayload(parts, signingValue);
  return payload !== undefined && hasRequiredClaims(payload, nowSeconds);
}
