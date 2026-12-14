// 통합 테스트 globalTeardown: 공용 잠금을 풀고 접속 정보 파일을 지운다. 테스트 DB의 데이터는 남겨도 된다(다음 실행이 초기화한다).
// Jest는 globalTeardown 모듈의 default export를 실행하므로 파일을 따로 둔다.
import { releaseIntegrationDatabaseLock } from './setup-integration';
import { removeIntegrationDatabaseUrl } from './setup-integration-database';

export default function teardownIntegrationDatabase(): void {
  try {
    releaseIntegrationDatabaseLock();
  } finally {
    removeIntegrationDatabaseUrl();
  }
}
