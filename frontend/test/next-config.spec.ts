import { getPathMatch } from 'next/dist/shared/lib/router/utils/path-match';
import { PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_BUILD } from 'next/constants';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import createNextConfig from '../next.config';

// 명백한 더미 값. 비밀이 아니다. 설정 로드가 요구하는 환경변수를 테스트 안에서 채운다(.env* 미사용).
const INTERNAL_KEY = 'dummy-internal-key-not-secret';
const DUMMY_ENV = {
  API_INTERNAL_URL: 'http://api.dummy.invalid:4000',
  NEXT_PUBLIC_SITE_URL: 'http://site.dummy.invalid:3000',
  INTERNAL_API_KEY: INTERNAL_KEY,
};
const VARIABLE_NAME = 'JBLOG_DEV_ALLOWED_ORIGINS';
const PHONE_HOST = '192.168.0.10';

describe('createNextConfig allowedDevOrigins', () => {
  beforeEach(() => {
    for (const [key, value] of Object.entries(DUMMY_ENV)) vi.stubEnv(key, value);
    vi.stubEnv(VARIABLE_NAME, undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('개발 서버 단계에서 변수에 호스트가 있으면 allowedDevOrigins에 들어간다', () => {
    vi.stubEnv(VARIABLE_NAME, PHONE_HOST);

    expect(createNextConfig(PHASE_DEVELOPMENT_SERVER).allowedDevOrigins).toEqual([PHONE_HOST]);
  });

  it('개발 서버 단계에서 변수가 없으면 allowedDevOrigins를 설정하지 않는다', () => {
    const origins = createNextConfig(PHASE_DEVELOPMENT_SERVER).allowedDevOrigins;

    expect(origins ?? []).toEqual([]);
  });

  it('운영 빌드 단계에서는 변수에 값이 있어도 allowedDevOrigins가 없다', () => {
    vi.stubEnv(VARIABLE_NAME, PHONE_HOST);

    const origins = createNextConfig(PHASE_PRODUCTION_BUILD).allowedDevOrigins;

    expect(origins ?? []).toEqual([]);
  });

  it('개발 서버 단계에서 http://가 붙은 값이면 설정 로드가 오류로 멈춘다', () => {
    vi.stubEnv(VARIABLE_NAME, 'http://192.168.0.10');

    expect(() => createNextConfig(PHASE_DEVELOPMENT_SERVER)).toThrow(VARIABLE_NAME);
  });
});

describe('createNextConfig 읽기 전용 실행 설정 (MD1-03)', () => {
  beforeEach(() => {
    for (const [key, value] of Object.entries(DUMMY_ENV)) vi.stubEnv(key, value);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('운영 빌드 단계에서 cacheHandler가 cache-handler.mjs를 가리킨다', () => {
    const { cacheHandler } = createNextConfig(PHASE_PRODUCTION_BUILD);

    expect(cacheHandler).toMatch(/[\\/]cache-handler\.mjs$/);
  });

  it('운영 빌드 단계에서 기본 메모리 캐시를 끈다(cacheMaxMemorySize 0)', () => {
    expect(createNextConfig(PHASE_PRODUCTION_BUILD).cacheMaxMemorySize).toBe(0);
  });

  it('운영 빌드 단계에서 이미지 최적화기를 끈다(images.unoptimized)', () => {
    expect(createNextConfig(PHASE_PRODUCTION_BUILD).images?.unoptimized).toBe(true);
  });

  it('개발 서버 단계에서도 rewrites(/api, /uploads)는 그대로다', async () => {
    const rewrites = await createNextConfig(PHASE_DEVELOPMENT_SERVER).rewrites?.();

    expect(rewrites).toEqual([
      { source: '/api/:path*', destination: 'http://api.dummy.invalid:4000/api/:path*' },
      { source: '/uploads/:path*', destination: 'http://api.dummy.invalid:4000/uploads/:path*' },
    ]);
  });
});

// M4-T3 규약 12: 응답의 X-Powered-By(서버 종류 노출, 관리자 comms [A-29] 3번)를 끈다. 모든 phase에서 false여야 한다.
describe('createNextConfig poweredByHeader (M4-T3)', () => {
  beforeEach(() => {
    for (const [key, value] of Object.entries(DUMMY_ENV)) vi.stubEnv(key, value);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each([
    ['운영 빌드', PHASE_PRODUCTION_BUILD],
    ['개발 서버', PHASE_DEVELOPMENT_SERVER],
    ['운영 서버 실행', 'phase-production-server'],
  ])('%s 단계에서 poweredByHeader가 false다', (_name, phase) => {
    expect(createNextConfig(phase).poweredByHeader).toBe(false);
  });
});

// M5-03: 화면 응답의 보안 헤더. 값이 실제로 나가는지는 e2e/security-headers.spec.ts가 본다.
describe('createNextConfig 보안 헤더 (M5-03)', () => {
  beforeEach(() => {
    for (const [key, value] of Object.entries(DUMMY_ENV)) vi.stubEnv(key, value);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  // 개발 서버는 /api·/uploads를 백엔드로 넘기므로, 여기서 헤더를 붙이면 백엔드가 정한 값을 덮는다.
  it.each([PHASE_PRODUCTION_BUILD, PHASE_DEVELOPMENT_SERVER])(
    '%s 단계에서 화면 경로에만 적용하고 백엔드 경로는 제외한다',
    async (phase) => {
      const rules = (await createNextConfig(phase).headers?.()) ?? [];
      expect(rules).toHaveLength(1);
      const matches = (path: string) => getPathMatch(rules[0]!.source)(path) !== false;

      for (const path of ['/', '/blog', '/blog/api', '/admin/posts', '/apixel', '/feed.xml']) {
        expect(matches(path), path).toBe(true);
      }
      for (const path of ['/api', '/api/posts', '/uploads/2026/12/a.webp']) {
        expect(matches(path), path).toBe(false);
      }
    },
  );
});
