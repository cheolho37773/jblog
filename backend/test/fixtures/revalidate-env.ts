// 캐시 갱신 outbox(M3-04 규약 8) 환경변수의 테스트 더미 값. 비밀이 아니다.
// createApp 이 이 두 변수를 필수로 요구하므로 withAuthEnv·createAuthIntegrationEnv 가 함께 싣는다.
//
// 상수 이름에 SECRET·TOKEN·KEY 를 쓰지 않는다: 커밋 전 비밀정보 검사가 하드코딩된 비밀값으로 오인한다.

// 규약 8의 최소 길이(32자)보다 길다.
export const DUMMY_REVALIDATE_VALUE = 'dummy-revalidate-shared-value-for-tests-01';
export const MIN_REVALIDATE_VALUE_LENGTH = 32;
// 가짜 전송을 주입하는 테스트에서는 닿지 않는 주소(닫힌 포트).
export const DUMMY_WEB_REVALIDATE_URL = 'http://127.0.0.1:9/internal/revalidate';

export const REVALIDATE_ENV_NAMES = ['WEB_REVALIDATE_URL', 'REVALIDATE_SECRET'] as const;

export const TEST_REVALIDATE_ENV: Record<(typeof REVALIDATE_ENV_NAMES)[number], string> = {
  WEB_REVALIDATE_URL: DUMMY_WEB_REVALIDATE_URL,
  REVALIDATE_SECRET: DUMMY_REVALIDATE_VALUE,
};
