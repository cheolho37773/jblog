import { execFileSync } from 'node:child_process';
import { COMPONENTS_BUILD, PROD_BUILD } from './build-output';

// 기본 E2E가 끝나면 빌드 복사본을 지운다. 소스 사본이 남아 편집기 검색·디스크를 차지하지 않게 한다.
// 서버를 띄우지 못하고 끝난 실행(다른 E2E가 포트를 쓰는 중)에서는 Playwright가 이 함수를 부르지 않아 남의 복사본을 지우지 않는다.
export default function cleanBuilds(): void {
  for (const { name } of [PROD_BUILD, COMPONENTS_BUILD]) {
    execFileSync('bash', ['../scripts/e2e/isolated-frontend.sh', 'clean', name]);
  }
}
