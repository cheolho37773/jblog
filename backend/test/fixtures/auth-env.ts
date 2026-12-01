import { TEST_REVALIDATE_ENV } from './revalidate-env';
import { TEST_UPLOAD_ENV } from './upload-env';

// 인증 환경변수(M3-02 규약 11)의 테스트 더미 값. 모두 비밀이 아니며 실제 GitHub·JWT 설정과 무관하다.
// 규약 11로 이 변수들이 필수가 되므로, createApp 을 부르는 모든 테스트는 withAuthEnv 로 환경을 만든다.
//
// 상수 이름에 SECRET·TOKEN·KEY 를 쓰지 않는다: 커밋 전 비밀정보 검사가 하드코딩된 비밀값으로 오인한다.

// JWT 서명 더미 값. 규약 11의 최소 길이(32자)보다 길다. 테스트가 만료·변조 토큰을 직접 서명할 때도 쓴다.
export const DUMMY_JWT_ACCESS = 'dummy-jwt-access-signing-value-for-tests-01';
const DUMMY_JWT_REFRESH = 'dummy-jwt-refresh-signing-value-for-tests-02';
// 규약 11 경계값: 32자는 통과, 31자는 거부.
export const MIN_JWT_SIGNING_LENGTH = 32;

export const DUMMY_GITHUB_CLIENT_ID = 'dummy-github-client-id';
const DUMMY_GITHUB_CLIENT_PASS = 'dummy-github-client-pass-value';
export const DUMMY_GITHUB_CALLBACK_URL = 'http://localhost:3000/api/auth/github/callback';

// 허용 목록 ID와 허용되지 않은 ID. GitHub 숫자 ID 형식(양의 정수 문자열)이다.
export const TEST_ADMIN_GITHUB_ID = '10000001';
export const OTHER_GITHUB_ID = '20000002';

// 비밀값 원문을 로그·메시지 누출 검사에 쓸 수 있도록 내보낸다.
export const DUMMY_AUTH_VALUES = {
  jwtAccess: DUMMY_JWT_ACCESS,
  jwtRefresh: DUMMY_JWT_REFRESH,
  githubClientPass: DUMMY_GITHUB_CLIENT_PASS,
} as const;

export const AUTH_ENV_NAMES = [
  'JWT_ACCESS_SECRET',
  'JWT_REFRESH_SECRET',
  'GITHUB_CLIENT_ID',
  'GITHUB_CLIENT_SECRET',
  'GITHUB_CALLBACK_URL',
  'ADMIN_GITHUB_ID',
] as const;

export const TEST_AUTH_ENV: Record<(typeof AUTH_ENV_NAMES)[number], string> = {
  JWT_ACCESS_SECRET: DUMMY_JWT_ACCESS,
  JWT_REFRESH_SECRET: DUMMY_JWT_REFRESH,
  GITHUB_CLIENT_ID: DUMMY_GITHUB_CLIENT_ID,
  GITHUB_CLIENT_SECRET: DUMMY_GITHUB_CLIENT_PASS,
  GITHUB_CALLBACK_URL: DUMMY_GITHUB_CALLBACK_URL,
  ADMIN_GITHUB_ID: TEST_ADMIN_GITHUB_ID,
};

/** 기존 환경 객체에 인증 더미 값을 더한다. 같은 이름은 env 쪽이 이긴다(특정 값을 바꿔 시험할 때). */
export function withAuthEnv(env: Record<string, unknown>): Record<string, unknown> {
  // M3-04 규약 8: 캐시 갱신 변수도 필수라 함께 싣는다.
  // M3-08 규약 1: 업로드 변수도 필수라 함께 싣는다.
  return { ...TEST_AUTH_ENV, ...TEST_REVALIDATE_ENV, ...TEST_UPLOAD_ENV, ...env };
}
