import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';
import {
  ADMIN_JWT_ACCESS_DUMMY_FIXTURE,
  FULLSTACK_JWT_ACCESS_DUMMY,
} from './e2e/fixtures/admin-auth';
import {
  buildOutput,
  buildRoot,
  COMPONENTS_BUILD,
  FULLSTACK_BUILD,
  PROD_BUILD,
  standaloneApp,
} from './e2e/fixtures/build-output';
import { REVALIDATE_DUMMY_FIXTURE } from './e2e/fixtures/revalidate';

// 서버 2종 (M1-03 동작 규약 2). 둘 다 운영 이미지(frontend/Dockerfile)와 같은 standalone 서버다.
// - prod: 운영 빌드. 스모크·토큰·"/dev/components는 404" 검증.
// - components: JBLOG_DEV_PAGES=1로 빌드해 개발 전용 페이지(*.dev.tsx)를 포함한 빌드. /dev/components 캡처·동작 검증.
// 두 빌드 모두 개발자의 frontend/.env*를 읽지 않게 .env* 없는 복사본에서 빌드·실행한다(M5-06c #103,
// 이유와 방법은 scripts/e2e/isolated-frontend.sh 주석). 복사본은 빌드마다 따로라 서로의 산출물을 덮지 않는다.
// 포트는 개발 서버(3000)·backend(4000)와 겹치지 않는 e2e 전용 값이다.
// proxyPort는 브라우저가 접속하는 주소다(아래 "E2E 프록시" 참고). port는 프록시 뒤의 Next 서버다.
const PROD_SERVER = { port: 3100, proxyPort: 3200, build: PROD_BUILD, devPages: '' };
const COMPONENTS_SERVER = {
  port: 3101,
  proxyPort: 3201,
  build: COMPONENTS_BUILD,
  devPages: '1',
};

// 픽스처 API 서버(M2-E). 백엔드 대신 고정 응답을 준다. 빌드 검증용 닫힌 포트 4999와 구분되는 값이다.
const FIXTURE_API_PORT = 4100;
// 테스트용 더미 키다. 비밀이 아니다(실제 키는 .env로만 주입한다). 픽스처 서버의 기본 키와 같은 값이어야 한다.
const E2E_INTERNAL_KEY = 'e2e-internal-key-not-secret';

// 풀스택 E2E(M3-E). 픽스처 대신 진짜 백엔드(NODE_ENV=test, dist)와 PostgreSQL을 쓴다.
// JBLOG_FULLSTACK=1일 때만 이 프로젝트와 서버 3종을 켠다(DB가 필요해 기본 pnpm test:e2e에 넣지 않는다).
// 실행은 pnpm test:e2e:fullstack(scripts/e2e/fullstack.sh)이 맡는다. 포트는 위 서버들과 겹치지 않는다.
const FULLSTACK_MODE = process.env.JBLOG_FULLSTACK === '1';
const FULLSTACK_WEB_PORT = 3300;
const FULLSTACK_PROXY_PORT = 3400;
const FULLSTACK_API_PORT = 4200;
const FULLSTACK_TEST_DIR = './e2e/fullstack';
const FULLSTACK_BACKEND_LOG = 'test-results/fullstack-backend.log';
// 프론트·백엔드가 같아야 하는 테스트용 더미 값이다. 비밀이 아니다(32자 이상 규칙만 맞춘다).
const FULLSTACK_REVALIDATE_SHARED = 'fullstack-dummy-revalidate-0123456789';
// 테스트가 풀스택 서버와 같은 값으로 토큰을 서명해야 하므로 e2e/fixtures/admin-auth.ts의 상수를 import해 한 곳에서 관리한다.
const FULLSTACK_DUMMY_JWT_ACCESS = FULLSTACK_JWT_ACCESS_DUMMY;
const FULLSTACK_DUMMY_JWT_REFRESH = 'fullstack-dummy-jwt-refresh-0123456789';
const FULLSTACK_GITHUB_DUMMY = 'fullstack-dummy-github';
const FULLSTACK_INTERNAL_KEY = 'fullstack-internal-api-key';

const COMPONENTS_TEST_DIR = './e2e/components';
const VISUAL_TEST_DIR = './e2e/visual';
const DESIGN_REVIEW_TEST_DIR = './e2e/design-review';

// 시각 회귀·디자인 비교는 기본 실행(pnpm test:e2e)에서 돌지 않는다(M1-05 규약 3).
// 환경값이 있을 때만 해당 프로젝트 하나로 좁혀 켠다. 둘 다 /·/dev/components만 쓰므로 components 서버(3101, 프록시 3201) 하나면 된다.
// - JBLOG_VISUAL=1: 기준 이미지 비교. Linux 컨테이너(scripts/visual/run.sh)에서만 의미가 있다. macOS·GitHub 러너는 폰트 렌더링이 달라 기준이 될 수 없다.
// - JBLOG_DESIGN_REVIEW=1: 원본 참고 이미지(로컬 전용, 비공개)와 비교. 로컬 macOS에서 실행한다.
const VISUAL_MODE = process.env.JBLOG_VISUAL === '1';
const DESIGN_REVIEW_MODE = process.env.JBLOG_DESIGN_REVIEW === '1';

type E2eServer = typeof PROD_SERVER;

const FULLSTACK_SERVER: E2eServer = {
  port: FULLSTACK_WEB_PORT,
  proxyPort: FULLSTACK_PROXY_PORT,
  build: FULLSTACK_BUILD,
  devPages: '',
};

// 브라우저가 보는 주소 = 프록시 주소. 운영에서 사용자가 Nginx 주소로 접속하는 것과 같다.
const originOf = (server: E2eServer) => `http://localhost:${server.proxyPort}`;

// 아래는 명백한 더미 URL이며 비밀값이 아니다.
// API_INTERNAL_URL은 서버 컴포넌트가 API를 부르는 주소로, 픽스처 서버를 가리킨다.
// PORT·HOSTNAME은 standalone server.js가 읽는 값이다.
// JBLOG_DEV_PAGES는 빌드 시점 스위치라 빈 문자열로 덮어, 셸에 남은 값이 prod 빌드에 새지 않게 한다.
const envOf = (server: E2eServer) => ({
  API_INTERNAL_URL: `http://localhost:${FIXTURE_API_PORT}`,
  INTERNAL_API_KEY: E2E_INTERNAL_KEY,
  // 런타임 환경 검증이 요구하는 캐시 갱신 수신 비밀값(더미). 테스트가 서버에 직접 POST할 때 같은 값을 쓰도록
  // e2e/fixtures/revalidate.ts의 상수를 import해 한 곳에서 관리한다. 풀스택 서버는 아래에서 이 값을 덮어쓴다.
  REVALIDATE_SECRET: REVALIDATE_DUMMY_FIXTURE,
  // 관리자 1차 관문(proxy.ts)이 jb_at 서명을 검증하려고 요구하는 더미 값. 픽스처 E2E가 같은 값으로 유효 토큰을 서명하도록
  // e2e/fixtures/admin-auth.ts의 상수를 import한다. 풀스택 서버는 아래에서 백엔드와 같은 값으로 덮어쓴다.
  JWT_ACCESS_SECRET: ADMIN_JWT_ACCESS_DUMMY_FIXTURE,
  NEXT_PUBLIC_SITE_URL: originOf(server),
  PORT: String(server.port),
  // IPv4 루프백에 고정한다. 프록시가 같은 주소로 접속한다(localhost는 컨테이너에서 IPv6로 풀려 엇갈릴 수 있다).
  HOSTNAME: '127.0.0.1',
  JBLOG_DEV_PAGES: server.devPages,
});

// server.js는 정적 파일(<distDir>/static, public)을 복사하지 않으므로 Dockerfile처럼 직접 넣는다.
function standaloneServerCommand({ build }: E2eServer): string {
  const appDir = standaloneApp(build);
  const publicDir = path.join(buildRoot(build), 'public');
  return [
    `bash ../scripts/e2e/isolated-frontend.sh build ${build.name}`,
    `cp -R ${buildOutput(build)}/static ${appDir}/${build.distDir}/`,
    `{ [ ! -d ${publicDir} ] || cp -R ${publicDir} ${appDir}/; }`,
    `node ${appDir}/server.js`,
  ].join(' && ');
}

// 운영 형태로 검증하려고 빌드한 standalone 서버를 띄운다. 개발 서버·next start는 쓰지 않는다.
const webServerOf = (server: E2eServer) => ({
  command: standaloneServerCommand(server),
  url: `http://localhost:${server.port}`,
  env: envOf(server),
  reuseExistingServer: false,
  timeout: 180_000,
});

// 픽스처 API 서버. 모든 프로젝트(prod·components·visual)가 같은 서버를 쓴다.
// frontend 서버보다 먼저 적어, 서버가 뜰 때 API가 이미 응답할 수 있게 한다.
const fixtureApiServer = {
  command: 'node --no-warnings e2e/fixtures/server.ts',
  url: `http://localhost:${FIXTURE_API_PORT}/__fixture/health`,
  env: { FIXTURE_API_PORT: String(FIXTURE_API_PORT), FIXTURE_INTERNAL_KEY: E2E_INTERNAL_KEY },
  reuseExistingServer: false,
  timeout: 30_000,
};

// E2E 프록시: 운영의 Nginx 구조를 흉내 낸다. /api/*·/uploads/*는 픽스처로, 나머지는 Next로 보낸다.
// standalone 서버에는 개발 전용 rewrite가 없고, 브라우저 요청이 같은 출처로 가야 하기 때문이다.
const proxyOf = (server: E2eServer) => ({
  command: 'node ../scripts/e2e/proxy.mjs',
  url: `http://localhost:${server.proxyPort}/__proxy/health`,
  env: {
    E2E_PROXY_PORT: String(server.proxyPort),
    E2E_PROXY_WEB_PORT: String(server.port),
    E2E_PROXY_API_PORT: String(FIXTURE_API_PORT),
  },
  reuseExistingServer: false,
  timeout: 30_000,
});

// (Playwright는 frontend/에서 실행되므로 상대 경로는 frontend/ 기준이다.)
// components 테스트가 하나도 없으면 서버를 띄우지 않는다(빌드 시간 낭비 방지, 0건이어도 실패하지 않게).
function hasComponentsTests(): boolean {
  const dir = path.resolve(COMPONENTS_TEST_DIR);
  if (!fs.existsSync(dir)) return false;
  return fs.readdirSync(dir, { recursive: true }).some((file) => String(file).endsWith('.spec.ts'));
}

// 시각 회귀 허용 오차 초기값. 같은 컨테이너 이미지라 렌더 결과가 거의 같으므로 작게 잡는다.
// - threshold 0: 픽셀 색 차이 판정(YIQ). 같은 컨테이너에서는 3회 반복(24장)해도 흔들림이 없었고(M1-05 ②), 0.1에서는
//   토큰 색을 4단계(#E8E8EA→#E4E4E8)만 바꿔도 통과해 버려 0으로 내렸다. 0에서는 같은 변경이 12장에서 검출된다.
// - maxDiffPixels 15: 로컬 amd64 에뮬레이션(Apple Silicon)과 CI 네이티브 amd64의 안티앨리어싱 차이가 최대 12픽셀
//   관측되어(CI run 45028268322, home 1024 dark, 테마 토글 트랙 가장자리, 채널 차이 1~4) 여유를 둬 15로 잡았다.
//   시험용 변경(색 4단계, 간격 4px)은 이보다 훨씬 많은 픽셀을 바꾸므로 검출된다(M1-05 CI 수정 2). 비율(maxDiffPixelRatio)은 전체 페이지(수백만 픽셀)에서
//   수천 픽셀을 눈감아 4px 간격 변경을 놓칠 수 있어 쓰지 않는다. 같은 컨테이너·고정 폰트라 결과가 같다는 전제이며,
//   흔들림이 확인되면 test-engineer가 작은 절대값으로 올린다.
// 값은 test-engineer가 반복 실행·시험용 변경으로 검증해 조정한다(M1-05 규약 7).
const VISUAL_EXPECT = {
  // animations: 전환·애니메이션을 끝 상태로 고정해 캡처 시점에 따른 흔들림을 없앤다.
  // caret: 입력창 깜빡이는 캐럿이 찍히지 않게 한다. scale css: 장치 배율과 무관하게 CSS 픽셀 크기로 저장한다.
  animations: 'disabled',
  caret: 'hide',
  scale: 'css',
  threshold: 0,
  maxDiffPixels: 15,
} as const;

// 시각 회귀 전용 Chromium 실행 플래그(M2-VR, Issue #62). 같은 이미지·같은 digest인데 CI 러너 CPU가 달라지면
// 글자 가장자리(안티앨리어싱)가 어긋난 것이 원인으로 추정되어, CPU·GPU·시스템 설정에 따른 렌더링 분기를 없앤다.
// visual 프로젝트에만 적용하며 일반 E2E(prod·components)에는 주지 않는다.
// 출처는 Chromium 소스(main 브랜치)다. "확인된 동작"은 소스 주석 내용이고, "추정"은 이번 문제에 대한 우리의 가설이다.
// - --disable-skia-runtime-opts: content/public/common/content_switches.cc의 kDisableSkiaRuntimeOpts.
//   확인된 동작: 소스 주석은 "Do not use runtime-detected high-end CPU optimizations in Skia. This is useful for
//   forcing a baseline code path for e.g. web tests."이다. 즉 CPU 기능 감지에 따른 최적화 경로를 끄고 기본 경로로 고정한다.
//   추정: CPU 모델마다 경로가 달라 글자 가장자리 픽셀이 1~2단계 어긋났다.
// - --disable-gpu: 같은 파일의 kDisableGpu. 확인된 동작: GPU 하드웨어 가속을 끈다.
//   추정: 러너의 GPU·드라이버 유무에 따른 래스터화 차이를 막는다.
// - --force-color-profile=srgb: ui/display/display_switches.cc의 kForceDisplayColorProfile. 확인된 동작: 허용 값에 srgb가 있고
//   디스플레이 색 프로필을 지정한 값으로 강제한다. 추정: 러너별 색 변환 차이를 막는다.
// --font-render-hinting은 소스에서 정의 위치를 찾지 못해 넣지 않는다.
const VISUAL_CHROMIUM_ARGS = [
  '--disable-skia-runtime-opts',
  '--disable-gpu',
  '--force-color-profile=srgb',
];

const visualProjects = [
  {
    name: 'visual',
    testDir: VISUAL_TEST_DIR,
    // 기준 이미지는 Linux 하나뿐이라 파일 이름에 플랫폼·프로젝트 접미사를 붙이지 않는다.
    snapshotPathTemplate: `${VISUAL_TEST_DIR}/__screenshots__/{testFilePath}/{arg}{ext}`,
    expect: { toHaveScreenshot: VISUAL_EXPECT },
    use: {
      ...devices['Desktop Chrome'],
      baseURL: originOf(COMPONENTS_SERVER),
      launchOptions: { args: VISUAL_CHROMIUM_ARGS },
    },
  },
];

const designReviewProjects = [
  {
    name: 'design-review',
    testDir: DESIGN_REVIEW_TEST_DIR,
    use: { ...devices['Desktop Chrome'], baseURL: originOf(COMPONENTS_SERVER) },
  },
];

const defaultProjects = [
  {
    name: 'prod',
    testDir: './e2e',
    testIgnore: ['components/**', 'visual/**', 'design-review/**', 'fullstack/**'],
    use: { ...devices['Desktop Chrome'], baseURL: originOf(PROD_SERVER) },
  },
  {
    name: 'components',
    testDir: COMPONENTS_TEST_DIR,
    use: { ...devices['Desktop Chrome'], baseURL: originOf(COMPONENTS_SERVER) },
  },
];

const fullstackProjects = [
  {
    name: 'fullstack',
    testDir: FULLSTACK_TEST_DIR,
    // 직렬 실행: 테스트가 DB 하나를 공유해, 병렬이면 한 테스트의 reset이 다른 테스트의 세션·데이터를 지운다.
    fullyParallel: false,
    use: { ...devices['Desktop Chrome'], baseURL: `http://localhost:${FULLSTACK_PROXY_PORT}` },
  },
];

// DB 접속 주소는 환경변수로만 받는다. 없으면 서버를 띄우다 엉뚱하게 실패하지 않게 바로 멈춘다.
function requireFullstackDatabaseUrl(): string {
  const value = process.env.TEST_DATABASE_URL;
  if (value) return value;
  throw new Error(
    'TEST_DATABASE_URL이 필요하다. pnpm test:e2e:fullstack(scripts/e2e/fullstack.sh)으로 실행한다 (테스트 DB를 초기화하고 주소를 넘긴다)',
  );
}

// 백엔드 env(backend/src/config/env.validation.ts)의 모든 변수를 셸 값으로 명시한다. 셸 값이 .env보다 우선하므로 개발자 .env의 실제 값이 실행에 쓰이지 않는다.
// 변수가 추가되면 이 목록도 함께 늘린다(없으면 .env 값이 새어 들어온다).
function fullstackBackendEnv(): Record<string, string> {
  return {
    NODE_ENV: 'test',
    // backend/.env를 열지 않고 셸 값만 쓴다(개요 §6, env.source.ts).
    JBLOG_SKIP_ENV_FILE: '1',
    API_PORT: String(FULLSTACK_API_PORT),
    DATABASE_URL: requireFullstackDatabaseUrl(),
    INTERNAL_API_KEY: FULLSTACK_INTERNAL_KEY,
    JWT_ACCESS_SECRET: FULLSTACK_DUMMY_JWT_ACCESS,
    JWT_REFRESH_SECRET: FULLSTACK_DUMMY_JWT_REFRESH,
    GITHUB_CLIENT_ID: FULLSTACK_GITHUB_DUMMY,
    GITHUB_CLIENT_SECRET: FULLSTACK_GITHUB_DUMMY,
    GITHUB_CALLBACK_URL: `http://localhost:${FULLSTACK_PROXY_PORT}/api/auth/github/callback`,
    ADMIN_GITHUB_ID: '1',
    // 캐시 갱신 요청은 프론트 서버로 곧바로 보낸다(프록시는 /internal/*을 막는다).
    WEB_REVALIDATE_URL: `http://127.0.0.1:${FULLSTACK_WEB_PORT}/internal/revalidate`,
    REVALIDATE_SECRET: FULLSTACK_REVALIDATE_SHARED,
    // M3-08: 업로드 저장 폴더는 실행마다 새 임시 폴더(저장소 밖)를 쓴다. 공개 경로는 백엔드가 직접 서빙한다.
    UPLOAD_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'jblog-e2e-uploads-')),
    PUBLIC_UPLOAD_BASE_URL: '/uploads',
  };
}

// 서버 순서: 백엔드 → 프론트(빌드 중에도 API가 응답) → 프록시. 백엔드는 미리 빌드된 dist를 쓴다(scripts/e2e/fullstack.sh).
function fullstackWebServers() {
  const backend = {
    // 초기화 500처럼 가끔 나는 실패의 원인을 나중에 볼 수 있게 서버 로그를 파일로 남긴다(CI는 실패 시 test-results를 보관한다).
    command: `mkdir -p ${path.dirname(FULLSTACK_BACKEND_LOG)} && node ../backend/dist/main.js > ${FULLSTACK_BACKEND_LOG} 2>&1`,
    // 헬스 엔드포인트가 아니라 404여도 "응답한다"만 확인하면 되므로 상태 코드를 가리지 않는 포트 확인을 쓴다.
    port: FULLSTACK_API_PORT,
    env: fullstackBackendEnv(),
    reuseExistingServer: false,
    timeout: 60_000,
  };
  const web = {
    command: standaloneServerCommand(FULLSTACK_SERVER),
    url: `http://localhost:${FULLSTACK_WEB_PORT}`,
    // 프론트 env(env.schema.ts·env.public-schema.ts)의 모든 변수(API_INTERNAL_URL·INTERNAL_API_KEY·NEXT_PUBLIC_SITE_URL)를 envOf와 아래에서 명시한다.
    env: {
      ...envOf(FULLSTACK_SERVER),
      API_INTERNAL_URL: `http://127.0.0.1:${FULLSTACK_API_PORT}`,
      INTERNAL_API_KEY: FULLSTACK_INTERNAL_KEY,
      REVALIDATE_SECRET: FULLSTACK_REVALIDATE_SHARED,
      JWT_ACCESS_SECRET: FULLSTACK_DUMMY_JWT_ACCESS,
    },
    reuseExistingServer: false,
    timeout: 180_000,
  };
  const proxy = {
    command: 'node ../scripts/e2e/proxy.mjs',
    url: `http://localhost:${FULLSTACK_PROXY_PORT}/__proxy/health`,
    env: {
      E2E_PROXY_PORT: String(FULLSTACK_PROXY_PORT),
      E2E_PROXY_WEB_PORT: String(FULLSTACK_WEB_PORT),
      E2E_PROXY_API_PORT: String(FULLSTACK_API_PORT),
    },
    reuseExistingServer: false,
    timeout: 30_000,
  };
  return [backend, web, proxy];
}

function selectProjects() {
  if (FULLSTACK_MODE) return fullstackProjects;
  if (VISUAL_MODE) return visualProjects;
  if (DESIGN_REVIEW_MODE) return designReviewProjects;
  return defaultProjects;
}

function selectWebServers() {
  if (FULLSTACK_MODE) return fullstackWebServers();
  if (VISUAL_MODE || DESIGN_REVIEW_MODE) {
    return [fixtureApiServer, webServerOf(COMPONENTS_SERVER), proxyOf(COMPONENTS_SERVER)];
  }
  return [
    fixtureApiServer,
    webServerOf(PROD_SERVER),
    proxyOf(PROD_SERVER),
    ...(hasComponentsTests() ? [webServerOf(COMPONENTS_SERVER), proxyOf(COMPONENTS_SERVER)] : []),
  ];
}

export default defineConfig({
  fullyParallel: true,
  // fullstack 실행(JBLOG_FULLSTACK=1)에서는 이 프로젝트만 돌므로 worker 1개로 파일 간에도 직렬로 한다. 다른 모드는 기본 병렬 유지.
  ...(FULLSTACK_MODE && { workers: 1 }),
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: { trace: 'on-first-retry' },
  projects: selectProjects(),
  // 풀스택의 복사본은 scripts/e2e/fullstack.sh가 지운다.
  ...(!FULLSTACK_MODE && { globalTeardown: './e2e/fixtures/clean-builds.ts' }),
  webServer: selectWebServers(),
});
