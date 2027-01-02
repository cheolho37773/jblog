import path from 'node:path';

// 기본 E2E가 검사하는 두 빌드의 위치 (M5-06c #103).
// 개발자의 frontend/.env*가 읽히지 않도록 .env* 없는 복사본에서 빌드한다(scripts/e2e/isolated-frontend.sh).
// 복사본은 저장소 루트 바로 아래의 `.<name>-frontend/`다. Playwright는 frontend/에서 실행되므로 상대 경로는 한 단계 위에서 시작한다.
export interface IsolatedBuild {
  /** isolated-frontend.sh에 넘기는 이름 */
  name: string;
  /** next.config.ts가 JBLOG_DEV_PAGES로 고르는 산출물 폴더 */
  distDir: string;
}

export const PROD_BUILD: IsolatedBuild = { name: 'e2e-prod', distDir: '.next' };
export const COMPONENTS_BUILD: IsolatedBuild = {
  name: 'e2e-components',
  distDir: '.next-components',
};
export const FULLSTACK_BUILD: IsolatedBuild = { name: 'fullstack', distDir: '.next' };

const folderOf = ({ name }: IsolatedBuild) => `.${name}-frontend`;

/** 복사본 폴더. */
export const buildRoot = (build: IsolatedBuild) => path.join('..', folderOf(build));

/** 산출물 폴더(static·server·standalone이 들어 있다). */
export const buildOutput = (build: IsolatedBuild) => path.join(buildRoot(build), build.distDir);

/** standalone 서버 폴더. 추적 루트(저장소 루트) 기준 상대 위치라 복사본 폴더 이름이 한 번 더 들어간다. */
export const standaloneApp = (build: IsolatedBuild) =>
  path.join(buildOutput(build), 'standalone', folderOf(build));
