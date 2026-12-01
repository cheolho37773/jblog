import { createIntegrationEnv } from '../support/integration-db';
import { TEST_AUTH_ENV } from './auth-env';
import { TEST_REVALIDATE_ENV } from './revalidate-env';
import { TEST_UPLOAD_ENV } from './upload-env';

/**
 * 통합 테스트용 환경(createIntegrationEnv) + 인증 더미 값(M3-02 규약 11).
 * 인증 값은 이 파일의 더미가 이긴다: support 쪽에 인증 값이 추가돼도 테스트가 기대하는 허용 ID·서명 값이 바뀌지 않는다.
 */
export function createAuthIntegrationEnv(databaseUrl: string): Record<string, unknown> {
  return {
    ...createIntegrationEnv(databaseUrl),
    ...TEST_AUTH_ENV,
    ...TEST_REVALIDATE_ENV,
    ...TEST_UPLOAD_ENV,
  };
}
