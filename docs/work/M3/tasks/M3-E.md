# M3-E 풀스택 E2E 실행 환경: Postgres + 백엔드(test) + 프론트 (Issue #102)

- 마일스톤: M3 · 이슈: #102 · 브랜치: `chore/M3-E-fullstack-e2e` (`dev` `9d5fdd0`에서 생성)
- 실행 방식: 서브에이전트 조합 — backend-dev(테스트 전용 지원 API) → devops-engineer(Playwright 프로젝트·실행 스크립트·CI) → test-engineer(환경 스모크 테스트·헬퍼, 독립 검증)
- 참여 역할: backend-dev, devops-engineer, test-engineer
- 선택 이유: M3 완료 기준 ①~③(관리자 동작 → outbox → `/internal/revalidate` → 공개 페이지)을 자동 검증할 실행 환경이 필요하다(M3 계획 G1 결정 3). 기존 픽스처 E2E·시각 회귀는 그대로 둔다
- 난도·모델: 보통 → Sonnet
- 참조: M3 계획 §2 M3-E 행·§5(시드·테스트 데이터)·G1 결정 3, 프론트 §10(테스트 전략 "편집/캐시" 시나리오), 협업 §4.3-a(테스트 환경 책임), 기존 `frontend/playwright.config.ts`·`scripts/e2e/proxy.mjs`·`.github/workflows/ci.yml`, M3-02 `TestAuthModule`(조건부 import 방식), M3-04 `RevalidateWorker`·`ScheduledPublishJob`(`runOnce`)
- 쓰기 범위
  - backend-dev: `backend/src/**`(spec 제외)
  - devops-engineer: `frontend/playwright.config.*`, `scripts/**`, `.github/**`, `package.json`(루트·명령 추가), `frontend/package.json`(명령만), `pnpm-lock.yaml`
  - test-engineer: `frontend/e2e/**`, `backend/test/**`(`support/**`·`setup*.ts` 제외), `backend/src/**/*.spec.ts`
- 하지 말 것: 기존 Playwright 프로젝트(prod·components·visual·design-review)의 동작·포트 변경, CI 필수 검사 이름 변경, 개발자 로컬 DB(5432)·서버(3000·4000·4100) 사용, 실제 값이 든 `.env*` 읽기, Docker 볼륨 삭제 명령, `pkill` 패턴

## 동작 규약 (오케스트레이터 확정)

| # | 항목 | 규약 |
|---|---|---|
| 1 | 테스트 전용 지원 API | `TestSupportModule`(`NODE_ENV=test`에서만 조건부 import, M3-02 `TestAuthModule`과 같은 방식, `@Public`). `POST /api/test-support/reset`: 모든 콘텐츠·인증·outbox 테이블을 비우고 최소 시드(카테고리 2개, 발행 글 2개, 초안 1개 — 픽스처 슬러그는 `fs-` 접두사)를 넣는다 → 204. `POST /api/test-support/jobs/run`: `ScheduledPublishJob.runOnce()` → `RevalidateWorker.runOnce()`를 차례로 부르고 `{ scheduled, processed }`를 돌려준다(이벤트 처리 완료를 테스트가 결정적으로 기다리게). 운영·개발에서는 라우트가 없다(404) |
| 2 | Playwright 프로젝트 | 새 프로젝트 `fullstack`(테스트 폴더 `frontend/e2e/fullstack/`). 기본 `pnpm test:e2e`에는 **포함하지 않는다** — 새 명령 `pnpm test:e2e:fullstack`으로만 돈다(DB가 필요해서). webServer: 백엔드(빌드된 `dist`, `NODE_ENV=test`, 전용 포트), 프론트 standalone(`API_INTERNAL_URL`=백엔드, 전용 포트), 프록시(`scripts/e2e/proxy.mjs` 재사용 — `/api/*`·`/uploads/*`는 백엔드). 포트는 기존(3100·3101·3200·3201·4100)과 겹치지 않게 |
| 3 | DB | 접속 주소는 환경변수 `JBLOG_FULLSTACK_DATABASE_URL`로만 받는다(없으면 명확한 오류로 멈춤). 로컬: 실행 스크립트가 일회용 Postgres 컨테이너(`postgres:17.12`, 전용 포트·이름, 볼륨 없이, 끝나면 `docker rm -f`)를 띄우고 마이그레이션을 적용한 뒤 Playwright를 부른다. CI: `e2e` 잡에 Postgres 서비스 컨테이너를 붙이고 같은 명령을 부른다 |
| 4 | 백엔드 env | 테스트용 더미(32자 이상 비밀, 더미 GitHub 값, `ADMIN_GITHUB_ID`)는 설정 파일에 상수로 둔다(기존 E2E 더미 방식). `WEB_REVALIDATE_URL`은 프론트 서버의 `/internal/revalidate`(수신은 M3-09 — 이 작업에서는 404여도 된다), `REVALIDATE_SECRET`은 프론트와 같은 더미 |
| 5 | CI | `e2e` 잡 안에 단계 추가(잡 이름·필수 검사 8개 유지): Postgres 서비스, `pnpm test:e2e:fullstack`. 실패 시 보고서 보관. 소요 시간을 인계 노트에 기록 |
| 6 | 스모크 테스트 | `frontend/e2e/fullstack/`에 환경 확인용 최소 테스트: reset 후 공개 `/blog`에 시드 글이 보임, `POST /api/test-auth/session` 쿠키로 `GET /api/auth/me` 200(프록시 경유), `jobs/run` 응답 형태. 완료 기준 시나리오(편집·발행·캐시)는 M3-13에서 쓴다 |
| 7 | 문서 | `infra/README.md` 또는 관련 문서에 로컬 실행 방법(`pnpm test:e2e:fullstack`, Docker 필요)을 한 단락. 협업·기획 문서 본문은 바꾸지 않는다 |

## 테스트 대상 인터페이스

| 진입점 | 동작 |
|---|---|
| `POST /api/test-support/reset` | 규약 1 — 204, 이후 공개 API가 시드 글만 반환 |
| `POST /api/test-support/jobs/run` | 규약 1 — `{ scheduled: number, processed: number }` |
| `pnpm test:e2e:fullstack` | 규약 2·3 — 로컬(Docker)·CI 모두 |

## 필수 검증

- [ ] backend: 지원 API가 test에서만 존재(production·development 404, 조건부 import), reset·jobs/run 동작 통합 테스트
- [ ] `pnpm test:e2e:fullstack` 로컬 통과(일회용 DB 컨테이너가 끝나면 제거됨 — `docker ps -a`에 남지 않음, 볼륨 생성 없음)
- [ ] 기존 `pnpm test:e2e`·`pnpm test:visual`·`pnpm verify`·통합 테스트 불변
- [ ] CI `e2e` 잡에서 fullstack 단계 통과, 필수 검사 8개 이름 그대로(오케스트레이터 확인)

## 인계 노트

### ① 테스트 전용 지원 API (backend-dev)

- 변경 요약
  - `backend/src/modules/test-support/` 신규: `test-support.module.ts`, `.controller.ts`(`@ApiExcludeController`, `@Public`), `.service.ts`, `.seed.ts`(시드 상수 한 파일)
  - `app.module.ts`: `testOnlyImports`가 NODE_ENV=test일 때만 `TestSupportModule`을 `TestAuthModule`과 같은 조건부 require로 불러온다(운영·개발은 라우트 404)
  - `revalidate.module.ts`: `RevalidateJobs`를 export하고 동적 모듈을 `global: true`로 둠(옵션이 다른 두 번째 인스턴스를 만들지 않고 앱의 작업자·예약 발행 작업을 그대로 주입받기 위함)
- 라우트
  - `POST /api/test-support/reset` → 204. `pg_tables`에서 `_prisma_migrations`를 뺀 모든 테이블을 `TRUNCATE ... RESTART IDENTITY CASCADE` 한 문장으로 비우고 같은 트랜잭션에서 시드 투입
  - `POST /api/test-support/jobs/run` → 200 `{ scheduled, processed }` (`ScheduledPublishJob.runOnce()` → `RevalidateWorker.runOnce()`)
- 시드: 카테고리 `fs-dev`(FS 개발)·`fs-life`(FS 일상), 발행 글 `fs-published-first`(2일 전, fs-dev)·`fs-published-second`(1일 전, fs-life), 초안 `fs-draft`(DRAFT, publishedAt 없음, fs-dev). 모든 글에 `isCurrent=true` PostSlug 행. reset은 User·세션 테이블도 비우므로 reset 후 `test-auth/session`으로 세션을 다시 받아야 한다
- 검사: backend test 96, test:e2e 486, test:integration 456 통과, `contract:check` diff 없음, `pnpm verify` 통과. 새 동작 테스트는 test-engineer 몫(임시 통합 스펙으로 reset 2회 연속 204·`/api/posts`에 시드 글 노출·jobs/run 200 `{0,0}`·PostSlug 3행을 확인한 뒤 삭제)
- 필수 검증 상태: 통합 테스트(production·development 404 포함)는 보류(test-engineer), 나머지 항목은 이 단계 범위 밖

### ② Playwright·스크립트·CI (devops-engineer)

- 변경 파일: `frontend/playwright.config.ts`(fullstack 프로젝트·서버 3종, `JBLOG_FULLSTACK=1`일 때만 켬, prod 프로젝트 `testIgnore`에 `fullstack/**` 추가), `scripts/e2e/fullstack.sh`(신규), 루트 `package.json`(`test:e2e:fullstack`), `.github/workflows/ci.yml`(`e2e` 잡에 Postgres 서비스·풀스택 단계·실패 시 보고서 보관), `infra/README.md` §7
- 포트: 백엔드 4200, 프론트 3300, 프록시 3400(브라우저 baseURL), 일회용 DB 호스트 55432(컨테이너 `jblog-fullstack-e2e-db`). 기존 3100·3101·3200·3201·4100 불변
- 동작: 서버 순서 백엔드(dist, NODE_ENV=test) → 프론트(standalone, `API_INTERNAL_URL`=백엔드) → 프록시. `WEB_REVALIDATE_URL`은 프론트 3300의 `/internal/revalidate`를 직접 가리킨다(프록시는 `/internal/*`을 막음). 프론트 빌드는 백엔드가 뜬 뒤 실행되므로 빌드 시점 prerender가 빈 DB를 볼 수 있다 - 시드 데이터 가시성은 테스트가 reset 후 확인한다
- `JBLOG_FULLSTACK_DATABASE_URL`이 없으면 설정 단계에서 명확한 오류. 스크립트는 값이 없을 때만 컨테이너를 띄우고(`--rm`, `--tmpfs /var/lib/postgresql/data`, 볼륨 없음) trap으로 이름 지정 `docker rm -f`만 수행. 항상 백엔드 빌드·`prisma migrate deploy` 후 `playwright test --project=fullstack`(추가 인자 전달)
- 실행 시간: 임시 스펙 1건 기준 약 12초(캐시된 빌드). CI 소요 시간은 첫 실행 후 기록 필요
- 확인: 임시 스펙(reset 204·jobs/run `{0,0}`·/blog 200)으로 로컬 통과(삭제함), 실패 종료·SIGINT 중단 후에도 `docker ps -a`·`docker volume ls` 전후 동일, 포트 잔류 프로세스 없음. `pnpm test:e2e` 825건 통과, `pnpm verify` 통과. `frontend/e2e/fullstack/`는 비어 있음(test-engineer가 스모크 작성). 테스트가 0건이면 `--pass-with-no-tests`로 서버를 띄우지 않고 통과한다
- 직렬 실행: fullstack은 DB 하나를 공유하므로 프로젝트 `fullyParallel: false` + 실행 시 `workers: 1`(다른 프로젝트 병렬성 불변)

### ③ 스모크·독립 검증 (test-engineer)

- 추가 파일
  - `backend/test/test-support.int-spec.ts`(16건, 통합): reset 204·`/api/posts`에 `fs-` 발행 글만(초안 제외)·카테고리 2·글 3·현재 PostSlug 3행·reset 2회 연속·기존 데이터 제거·세션(RefreshToken·User) 제거 후 me 401·outbox(RevalidateEvent)·JobState 제거·`_prisma_migrations` 보존·jobs/run 응답 형태·이벤트 1건 → 가짜 전송으로 processed 1(재호출 0)·OpenAPI에 경로 없음·production·development에서 두 라우트 404·`test-support.module` 정적 import 없음(소스 스캔)
  - `frontend/e2e/fullstack/helpers.ts`(M3-13 재사용: `resetFullstackData`·`runBackendJobs`·`loginAsTestAdmin`·`SEED`·`CSRF_HEADERS`), `environment.spec.ts`(5건): reset 후 `/blog`에 시드 글 2개 보임·초안 안 보임, test-auth 쿠키로 프록시 경유 `/api/auth/me` 200, 세션 없으면 401, reset 후 이전 세션 401, jobs/run 응답 형태
- 필수 검증 상태
  - 지원 API 통합 테스트(production·development 404 포함): 완료
  - `pnpm test:e2e:fullstack`: 완료 (2회 연속 5건 통과, 약 4초). 전후 `docker ps -a`·`docker volume ls` 동일
  - 기존 불변: `pnpm test:e2e` 825건 통과, `pnpm test:integration` 472건(기존 456 + 신규 16) 통과, `pnpm verify` 통과(오류 출력 없음)
  - CI e2e 잡 fullstack 단계·필수 검사 8개 이름: 보류(오케스트레이터 확인)
- 발견한 문제
  - 환경 문제(DevOps): 프로젝트가 `fullyParallel: true`라 모든 테스트가 DB 하나를 공유하면서 병렬로 돈다. reset이 다른 테스트의 세션·데이터를 지워 처음엔 `/api/auth/me` 401로 간헐 실패했다. 지금은 스펙 파일 안에서 `test.describe.configure({ mode: 'serial' })`로 피했지만, M3-13에서 파일이 여럿이 되면 fullstack 프로젝트에 `workers: 1`(또는 `fullyParallel: false`)이 필요하다. 설정은 DevOps 소유라 바꾸지 않았다
  - 참고: 인증 쿠키가 `Secure`라 Playwright `page.context().request`로는 http에서 쿠키가 전달되지 않았다(독립 `request` 픽스처는 정상). M3-13에서 브라우저 페이지에 세션이 필요하면 쿠키를 `context.addCookies`로 직접 넣는 방식이 필요할 수 있다

### 오케스트레이터 메모 (③ 뒤)

- ③ 발견 1(공유 DB 병렬 실행): devops가 fullstack 프로젝트만 직렬(`fullyParallel: false`, fullstack 모드 workers 1)로 바꿨다(`5aaa419`)
- ③ 발견 2(인증 쿠키 `Secure` — http 환경의 `page.context().request`에는 쿠키가 전달되지 않음): M3-10·M3-13 지시서에 넣는다(브라우저 세션이 필요하면 `context.addCookies` 등)

### Codex r1 대응 (devops-engineer)

- 지적 1(반박 + 보강): 백엔드 `env.validation.ts`의 13개 변수 전부와 프론트 `API_INTERNAL_URL`·`INTERNAL_API_KEY`·`NEXT_PUBLIC_SITE_URL`을 `playwright.config.ts`가 셸 값으로 명시한다. 백엔드 빌드·`prisma migrate deploy`에는 스크립트가 `DATABASE_URL`을 export해 `backend/.env`의 개발 DB 값이 쓰이지 않게 했다. 실행 로그에 접속 주소·더미 값이 없음을 확인했다(grep 0건). 새 변수가 생기면 config 목록도 함께 늘려야 한다(주석으로 명시)
- 지적 2(수정): 같은 이름 컨테이너가 있으면 지우지 않고 오류로 종료, `docker run -d`가 돌려준 컨테이너 ID를 저장해 trap은 그 ID만 `docker rm -f`(생성 전엔 정리 없음)
- 확인: 정상·테스트 실패·SIGINT 세 경우 컨테이너·볼륨 전후 동일. 이름 충돌 시 기존 더미 컨테이너가 남고 exit 1(이후 이름으로 제거). `pnpm test:e2e:fullstack` 5건, `pnpm test:e2e` 825건, `pnpm verify` 종료 코드 0


### Codex r2 대응 ① (backend-dev)

- 변경: `backend/src/config/env.source.ts`의 `readProcessEnv()`가 셸에 `JBLOG_SKIP_ENV_FILE=1`이면 `backend/.env`를 열지 않고 셸 값만 쓴다(값이 정확히 `1`일 때만). `backend/prisma.config.ts`가 같은 `readProcessEnv()`를 호출하므로 빌드·마이그레이션에도 함께 적용된다(코드 확인).
- 남은 일: 스위치 단위 테스트(파일 열기 0건)는 test-engineer가 `env.source.spec.ts` 방식으로 추가.
- 검사: backend test·test:e2e·test:integration·verify 결과는 커밋 메시지 기준 통과(아래 보고 참조).

### Codex r2 대응 ② (devops-engineer)

- 백엔드: 풀스택 경로에 `JBLOG_SKIP_ENV_FILE=1` 적용 - `fullstack.sh`가 export(백엔드 빌드·`prisma migrate deploy`), `playwright.config.ts`의 백엔드 webServer env에 `JBLOG_SKIP_ENV_FILE: '1'`
- 프론트: Next에는 `.env*` 로딩을 끄는 공식 스위치가 없어, `scripts/e2e/isolated-frontend.sh prepare`가 `.env`·`.env.*`를 뺀 복사본 `.fullstack-frontend/`(저장소 루트 바로 아래, frontend/와 같은 깊이, `.gitignore`)를 만들고 거기서 빌드·실행한다. 개발자 파일은 건드리지 않는다(tar `--exclude`는 이름으로 거르며 파일을 열지 않음). 같은 깊이라 추적 루트(`..`)·`../tsconfig.base.json`·루트 node_modules가 그대로 맞고, `node_modules`는 frontend/의 심볼릭 링크를 링크한다. 복사본은 `fullstack.sh` 종료 trap이 지운다. 빌드는 `node node_modules/next/dist/bin/next build`로 직접 실행한다(주의: 워크스페이스 밖 폴더에서 `pnpm exec`을 쓰면 pnpm이 설치를 시도해 링크된 node_modules를 건드린다 - 한 번 겪어 `pnpm install --frozen-lockfile`로 복구했고 변경 없음)
- 검증 제안(test-engineer): 저장소를 임시 폴더로 복사(`node_modules`는 링크, `.git` 제외)하고 가짜 `backend/.env`·`frontend/.env`에 일부러 틀린 값(예: `DATABASE_URL`을 닫힌 포트, `API_INTERNAL_URL`·`NEXT_PUBLIC_SITE_URL`을 잘못된 값, 빌드 결과에 찍힐 표식 문자열)을 넣은 뒤 `pnpm test:e2e:fullstack`가 통과하고 빌드 산출물(`.fullstack-frontend/.next`)에 표식 문자열이 없는지 확인. 복사본에 `.env*`가 없음은 `ls -a .fullstack-frontend`로 직접 확인 가능(0건 확인함). 실제 개발자 `.env`는 열지 않는다
- 확인: `pnpm test:e2e:fullstack` 5건 통과·컨테이너/볼륨 전후 동일·`.fullstack-frontend` 정리됨


### Codex r2 대응 ③ (test-engineer)

- 스위치 단위 테스트: `backend/src/config/env.source.spec.ts`에 `readProcessEnv` 4묶음 추가(파일 읽기 함수 `readFileSync`를 spy로 세어 `.env`를 여는지 확인). `JBLOG_SKIP_ENV_FILE=1`이면 열기 0건, `0`·`true`·빈 값·` 1`·`11`·스위치 없음이면 기존대로 1건. backend 단위 103건 통과
- 격리 검증(일회성 스크립트, 임시 폴더는 끝나고 삭제): 저장소를 `.git`·`.env*`·`node_modules`·빌드 산출물 없이 임시 폴더로 복사(실제 개발자 `.env`는 복사·열기 안 함), 임시 폴더에서 자체 `pnpm install --frozen-lockfile --offline`, 가짜 `backend/.env`·`frontend/.env`에 표식 `ZZ_LEAK_MARKER_9431`을 DATABASE_URL(닫힌 포트)·INTERNAL_API_KEY·API_INTERNAL_URL·NEXT_PUBLIC_SITE_URL에 넣고 `pnpm test:e2e:fullstack` 실행 → 5건 통과. 로그에 표식 0건, `.fullstack-frontend/`에 `.env*` 0건, `.fullstack-frontend/.next`(정리 단계를 임시 복사본에서만 끄고 확인)에 표식 0건. 컨테이너·볼륨 전후 동일
- 반복 자동화 제안: 위 절차를 `scripts/`의 검증 스크립트(복사 → 가짜 .env → 실행 → 표식 grep)로 만들면 회귀 방지가 된다. 필요하면 DevOps가 만들고 CI 대상에 넣을지 오케스트레이터가 판단한다(지금은 만들지 않음)
- 최종 검사(head 기준): `pnpm test:e2e:fullstack` 5건, `pnpm test:e2e` 825건, `pnpm verify` 통과, `pnpm test:integration` 472건 통과. 컨테이너·볼륨 전후 동일
- 사고 기록(주의): 검증 중 임시 복사본의 `node_modules`를 실제 저장소 `node_modules`에 심볼릭 링크로 걸고 `pnpm`을 돌리자, pnpm이 링크를 따라가 실제 저장소의 `node_modules` 링크(워크스페이스 링크와 `.pnpm/node_modules` 숨김 링크)를 임시 폴더 쪽으로 다시 썼다. 임시 폴더를 지운 뒤 타입 검사가 깨졌다(ThemeProvider). `pnpm install --frozen-lockfile --offline --force`와 임시 폴더를 가리키는 `.pnpm/node_modules` 링크 삭제로 복구했고 위 최종 검사로 확인했다. 소스·락 파일은 변경 없음. 교훈: 격리 검증은 `node_modules`를 링크하지 말고 임시 폴더에서 `--offline` 설치한다(devops 노트의 같은 주의와 일치)

### Codex r3 대응 (devops-engineer)

- 지적 1(수정): `fullstack.sh`가 시작 때 배타 잠금 `.fullstack-lock/`(원자적 `mkdir`, `.gitignore`)을 먼저 얻고, 얻은 실행만 trap을 등록해 `.fullstack-frontend/`·컨테이너를 만들고 정리한다(정리 마지막에 잠금 해제). 잠금에는 소유 PID를 적으며, 이미 있으면 PID가 죽었을 때만 회수하고 살아 있으면(또는 PID 파일이 아직 없으면) 오류로 종료한다. 거부된 실행은 trap이 없어 기존 폴더·컨테이너·잠금을 건드리지 않는다. 컨테이너 이름 충돌도 잠금 뒤 단계라 같은 규칙이다
- 확인: 첫 실행 빌드 중 두 번째 실행 → 두 번째 exit 1(오류 메시지), 그동안 `.fullstack-frontend`·잠금 유지, 첫 실행 5건 통과. 죽은 PID 잠금은 회수되어 통과. 정상·테스트 실패·SIGINT 후 잠금·폴더·컨테이너·볼륨 전후 동일
- 지적 2(`backend/.env.example`)는 이 역할의 쓰기 범위에서 막혀 개발자 반영 대상(오케스트레이터 응답대로)

### Codex r4 대응 (devops-engineer)

- 지적(수정): `reclaim_stale_lock`은 PID 확인과 삭제가 분리돼, 죽은 PID 잠금이 남은 채 두 실행이 동시에 시작하면 둘 다 잠금을 지우고 진입할 수 있었다. 개발자 승인(4회째)으로 자동 회수를 없앴다
- 변경: `scripts/e2e/fullstack.sh`의 `reclaim_stale_lock` 삭제. `mkdir` 실패 시 잠금을 지우지 않고 바로 `fail`(잠금 경로, 소유 PID는 읽기만, "PID가 실행 중이 아니면 `rm -rf .fullstack-lock` 후 다시 실행" 안내). 잠금 주석 갱신. `infra/README.md` §7에 잠금 처리 방법 한 문장 추가. (r3 절의 "죽은 PID는 회수"는 당시 기록이며 r4에서 제거됨)
