# jblog

## 소개

jblog는 개인 기술 블로그 사이트다.

![jblog Home 화면 (합성 데이터, Light 테마)](docs/assets/readme-home.png)

<sub>Home 화면. 로컬에서 시드 데이터(샘플 글 13개)로 띄워 찍었다.</sub>

## 구현된 기능

기능이 추가되면 이 목록을 고친다. 기준은 `dev` 브랜치다.

공개 블로그

- 글 목록: 카테고리 칩, 태그 필터, 더 보기(`?page=`와 동기화), Featured 글 상단 카드
- 글 상세: 목차(넓은 화면에서 고정), 코드 하이라이트(Shiki, Light/Dark 각각), 콜아웃, 이미지 폭·정렬, 갤러리, 이전·다음·관련 글
- 검색: PostgreSQL `pg_trgm`으로 한글 부분 일치, 제목 일치를 먼저 보여 줌
- 바뀐 slug는 새 주소로 301, 한 번 쓴 slug는 다시 쓰지 않음
- RSS(`/feed.xml`), 사이트맵, JSON-LD
- Light/Dark 테마
- 본문 복사·우클릭·인쇄 차단. 코드 블록은 복사 버튼으로만 복사

관리자

- GitHub OAuth 로그인, 허용된 GitHub 계정 하나만 통과. JWT(httpOnly 쿠키)와 refresh 토큰 회전, 재사용 감지
- Markdown 에디터(CodeMirror 6): 편집·분할·미리보기, 자동 저장. 미리보기는 공개 페이지와 같은 렌더러를 쓴다
- 발행한 글을 고치면 작업본에 저장되고, "수정사항 발행"을 눌러야 공개 페이지가 바뀐다
- 모든 저장에 버전 검사. 다른 탭에서 먼저 저장했으면 차이를 보여 주고 고르게 한다
- 예약 발행, 비공개 전환, 삭제
- 이미지(WebP 변환, EXIF 제거)·PDF 업로드, 사용처 추적, 쓰이는 파일은 삭제 거부
- 카테고리 관리(순서, 활성·비활성, 삭제할 때 글 처리 방법 선택)
- 상단 메뉴 켜고 끄기(아직 없는 Projects·About·Contact를 숨기는 데 쓴다)

캐시 갱신

- 공개 상태가 바뀌면 같은 트랜잭션에 갱신 이벤트를 기록하고(outbox), 작업자가 프론트엔드 캐시를 지운다. 실패하면 재시도하고 관리자 화면에 배너로 알린다

## 기술 스택

<p>
  <img src="https://skillicons.dev/icons?i=ts,nodejs,nextjs,react,tailwind,nestjs,prisma,postgres,docker,githubactions,kubernetes,pnpm,vitest,jest" alt="TypeScript, Node.js, Next.js, React, Tailwind CSS, NestJS, Prisma, PostgreSQL, Docker, GitHub Actions, Kubernetes, pnpm, Vitest, Jest" />
</p>

| 영역 | 사용한 것 |
|---|---|
| 언어·런타임 | TypeScript 6, Node.js 24 |
| 모노레포 | pnpm 12 workspace, Turborepo |
| 프론트엔드 | Next.js 16 (App Router), React 19, Tailwind CSS 4, next-themes, TanStack Query, Zod |
| Markdown | unified(remark/rehype), Shiki, CodeMirror 6 |
| 백엔드 | NestJS 12, Prisma 7, class-validator, nestjs-pino, sharp, AWS SDK(S3) |
| DB | PostgreSQL, `pg_trgm` |
| 테스트 | Jest + Supertest(백엔드), Vitest + Testing Library(프론트엔드), Playwright(E2E·시각 회귀) |
| 코드 품질 | ESLint, Prettier, Husky + lint-staged, commitlint |
| 배포 | Docker 이미지(root가 아닌 사용자, 읽기 전용 루트 파일시스템), GitHub Actions, Kubernetes |

정확한 버전은 각 `package.json`과 lockfile에 고정돼 있다.

## 구조

`frontend/`(Next.js)와 `backend/`(NestJS)는 한 저장소에 있지만 서로의 코드를 import하지 않는다. 둘 사이의 약속은 `backend/openapi.json` 하나이고, 프론트엔드는 이 파일에서 API 타입을 생성한다.

```mermaid
flowchart LR
  B[브라우저] -- "/api, /uploads" --> BE[backend<br/>NestJS]
  B -- "그 밖의 경로" --> FE[frontend<br/>Next.js SSR]
  FE -- "SSR 조회" --> BE
  BE -- "캐시 갱신 요청" --> FE
  BE --> DB[(PostgreSQL)]
  BE --> ST[(이미지 저장소)]
```

같은 도메인에서 경로로 나누기 때문에 CORS가 필요 없다. 배포는 `main`의 릴리스 커밋에 버전 태그를 달면 시작된다.

## 하네스 구성

Claude Code 메인 세션이 오케스트레이터 역할을 하고, 실제 구현은 역할별 서브에이전트에게 나눠 준다. 다 만든 결과는 Codex가 Claude의 작업 과정을 모르는 상태에서 diff와 기획 문서만 보고 검수한다. 사람은 네 군데에서 승인한다.

| 관문 | 언제 |
|---|---|
| G1 | 마일스톤 계획을 시작할 때 |
| G2 | 기획 문서와 다르게 가야 할 때 |
| G3 | Claude와 Codex 의견이 갈릴 때 |
| G4 | PR Merge (사람이 GitHub에서 직접 한다) |

작업 한 건은 아래 순서로 에이전트 사이를 오간다. 오케스트레이터는 작업마다 실행 방식을 고르고, 필요한 에이전트만 부른다.

```mermaid
flowchart TD
  DEV([개발자]) -- "마일스톤 시작<br/>G1 계획 승인" --> ORC
  ORC[오케스트레이터<br/>지시서 · 이슈 · 브랜치] --> MODE{실행 방식}

  MODE -- "공유 계약 변경<br/>(스키마 · OpenAPI · 토큰)" --> CON[backend-dev 또는 frontend-dev<br/>계약 먼저 변경 · Merge]
  MODE -- "기능 · 버그 수정" --> TE1[test-engineer<br/>실패하는 테스트 먼저]
  MODE -- "작은 수정" --> IMP

  CON --> TE1
  TE1 --> IMP[backend-dev · frontend-dev · devops-engineer<br/>테스트를 통과시키는 구현]
  IMP --> TE2[test-engineer<br/>완료 기준 독립 검증]
  TE2 --> DOC[docs-writer<br/>작업 기록 · 체크리스트]
  DOC --> CHK[오케스트레이터<br/>자체 검사 pnpm verify]

  CHK --> CDX[Codex<br/>읽기 전용 독립 검수]
  CDX -- "지적" --> IMP
  CDX -- "의견 충돌 G3" --> DEV
  CDX -- "통과" --> CI[push → CI 8개 잡]
  CI -- "실패" --> IMP
  CI -- "통과" --> MERGE([개발자<br/>PR 생성 · Merge = G4])
```

- 구현 에이전트는 test-engineer가 쓴 테스트 파일을 고칠 수 없다. 테스트가 기획과 다르면 오케스트레이터가 기획 문서로 판정한다
- 작은 수정은 테스트 선작성과 기록 단계를 건너뛰지만, 자체 검사와 Codex 검수, CI, Merge 승인은 어떤 경우에도 거친다
- 기획 문서와 다르게 가야 하면 어느 단계에서든 멈추고 개발자에게 묻는다(G2)

규칙은 문서에 적고, 기계가 확인할 수 있는 것은 훅과 CI로 검사한다.

- 기준 문서: 기획 문서(`docs/plan/`)에 없는 결정은 에이전트가 내리지 않는다. `CLAUDE.md`가 이 규칙과 금지 사항을 담고, Codex 쪽은 `AGENTS.md`가 같은 역할을 한다
- 작업 지시서: 작업마다 `docs/work/<마일스톤>/tasks/<ID>.md`에 범위, 필수 검증, 하지 말 것을 적고 시작한다
- 파일 소유권: `scripts/ownership/roles.json`에 역할별로 쓸 수 있는 경로를 적었다. Claude Code의 PreToolUse 훅이 범위 밖 파일 수정을 막고, CI의 `ownership-check` 잡이 PR 전체를 다시 검사한다
- Codex 검수: `scripts/codex-review.sh`가 읽기 전용 샌드박스로 Codex를 돌리고 결과를 `docs/reviews/<ID>/r<N>.codex.md`에 남긴다. 이 파일은 어떤 에이전트도 고칠 수 없다. 지적마다 수정, 후속 이슈, 반박 중 하나를 대응 기록에 적어야 push할 수 있다
- 수정 횟수 상한: 자체 검사, CI, Codex 지적 수정을 각각 3번까지만 한다. 넘으면 시도 내역을 들고 사람에게 묻는다
- 비밀값: 커밋 훅이 비밀정보 패턴을 검사하고, 에이전트는 `.env` 파일을 읽지 못하게 설정돼 있다
- 배포 권한: 에이전트는 운영 환경을 직접 바꾸지 못한다. 배포는 개발자가 지시한 버전 태그로만 시작된다

## 에이전트와 스킬

에이전트(`.claude/agents/`)

| 에이전트 | 맡는 일 |
|---|---|
| 오케스트레이터 (메인 세션) | 계획, 지시서, 위임, 통합, 보고 |
| `backend-dev` | NestJS API, 인증, 캐시 갱신, Prisma 스키마·OpenAPI 계약 |
| `frontend-dev` | Next.js 공개 화면·관리자 화면, 디자인 토큰, Markdown 렌더링 |
| `test-engineer` | 구현 전에 실패하는 테스트를 먼저 쓰고, 구현 뒤 따로 검증. 통합·E2E·시각 회귀·접근성 |
| `devops-engineer` | 모노레포 도구, CI, Docker 이미지, 배포 워크플로 호출부 |
| `docs-writer` | 작업·마일스톤 결과 기록, 기획 문서 변경 이력 |
| Codex | 독립 검수(읽기 전용) |

스킬(`.claude/skills/`)

| 스킬 | 내용 |
|---|---|
| `jblog-dev` | 오케스트레이터 작업 절차. 마일스톤 시작부터 Merge 뒤 정리까지 |
| `codex-review` | Codex 검수 실행과 대응 기록 형식, push 허용 조건 |
| `component-patterns` | 프론트엔드 컴포넌트 규칙: 서버·클라이언트 경계, 캐시 태그, 토큰, 접근성 |
| `api-security-checklist` | 백엔드 보안 점검표: 가드, OAuth 허용 목록, 토큰 회전, CSRF, 업로드 검증 |

## 숫자로 본 개발 기록

2026-11-21부터 2026-12-14까지(M0~M3, M-Deploy 1차)의 기록이다.

| 항목 | 값 |
|---|---|
| `dev`에 Merge된 작업 PR | 93개 |
| 작업 지시서 | 84개 |
| Codex 검수 결과 파일 | 216개 |
| 백엔드 단위 / API(e2e) / 통합 테스트 | 249 / 659 / 1,427건 |
| 프론트엔드 단위 / E2E / 풀스택 E2E | 2,705 / 1,213 / 54건 |
| 시각 회귀 기준 이미지 비교 | 144건 |

테스트 수는 M3 마지막 작업(M3-20) 기준이다. 작업별 기록은 각 마일스톤의 `docs/work/<마일스톤>/report.md`에 있다.

## 겪은 문제 몇 가지

- CI에서만 6번 중 5번 실패하던 카테고리 동시성 테스트가 있었다. 두 요청이 같은 잠금을 먼저 잡으려 경쟁했고, 삭제가 먼저 끝나면 저장이 409를 받는 것이 규칙대로였다. 서버는 규칙대로 동작했고, 테스트가 한 가지 순서만 기대하고 있었다. 순서를 고정한 테스트로 원인을 확인한 뒤 두 순서를 모두 받도록 고쳤다(#159)
- CI의 PostgreSQL 메이저 버전을 올리자 NOT NULL 제약 이름이 로컬 DB와 다르게 남는 것을 발견했다. 이름을 정리하는 마이그레이션을 추가했다(MD1-07)
- 배포 전에 두 이미지를 운영과 같은 제약(읽기 전용 파일시스템, root가 아닌 사용자)으로 띄워 보다가 운영 설정에서 빠진 값 하나를 찾았다. 그대로 배포했으면 backend가 시작할 때 설정 검사에서 멈췄을 것이다. 첫 배포 전에 운영 설정에 넣기로 했다(MD1-09)

## 진행 현황

| 단계 | 상태 |
|---|---|
| M0 셋업 | 완료 (2026-11-22) |
| M1 디자인 시스템 | 완료 (2026-11-24) |
| M2 블로그 읽기 | 완료 (2026-11-29) |
| M3 관리자·글 작성 | 완료 (2026-12-09) |
| M-Deploy 1차 (블로그 배포 준비) | 완료 (2026-12-14), 첫 배포 대기 |
| M4 포트폴리오 | 시작 전 |
| M5 품질·릴리스 준비 | 시작 전 |
| M6 조회수·좋아요 | 시작 전 |
| M7 AI 초안 작성(MCP 서버) | 시작 전 |

전체 체크리스트: [docs/work/00_master_checklist.md](docs/work/00_master_checklist.md)

## 로컬 실행

```bash
nvm use                          # Node 24 (.nvmrc)
corepack enable                  # pnpm 버전은 package.json의 packageManager로 고정
pnpm install                     # Husky 훅 설치: 커밋 전 비밀정보 검사·lint-staged, 커밋 메시지 검사
cp infra/.env.example infra/.env && pnpm db:up    # 로컬 PostgreSQL 17 (Docker Compose)
pnpm verify                      # CI와 같은 자체 검사 (통합·E2E·Docker까지는 pnpm verify:full)
```

로컬 DB와 환경 변수는 [infra/README.md](infra/README.md)에 있다. 비밀값은 `.env` 파일로만 넣고 커밋하지 않는다([개요 §6-b](docs/plan/00_overview.md)). 프론트엔드 E2E는 Next.js가 `frontend/.env.local`도 읽으므로, 그 파일의 값이 E2E 서버에 들어갈 수 있다(CI에는 파일이 없다).

## 문서

| 문서 | 내용 |
|---|---|
| [docs/plan/00_overview.md](docs/plan/00_overview.md) | 개요, 기술 스택, 결정사항, 마일스톤 |
| [docs/plan/01_backend_plan.md](docs/plan/01_backend_plan.md) | 백엔드 기획 |
| [docs/plan/02_frontend_plan.md](docs/plan/02_frontend_plan.md) | 프론트엔드 기획 |
| [docs/plan/03_ai_authoring_mcp_plan.md](docs/plan/03_ai_authoring_mcp_plan.md) | AI 초안 작성(MCP) 기획 |
| [docs/plan/04_access_control_and_content_protection.md](docs/plan/04_access_control_and_content_protection.md) | 접근 통제, 복사 방지 |
| [docs/plan/05_collaboration_architecture.md](docs/plan/05_collaboration_architecture.md) | 에이전트 협업 구조, 검수, Git 운영 |
| [docs/ui_design/ui_design_spec.md](docs/ui_design/ui_design_spec.md) | UI 디자인 기획 |

## 브랜치와 기여

- `dev`: 기본 브랜치. 모든 작업 PR이 여기로 간다
- `main`: 릴리스 브랜치. `dev`에서 merge commit으로만 바뀌고, 배포 태그는 여기에 단다

개인 프로젝트라 외부 Pull Request는 받지 않는다.
