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
