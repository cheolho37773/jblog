// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  accessClaims,
  encodeJwt,
  hmacSignature,
  nowInSeconds,
  signAccessJwt,
} from '../../../e2e/fixtures/admin-auth';

/**
 * M3-10 ① 선작성: 1차 관문의 jb_at 검증 (지시서 동작 규약 3).
 * 백엔드(@nestjs/jwt, HS256)와 같은 형식의 토큰을 node:crypto로 직접 서명해 확인한다. 구현 전이라 동적 import 한다.
 */

// 명백한 더미 서명 값(32자 이상). 실제 값이 아니다.
const SIGNING_DUMMY = 'unit-dummy-jwt-access-0123456789abcdef';
const OTHER_SIGNING_DUMMY = 'unit-dummy-other-signing-0123456789abcdef';
// 고정 시각(초). nowSeconds 인자로 넘긴다.
const NOW = 1_800_000_000;

type Verify = (token: string | undefined, signingValue: string, nowSeconds?: number) => boolean;

async function loadVerify(): Promise<Verify> {
  const path = './access-token';
  const loaded = (await import(/* @vite-ignore */ path)) as { verifyAccessToken?: Verify };
  if (!loaded.verifyAccessToken) throw new Error('verifyAccessToken이 없다');
  return loaded.verifyAccessToken;
}

const validClaims = () => accessClaims({ iat: NOW - 10, exp: NOW + 60 });
const signWith = (payload: object) => signAccessJwt(payload, SIGNING_DUMMY);

async function verifyAtNow(token: string | undefined): Promise<boolean> {
  return (await loadVerify())(token, SIGNING_DUMMY, NOW);
}

function withoutClaim(name: keyof ReturnType<typeof validClaims>) {
  const claims: Record<string, unknown> = { ...validClaims() };
  delete claims[name];
  return claims;
}

let consoleSpies: ReturnType<typeof vi.spyOn>[];

beforeEach(() => {
  consoleSpies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
    vi.spyOn(console, level).mockImplementation(() => {}),
  );
});

afterEach(() => {
  consoleSpies.forEach((spy) => spy.mockRestore());
});

describe('verifyAccessToken: 통과', () => {
  it('백엔드와 같은 형식(HS256, sub·tv·sid·exp)으로 서명한 토큰은 true다', async () => {
    expect(await verifyAtNow(signWith(validClaims()))).toBe(true);
  });

  it('nowSeconds를 주지 않으면 현재 시각으로 만료를 본다', async () => {
    const verify = await loadVerify();
    const token = signWith(accessClaims({ exp: nowInSeconds() + 60 }));

    expect(verify(token, SIGNING_DUMMY)).toBe(true);
  });

  it('exp가 현재 시각보다 1초라도 크면 true다', async () => {
    expect(await verifyAtNow(signWith({ ...validClaims(), exp: NOW + 1 }))).toBe(true);
  });

  it('typ 헤더가 없어도 alg가 HS256이면 true다', async () => {
    const token = encodeJwt({
      header: { alg: 'HS256' },
      payload: validClaims(),
      signingValue: SIGNING_DUMMY,
    });

    expect(await verifyAtNow(token)).toBe(true);
  });

  it('tv가 0이어도(정수) true다', async () => {
    expect(await verifyAtNow(signWith({ ...validClaims(), tv: 0 }))).toBe(true);
  });
});

describe('verifyAccessToken: 만료', () => {
  it('exp가 현재 시각과 같으면 false다(여유 시간 없음)', async () => {
    expect(await verifyAtNow(signWith({ ...validClaims(), exp: NOW }))).toBe(false);
  });

  it('exp가 지났으면 false다', async () => {
    expect(await verifyAtNow(signWith({ ...validClaims(), exp: NOW - 1 }))).toBe(false);
  });

  it('nowSeconds를 주지 않아도 지난 exp는 false다', async () => {
    const verify = await loadVerify();
    const token = signWith(accessClaims({ exp: nowInSeconds() - 1 }));

    expect(verify(token, SIGNING_DUMMY)).toBe(false);
  });
});

describe('verifyAccessToken: 알고리즘 위조', () => {
  it('alg=none이고 서명이 비어 있으면 false다', async () => {
    const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(JSON.stringify(validClaims())).toString('base64url');

    expect(await verifyAtNow(`${header}.${payload}.`)).toBe(false);
  });

  it('alg=none인데 HS256 서명을 붙여도 false다', async () => {
    const token = encodeJwt({
      header: { alg: 'none', typ: 'JWT' },
      payload: validClaims(),
      signingValue: SIGNING_DUMMY,
    });

    expect(await verifyAtNow(token)).toBe(false);
  });

  it('HS512로 서명한 토큰은 같은 서명 값이어도 false다', async () => {
    const token = encodeJwt({
      header: { alg: 'HS512', typ: 'JWT' },
      payload: validClaims(),
      signingValue: SIGNING_DUMMY,
      algorithm: 'sha512',
    });

    expect(await verifyAtNow(token)).toBe(false);
  });

  it('헤더는 HS512인데 서명은 HS256이면 false다', async () => {
    const token = encodeJwt({
      header: { alg: 'HS512', typ: 'JWT' },
      payload: validClaims(),
      signingValue: SIGNING_DUMMY,
    });

    expect(await verifyAtNow(token)).toBe(false);
  });

  it.each(['hs256', 'RS256', ''])('alg가 정확히 HS256이 아니면(%s) false다', async (alg) => {
    const token = encodeJwt({
      header: { alg },
      payload: validClaims(),
      signingValue: SIGNING_DUMMY,
    });

    expect(await verifyAtNow(token)).toBe(false);
  });

  it('alg가 없으면 false다', async () => {
    const token = encodeJwt({
      header: { typ: 'JWT' },
      payload: validClaims(),
      signingValue: SIGNING_DUMMY,
    });

    expect(await verifyAtNow(token)).toBe(false);
  });
});

describe('verifyAccessToken: 서명·페이로드 변조', () => {
  it('다른 서명 값으로 서명한 토큰은 false다', async () => {
    expect(await verifyAtNow(signAccessJwt(validClaims(), OTHER_SIGNING_DUMMY))).toBe(false);
  });

  it('서명 가운데 한 글자를 바꾸면 false다', async () => {
    const token = signWith(validClaims());
    const [header, payload, signature = ''] = token.split('.');
    // 가운데 글자는 언제나 데이터 비트만 담는다(마지막 글자는 아래 비정규 인코딩 테스트가 본다).
    const middle = Math.floor(signature.length / 2);
    const replaced = signature[middle] === 'A' ? 'B' : 'A';
    const tampered = `${signature.slice(0, middle)}${replaced}${signature.slice(middle + 1)}`;

    expect(await verifyAtNow(`${header}.${payload}.${tampered}`)).toBe(false);
  });

  // ④ 독립 검증에서 발견: HMAC-SHA256(32바이트)의 base64url 43글자 중 마지막 글자의 아래 2비트는 버려지는 비트라,
  // 바이트로 풀어 비교하면 다른 문자열이 같은 서명으로 통과한다. 백엔드(jsonwebtoken/jws)는 서명 문자열을 비교해 거부한다.
  it('같은 바이트로 풀리는 비정규 base64url 서명(마지막 글자의 버려지는 비트만 다름)은 false다', async () => {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    const token = signWith(validClaims());
    const [header, payload, signature = ''] = token.split('.');
    const last = signature.at(-1) ?? 'A';
    const sameBytes = alphabet[alphabet.indexOf(last) ^ 1];
    const nonCanonical = `${signature.slice(0, -1)}${sameBytes}`;
    expect(Buffer.from(nonCanonical, 'base64url')).toEqual(Buffer.from(signature, 'base64url'));

    expect(await verifyAtNow(`${header}.${payload}.${nonCanonical}`)).toBe(false);
  });

  it('서명 길이가 다르면(잘림·덧붙임) 예외 없이 false다', async () => {
    const token = signWith(validClaims());

    expect(await verifyAtNow(token.slice(0, -4))).toBe(false);
    expect(await verifyAtNow(`${token}AAAA`)).toBe(false);
  });

  it('서명 뒤 페이로드를 바꾸면(sub 교체) false다', async () => {
    const token = signWith(validClaims());
    const [header, , signature] = token.split('.');
    const forgedPayload = Buffer.from(
      JSON.stringify({ ...validClaims(), sub: 'someone-else' }),
    ).toString('base64url');

    expect(await verifyAtNow(`${header}.${forgedPayload}.${signature}`)).toBe(false);
  });

  it('서명 뒤 exp를 늘리면 false다', async () => {
    const expired = { ...validClaims(), exp: NOW - 100 };
    const token = signWith(expired);
    const [header, , signature] = token.split('.');
    const extended = Buffer.from(JSON.stringify({ ...expired, exp: NOW + 600 })).toString(
      'base64url',
    );

    expect(await verifyAtNow(`${header}.${extended}.${signature}`)).toBe(false);
  });
});

describe('verifyAccessToken: 클레임', () => {
  it.each(['sub', 'tv', 'sid', 'exp'] as const)('%s가 없으면 false다', async (name) => {
    expect(await verifyAtNow(signWith(withoutClaim(name)))).toBe(false);
  });

  it.each([
    ['sub 빈 문자열', { sub: '' }],
    ['sub 숫자', { sub: 1 }],
    ['tv 실수', { tv: 1.5 }],
    ['tv 문자열', { tv: '1' }],
    ['tv null', { tv: null }],
    ['sid UUID 아님', { sid: 'not-a-uuid' }],
    ['sid 숫자', { sid: 12345 }],
    ['exp 문자열', { exp: String(NOW + 60) }],
    ['exp null', { exp: null }],
  ])('%s이면 false다', async (_case, patch) => {
    expect(await verifyAtNow(signWith({ ...validClaims(), ...patch }))).toBe(false);
  });
});

describe('verifyAccessToken: 형식 오류는 예외 없이 false', () => {
  it.each([
    ['undefined', undefined],
    ['빈 문자열', ''],
    ['두 부분', 'aaa.bbb'],
    ['네 부분', 'aaa.bbb.ccc.ddd'],
    ['점만', '..'],
    ['base64가 아닌 헤더', '%%%.bbb.ccc'],
  ])('%s', async (_case, token) => {
    const verify = await loadVerify();

    expect(() => verify(token, SIGNING_DUMMY, NOW)).not.toThrow();
    expect(verify(token, SIGNING_DUMMY, NOW)).toBe(false);
  });

  it('네 부분 토큰은 앞 세 부분이 올바르게 서명돼 있어도 false다', async () => {
    expect(await verifyAtNow(`${signWith(validClaims())}.extra`)).toBe(false);
  });

  it('페이로드가 JSON이 아니면(올바른 서명) false다', async () => {
    const header = Buffer.from(JSON.stringify({ alg: 'HS256' })).toString('base64url');
    const payload = Buffer.from('not-json').toString('base64url');
    const signingInput = `${header}.${payload}`;
    const token = `${signingInput}.${hmacSignature(signingInput, SIGNING_DUMMY)}`;

    expect(await verifyAtNow(token)).toBe(false);
  });

  it.each([
    ['배열', [1, 2]],
    ['null', null],
    ['숫자', 42],
  ])('페이로드가 객체가 아니면(%s) false다', async (_case, payload) => {
    const token = encodeJwt({ header: { alg: 'HS256' }, payload, signingValue: SIGNING_DUMMY });

    expect(await verifyAtNow(token)).toBe(false);
  });

  it('헤더가 JSON이 아니면(올바른 서명) false다', async () => {
    const header = Buffer.from('{alg:HS256').toString('base64url');
    const payload = Buffer.from(JSON.stringify(validClaims())).toString('base64url');
    const signingInput = `${header}.${payload}`;
    const token = `${signingInput}.${hmacSignature(signingInput, SIGNING_DUMMY)}`;

    expect(await verifyAtNow(token)).toBe(false);
  });
});

describe('verifyAccessToken: 토큰·서명 값을 로그에 남기지 않는다', () => {
  it('통과·거부 어느 경우에도 console에 토큰·서명 값이 나오지 않는다', async () => {
    const verify = await loadVerify();
    const valid = signWith(validClaims());
    const forged = signAccessJwt(validClaims(), OTHER_SIGNING_DUMMY);

    verify(valid, SIGNING_DUMMY, NOW);
    verify(forged, SIGNING_DUMMY, NOW);
    verify('garbage.token.value', SIGNING_DUMMY, NOW);

    const logged = consoleSpies.flatMap((spy) => spy.mock.calls.flat().map(String)).join('\n');
    expect(logged).not.toContain(valid);
    expect(logged).not.toContain(forged);
    expect(logged).not.toContain(SIGNING_DUMMY);
  });
});
