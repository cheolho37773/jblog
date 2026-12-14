// M3-10: 관리자 인증(jb_at) 테스트가 쓰는 상수와 JWT 서명 도구. 단위 테스트(Vitest)·픽스처 E2E·풀스택 E2E가 함께 쓴다.
// - playwright.config.ts의 envOf가 픽스처 프론트 서버(prod·components)에 JWT_ACCESS_SECRET으로 넣는 값은
//   아래 ADMIN_JWT_ACCESS_DUMMY_FIXTURE와 같아야 한다(M3-09 revalidate.ts 방식, devops 인계 노트 참고).
// - 풀스택 서버는 FULLSTACK_JWT_ACCESS_DUMMY(playwright.config.ts의 FULLSTACK_DUMMY_JWT_ACCESS와 같은 값)를 쓴다.
// - 모두 명백한 더미 값이다(이름·값에 dummy). 비밀이 아니며 32자 이상 규칙만 맞춘다.
// - Playwright가 CommonJS로 불러오므로 import.meta를 쓰지 않는다. node:crypto만 쓴다(새 의존성 없음).
import { createHmac, randomUUID } from 'node:crypto';

/** 픽스처 E2E 프론트 서버(prod·components)의 JWT_ACCESS_SECRET 값(더미). */
export const ADMIN_JWT_ACCESS_DUMMY_FIXTURE = 'e2e-dummy-jwt-access-0123456789abcdef';

/** 풀스택 E2E의 백엔드·프론트 공통 JWT_ACCESS_SECRET 값(더미). playwright.config.ts와 같아야 한다. */
export const FULLSTACK_JWT_ACCESS_DUMMY = 'fullstack-dummy-jwt-access-0123456789';

/** 백엔드 auth-cookies.ts의 access 쿠키 이름. */
export const ACCESS_COOKIE = 'jb_at';
/** 백엔드 auth-cookies.ts의 refresh 쿠키 이름. */
export const REFRESH_COOKIE = 'jb_rt';

const SECONDS_PER_MINUTE = 60;
/** 백엔드 ACCESS_LIFETIME_MS(15분)와 같은 수명(초). */
export const ACCESS_LIFETIME_SECONDS = 15 * SECONDS_PER_MINUTE;
const MS_PER_SECOND = 1000;

export const nowInSeconds = (): number => Math.floor(Date.now() / MS_PER_SECOND);

const base64UrlOfJson = (value: unknown): string =>
  Buffer.from(JSON.stringify(value)).toString('base64url');

type HmacAlgorithm = 'sha256' | 'sha512';

/** `<header>.<payload>`에 HMAC 서명을 만든다(base64url). */
export function hmacSignature(
  signingInput: string,
  signingValue: string,
  algorithm: HmacAlgorithm = 'sha256',
): string {
  return createHmac(algorithm, signingValue).update(signingInput).digest('base64url');
}

export interface RawJwtParts {
  header: unknown;
  payload: unknown;
  signingValue: string;
  /** 서명에 쓸 해시. 기본 sha256(HS256). 헤더의 alg와 따로 정해 위조 토큰을 만든다. */
  algorithm?: HmacAlgorithm;
}

/** 헤더·페이로드를 그대로 base64url로 붙여 서명한다. 위조·형식 오류 사례를 만들 때 쓴다. */
export function encodeJwt({ header, payload, signingValue, algorithm }: RawJwtParts): string {
  const signingInput = `${base64UrlOfJson(header)}.${base64UrlOfJson(payload)}`;
  return `${signingInput}.${hmacSignature(signingInput, signingValue, algorithm)}`;
}

export interface AccessClaims {
  sub: string;
  tv: number;
  sid: string;
  iat: number;
  exp: number;
}

/** 백엔드(@nestjs/jwt)가 발급하는 모양의 클레임. 필요한 값만 덮어쓴다. */
export function accessClaims(overrides: Partial<AccessClaims> = {}): AccessClaims {
  const issuedAt = nowInSeconds();
  return {
    sub: randomUUID(),
    tv: 0,
    sid: randomUUID(),
    iat: issuedAt,
    exp: issuedAt + ACCESS_LIFETIME_SECONDS,
    ...overrides,
  };
}

/** 백엔드와 같은 형식(HS256, typ JWT)의 access 토큰을 만든다. payload는 그대로 담는다. */
export function signAccessJwt(payload: object, signingValue: string): string {
  return encodeJwt({ header: { alg: 'HS256', typ: 'JWT' }, payload, signingValue });
}
