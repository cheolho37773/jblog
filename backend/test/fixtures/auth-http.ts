// 인증 테스트(M3-02) 공용 도구: Set-Cookie 해석, JWT 해석·서명, 가짜 GitHub 클라이언트, 로그 수집.
// JWT 는 HS256 표준 형식(header.payload.signature, base64url)을 직접 다룬다. 테스트가 만료·변조 토큰을
// 만들 때 구현이 쓰는 라이브러리에 기대지 않기 위해서다.
import { createHash, createHmac } from 'node:crypto';
import { Writable } from 'node:stream';

// ---------- Set-Cookie ----------

export interface ParsedCookie {
  name: string;
  value: string;
  /** 속성 이름은 소문자로 둔다(max-age, path, samesite, expires, httponly, secure). 값 없는 속성은 ''. */
  attributes: Map<string, string>;
}

function parseCookieAttribute(part: string): [string, string] {
  const separator = part.indexOf('=');
  if (separator < 0) return [part.trim().toLowerCase(), ''];
  return [part.slice(0, separator).trim().toLowerCase(), part.slice(separator + 1).trim()];
}

export function parseSetCookie(header: string): ParsedCookie {
  const [pair = '', ...rest] = header.split(';');
  const separator = pair.indexOf('=');
  return {
    name: pair.slice(0, separator).trim(),
    value: decodeURIComponent(pair.slice(separator + 1).trim()),
    attributes: new Map(rest.map(parseCookieAttribute)),
  };
}

/** 응답의 Set-Cookie 헤더 전체. 없으면 빈 배열. */
export function setCookiesOf(response: { headers: Record<string, unknown> }): ParsedCookie[] {
  const raw = response.headers['set-cookie'];
  const headers = Array.isArray(raw) ? (raw as string[]) : typeof raw === 'string' ? [raw] : [];
  return headers.map(parseSetCookie);
}

export function findCookie(
  response: { headers: Record<string, unknown> },
  name: string,
): ParsedCookie | undefined {
  return setCookiesOf(response).find((cookie) => cookie.name === name);
}

export function requireCookie(
  response: { headers: Record<string, unknown> },
  name: string,
): ParsedCookie {
  const cookie = findCookie(response, name);
  if (!cookie) throw new Error(`응답에 ${name} 쿠키가 없다`);
  return cookie;
}

const MS_PER_SECOND = 1000;

/**
 * 쿠키 수명(초). Max-Age 가 있으면 그 값, 없으면 Expires 와 지금의 차이.
 * 세션 쿠키(둘 다 없음)는 undefined.
 */
export function cookieLifetimeSeconds(cookie: ParsedCookie): number | undefined {
  const maxAge = cookie.attributes.get('max-age');
  if (maxAge !== undefined) return Number(maxAge);
  const expires = cookie.attributes.get('expires');
  if (expires === undefined) return undefined;
  return Math.round((Date.parse(expires) - Date.now()) / MS_PER_SECOND);
}

/** 지우는 쿠키인가: Max-Age<=0 이거나 Expires 가 과거. */
export function isClearingCookie(cookie: ParsedCookie): boolean {
  const lifetime = cookieLifetimeSeconds(cookie);
  return lifetime !== undefined && lifetime <= 0;
}

/** Cookie 요청 헤더 값으로 만든다. */
export function cookieHeader(cookies: Record<string, string>): string {
  return Object.entries(cookies)
    .map(([name, value]) => `${name}=${value}`)
    .join('; ');
}

// ---------- JWT (HS256) ----------

export interface JwtParts {
  header: Record<string, unknown>;
  payload: Record<string, unknown>;
  signature: string;
}

function decodeSegment(segment: string): Record<string, unknown> {
  return JSON.parse(Buffer.from(segment, 'base64url').toString('utf8')) as Record<string, unknown>;
}

function encodeSegment(value: Record<string, unknown>): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

export function decodeJwt(token: string): JwtParts {
  const [header = '', payload = '', signature = ''] = token.split('.');
  return { header: decodeSegment(header), payload: decodeSegment(payload), signature };
}

/** HS256 으로 서명한다. signingValue 는 테스트 더미(DUMMY_JWT_ACCESS) 또는 일부러 틀린 값. */
export function signHs256(
  payload: Record<string, unknown>,
  signingValue: string,
  header: Record<string, unknown> = { alg: 'HS256', typ: 'JWT' },
): string {
  const unsigned = `${encodeSegment(header)}.${encodeSegment(payload)}`;
  const signature = createHmac('sha256', signingValue).update(unsigned).digest('base64url');
  return `${unsigned}.${signature}`;
}

const HMAC_DIGESTS = { HS256: 'sha256', HS384: 'sha384', HS512: 'sha512' } as const;
export type HmacAlgorithm = keyof typeof HMAC_DIGESTS;

/** 지정한 HMAC 알고리즘으로 서명한다(알고리즘 고정 검사용: HS256 외에는 거부돼야 한다). */
export function signHmac(
  payload: Record<string, unknown>,
  signingValue: string,
  algorithm: HmacAlgorithm,
): string {
  const unsigned = `${encodeSegment({ alg: algorithm, typ: 'JWT' })}.${encodeSegment(payload)}`;
  const signature = createHmac(HMAC_DIGESTS[algorithm], signingValue)
    .update(unsigned)
    .digest('base64url');
  return `${unsigned}.${signature}`;
}

/** alg=none 서명 없는 토큰(서명 검증 우회 시도). */
export function unsignedJwt(payload: Record<string, unknown>): string {
  return `${encodeSegment({ alg: 'none', typ: 'JWT' })}.${encodeSegment(payload)}.`;
}

/** 서명 부분의 글자 하나를 바꾼다(형식은 유지). */
export function tamperSignature(token: string): string {
  const lastDot = token.lastIndexOf('.');
  const signature = token.slice(lastDot + 1);
  const first = signature[0] === 'A' ? 'B' : 'A';
  return `${token.slice(0, lastDot + 1)}${first}${signature.slice(1)}`;
}

/** 페이로드를 바꾸고 서명은 원래 것을 그대로 둔다. */
export function tamperPayload(token: string, changes: Record<string, unknown>): string {
  const { header, payload, signature } = decodeJwt(token);
  return `${encodeSegment(header)}.${encodeSegment({ ...payload, ...changes })}.${signature}`;
}

export function nowInSeconds(): number {
  return Math.floor(Date.now() / MS_PER_SECOND);
}

// ---------- 해시 ----------

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/**
 * refresh 토큰 원문의 SHA-256 을 흔한 인코딩으로 모두 만든다. 규약 7은 "SHA-256 해시만"이라 인코딩을
 * 정하지 않았으므로, 테스트는 셋 중 하나와 같으면 받아들인다.
 */
export function sha256Encodings(value: string): string[] {
  const digest = createHash('sha256').update(value).digest();
  return [digest.toString('hex'), digest.toString('base64'), digest.toString('base64url')];
}

// ---------- 가짜 GitHub OAuth 클라이언트 (규약 8) ----------

export interface FakeGithubUser {
  id: string;
  login: string;
  avatarUrl: string | null;
}

/**
 * 지시서의 GithubOAuthClient 인터페이스를 따르는 가짜. 실제 GitHub 에 요청하지 않는다.
 * 호출 기록을 남겨 "state 가 틀리면 code 교환을 하지 않는다" 같은 순서를 확인한다.
 */
export class FakeGithubOAuthClient {
  /** exchangeCode 가 돌려줄 GitHub access token(더미). 로그·DB에 남지 않는지 확인하는 표식이다. */
  static readonly ISSUED_GITHUB_ACCESS = 'gho-dummy-github-access-7f3e1a';

  readonly exchangedCodes: string[] = [];
  readonly fetchedWith: string[] = [];
  user: FakeGithubUser;
  failAt: 'exchange' | 'fetch' | null = null;

  constructor(user: FakeGithubUser) {
    this.user = user;
  }

  async exchangeCode(code: string): Promise<string> {
    this.exchangedCodes.push(code);
    if (this.failAt === 'exchange') throw new Error('가짜 GitHub: code 교환 실패');
    return FakeGithubOAuthClient.ISSUED_GITHUB_ACCESS;
  }

  async fetchUser(accessToken: string): Promise<FakeGithubUser> {
    this.fetchedWith.push(accessToken);
    if (this.failAt === 'fetch') throw new Error('가짜 GitHub: 사용자 조회 실패');
    return { ...this.user };
  }

  reset(user: FakeGithubUser): void {
    this.user = user;
    this.failAt = null;
    this.exchangedCodes.length = 0;
    this.fetchedWith.length = 0;
  }
}

/**
 * createApp 의 options 에 가짜 클라이언트를 싣는다(지시서: CreateAppOptions 에 githubOAuthClient 필드 추가).
 * 필드가 아직 타입에 없으므로 객체 리터럴의 초과 속성 검사를 피하도록 변수로 만들어 넘긴다.
 */
export function appOptionsWith(
  githubOAuthClient: FakeGithubOAuthClient,
  logStream: NodeJS.WritableStream,
): { logStream: NodeJS.WritableStream } {
  const options = { logStream, githubOAuthClient };
  return options;
}

// ---------- 클라이언트 IP ----------

// 문서용 예시 대역(RFC 5737). 테스트마다 다른 IP 를 써서 10회/분 제한(규약 9)이 서로 섞이지 않게 한다.
// trust proxy 1(백엔드 §5.2)이므로 X-Forwarded-For 의 마지막 값이 요청 IP 가 된다.
let nextHost = 1;
const MAX_HOST = 254;

export function nextClientIp(prefix = '198.51.100'): string {
  const host = nextHost;
  nextHost = nextHost >= MAX_HOST ? 1 : nextHost + 1;
  return `${prefix}.${host}`;
}

export const FORWARDED_FOR_HEADER = 'X-Forwarded-For';

// ---------- 로그 ----------

export function createLogCollector(): { stream: Writable; output: () => string } {
  const chunks: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer | string, _encoding, callback) {
      chunks.push(chunk.toString());
      callback();
    },
  });
  return { stream, output: () => chunks.join('') };
}

export function discardLogs(): Writable {
  return new Writable({
    write(_chunk, _encoding, callback) {
      callback();
    },
  });
}

const LOG_WAIT_TIMEOUT_MS = 2_000;
const LOG_POLL_INTERVAL_MS = 10;

/** 요청 로그는 응답이 끝난 뒤 쓰이므로, 표식 문자열이 보일 때까지 짧게 기다린다. */
export async function waitForLog(output: () => string, marker: string): Promise<string> {
  const deadline = Date.now() + LOG_WAIT_TIMEOUT_MS;
  while (!output().includes(marker) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, LOG_POLL_INTERVAL_MS));
  }
  return output();
}

// ---------- 공통 기대값 ----------

export const CACHE_CONTROL_PRIVATE_NO_STORE = 'private, no-store';
export const CSRF_HEADER = 'X-Requested-With';
export const CSRF_VALUE = 'jblog';
export const ACCESS_COOKIE = 'jb_at';
export const REFRESH_COOKIE = 'jb_rt';
export const STATE_COOKIE = 'jb_oauth_state';
export const ACCESS_LIFETIME_SECONDS = 15 * 60;
export const REFRESH_LIFETIME_SECONDS = 7 * 24 * 60 * 60;
export const STATE_LIFETIME_SECONDS = 5 * 60;
// Max-Age 대신 Expires 만 쓰는 구현에서 초 단위 반올림·요청 시간 차이를 허용한다.
export const LIFETIME_TOLERANCE_SECONDS = 5;
export const LOGIN_FAILED_LOCATION = '/admin/login?error=failed';
export const LOGIN_NOT_ALLOWED_LOCATION = '/admin/login?error=not_allowed';
export const LOGIN_SUCCESS_LOCATION = '/admin';
export const MIN_STATE_BYTES = 32;
export const REFRESH_RANDOM_BYTES = 32;
