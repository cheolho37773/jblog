import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { NextFunction, Request, Response } from 'express';
import type { Params } from 'nestjs-pino';
import type { AppEnv } from '../../config/env.validation';

export const REQUEST_ID_HEADER = 'x-request-id';
const REDACTED = '[Redacted]';
// 인증 정보와 방문자 IP가 로그에 남지 않게 한다(개요 §6-b).
const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-internal-key"]',
  // 방문자 IP 원문은 남기지 않는다(백엔드 §5.2). 앞단 프록시가 IP를 적어 주는 헤더들이다.
  'req.headers["x-forwarded-for"]',
  'req.headers["x-real-ip"]',
  'req.headers["x-original-forwarded-for"]',
  'req.headers["cf-connecting-ip"]',
  'req.headers["cf-connecting-ipv6"]',
  'req.headers["true-client-ip"]',
  'req.headers.forwarded',
  'res.headers["set-cookie"]',
  // 로그인 시작 응답의 Location(GitHub authorize URL)에 OAuth state가 들어 있다(M3-02 판정 2).
  'res.headers.location',
];
// OAuth 콜백 쿼리의 일회용 값. state를 알면 로그인 CSRF를, code를 알면 토큰 교환을 시도할 수 있다(M3-02 규약 10).
const SENSITIVE_QUERY_PARAMS = ['code', 'state'];
// 상대 URL을 파싱하기 위한 임의의 기준 주소. 결과에는 경로와 쿼리만 쓴다.
const URL_PARSE_BASE = 'http://localhost';

interface SerializedRequest {
  url?: unknown;
  query?: unknown;
  [key: string]: unknown;
}

function maskQueryObject(query: unknown): unknown {
  if (typeof query !== 'object' || query === null) return query;
  const masked: Record<string, unknown> = { ...(query as Record<string, unknown>) };
  for (const name of SENSITIVE_QUERY_PARAMS) {
    if (name in masked) masked[name] = REDACTED;
  }
  return masked;
}

/** 요청 URL에서 code·state 쿼리 값만 가린다. 경로와 다른 쿼리는 그대로 둔다. */
export function maskSensitiveQuery(url: string): string {
  if (!url.includes('?')) return url;
  const parsed = new URL(url, URL_PARSE_BASE);
  const sensitive = SENSITIVE_QUERY_PARAMS.filter((name) => parsed.searchParams.has(name));
  if (sensitive.length === 0) return url;
  for (const name of sensitive) parsed.searchParams.set(name, REDACTED);
  return `${parsed.pathname}${parsed.search}`;
}

// pino-http는 기본 직렬화 결과를 넘겨준다. 원본 요청 객체(query)를 바꾸지 않도록 복사본을 돌려준다.
function serializeRequest(request: SerializedRequest): SerializedRequest {
  const url = typeof request.url === 'string' ? maskSensitiveQuery(request.url) : request.url;
  return { ...request, url, query: maskQueryObject(request.query) };
}

// 들어온 요청 ID를 이어 쓰면 프록시·프론트와 로그를 묶어 볼 수 있다.
function resolveRequestId(request: IncomingMessage, response: ServerResponse): string {
  const incoming = request.headers[REQUEST_ID_HEADER];
  const requestId = typeof incoming === 'string' && incoming !== '' ? incoming : randomUUID();
  response.setHeader(REQUEST_ID_HEADER, requestId);
  return requestId;
}

// Swagger 같은 Nest 라우터 밖 경로는 nestjs-pino 미들웨어보다 먼저 등록되므로,
// 요청 ID를 앱 전체에 먼저 적용한다. pino-http는 이미 붙은 req.id를 그대로 쓴다.
export function requestIdMiddleware(
  request: Request,
  response: Response,
  next: NextFunction,
): void {
  request.id = resolveRequestId(request, response);
  next();
}

export function createLoggerParams(env: AppEnv, stream?: NodeJS.WritableStream): Params {
  const options = {
    level: env.NODE_ENV === 'production' ? 'info' : 'debug',
    genReqId: resolveRequestId,
    redact: { paths: REDACT_PATHS, censor: REDACTED },
    serializers: { req: serializeRequest },
  };
  return { pinoHttp: stream ? [options, stream] : options };
}
