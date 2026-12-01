# M3-G DB 이름 규칙: 테이블·컬럼·enum 스네이크 케이스 (Issue #113, 공유 계약)

- 마일스톤: M3 · 이슈: #113 · 브랜치: `contract/M3-G-db-snake-case` (`dev` `d96c08d`에서 생성)
- 실행 방식: **공유 계약 변경(Prisma 스키마)**, 서브에이전트 조합 — test-engineer(이름 규칙 테스트 선작성) → backend-dev(스키마 `@@map`·`@map`, 이름 변경 마이그레이션, 앱 원시 SQL) → test-engineer(테스트 원시 SQL 갱신·독립 검증)
- 참여 역할: test-engineer, backend-dev
- 선택 이유: 개발자 결정(2026-12-01, G2). 이름 규칙이 없어 Prisma 기본값(PascalCase 테이블·camelCase 컬럼)이 들어갔고, 원시 SQL마다 큰따옴표가 필요하다. 배포 전·마이그레이션 1개라 지금이 가장 싸다
- 난도·모델: 보통 → Sonnet
- 계약 기준: `backend/prisma/schema.prisma`, `backend/prisma/migrations/**` @ `dev` `d96c08d`
- 참조: 백엔드 v0.3.3 §3.2(이번 개정: DB 이름 규칙), 협업 §5.3(공유 계약), M3-F(로컬 테스트 DB `TEST_DATABASE_URL`)
- 쓰기 범위
  - test-engineer: `backend/test/**`(`support/**`·`setup*.ts` 제외), `backend/src/**/*.spec.ts`
  - backend-dev: `backend/src/**`(spec 제외), `backend/prisma/**`, `backend/test/support/**`
  - 오케스트레이터: `docs/plan/01_backend_plan.md`(v0.3.3), `docs/work/M3/plan.md`
- 실행 명령: `pnpm --filter @jblog/backend test` · `test:e2e` · `pnpm test:integration` · `pnpm test:e2e:fullstack` · `pnpm contract:check` · `pnpm verify` (`nvm use` 후). 시각 회귀는 로컬에서 실행하지 않는다(CI)
- 하지 말 것: Prisma **모델·필드 이름**(코드에서 쓰는 이름) 변경, API 응답·OpenAPI 변경(`contract:check` diff 없음), enum **값**(`DRAFT` 등) 변경, 테이블을 지우고 다시 만드는 마이그레이션(데이터 손실), 기존 마이그레이션(`20261121000000_init`) 수정, 임시 DB 컨테이너·이미지·볼륨 생성, 개발 DB(`jblog`) 직접 변경(마이그레이션 적용은 개발자가 한다), 실제 값이 든 `.env*` 읽기

## 이름 규칙 (오케스트레이터 확정)

| # | 대상 | 규칙 |
|---|---|---|
| 1 | 테이블 | **복수형 스네이크 케이스**, 모델에 `@@map`. 대응표 아래 |
| 2 | 컬럼 | 스네이크 케이스(`publishedAt` → `published_at`, `githubId` → `github_id`), 필드에 `@map` |
| 3 | enum 타입 | 스네이크 케이스 단수(`PostStatus` → `post_status`, `RevalidateEventStatus` → `revalidate_event_status`, `MediaKind` → `media_kind`), `@@map`. **값은 그대로** |
| 4 | 인덱스·제약 이름 | 새 테이블·컬럼 이름 기준의 Prisma 기본 이름(`posts_pkey`, `posts_slug_key`, `posts_category_id_fkey` …). 직접 지정한 이름(`post_title_trgm`·`post_content_trgm`·`post_slug_current_unique`)도 새 테이블 기준으로 `posts_title_trgm`·`posts_content_trgm`·`post_slugs_current_unique`로 바꾼다 |
| 5 | 마이그레이션 | 새 마이그레이션 1개, **이름만 바꾼다**: `ALTER TABLE … RENAME TO`, `ALTER TABLE … RENAME COLUMN`, `ALTER TYPE … RENAME TO`, `ALTER INDEX … RENAME TO`, `ALTER TABLE … RENAME CONSTRAINT`. `prisma migrate dev`가 만드는 DROP/CREATE를 그대로 쓰지 않는다(직접 작성). 적용 뒤 `prisma migrate diff`(마이그레이션 → 스키마)가 비어 있어야 한다 |
| 6 | 원시 SQL | `queryRaw`·`executeRaw`·`$queryRawUnsafe`·SQL 문자열의 테이블·컬럼·enum·인덱스 이름을 새 이름으로. 큰따옴표가 필요 없어진 곳은 빼도 된다(예약어가 아니면) |
| 7 | 그 밖 | 앱·API 동작 변화 없음. advisory 잠금 키 등 이름과 무관한 값은 그대로 |

**테이블 대응표**

| 모델 | 테이블 | 모델 | 테이블 |
|---|---|---|---|
| `User` | `users` | `PostSlug` | `post_slugs` |
| `LoginAudit` | `login_audits` | `RevalidateEvent` | `revalidate_events` |
| `RefreshToken` | `refresh_tokens` | `JobState` | `job_states` |
| `Category` | `categories` | `TechStack` | `tech_stacks` |
| `Tag` | `tags` | `Project` | `projects` |
| `Post` | `posts` | `ProjectTechStack` | `project_tech_stacks` |
| `PostTag` | `post_tags` | `Experience` | `experiences` |
| `PostLike` | `post_likes` | `Profile` | `profiles` |
| `PostViewLog` | `post_view_logs` | `Media` | `media` (불가산) |
| `PostViewDaily` | `post_daily_views` | `MediaUsage` | `media_usages` |
| `PostDraft` | `post_drafts` | | |

## 테스트 대상 인터페이스

| 진입점 | 동작 |
|---|---|
| 실제 Postgres(로컬 테스트 DB)에 마이그레이션 적용 뒤 `information_schema`·`pg_catalog` | `public`의 테이블 이름 = 대응표 21개 + `_prisma_migrations`, 모든 컬럼·enum 타입·인덱스·제약 이름이 소문자 스네이크 케이스(`^[a-z][a-z0-9_]*$`), enum 값 그대로 |
| 이름 변경 마이그레이션 | 이전 스키마(`init`만 적용)에 데이터를 넣은 뒤 새 마이그레이션을 적용하면 데이터가 그대로 남는다(행 수·대표 값) |
| 스키마 일치 | 마이그레이션 → `schema.prisma` 차이 없음(`prisma migrate diff --exit-code` 또는 같은 효과) |

## 필수 검증

- 성공
  - [x] 테이블 21개 이름이 대응표와 같고, 컬럼·enum·인덱스·제약 이름이 모두 스네이크 케이스, enum 값 불변
  - [x] 데이터가 있는 `init` 상태에서 새 마이그레이션 적용 → 데이터 보존
  - [x] 마이그레이션과 스키마 차이 없음
- 회귀
  - [ ] backend 단위·e2e·통합(731건 기준)·풀스택 E2E 통과, `contract:check` diff 없음(OpenAPI 불변), `pnpm verify`, CI 8개 잡 (로컬 검사는 모두 통과, CI 는 push 뒤 확인)
  - [x] 소스·테스트에 이전 이름(`"Post"`, `"publishedAt"` 같은 큰따옴표 PascalCase·camelCase 식별자)을 쓰는 원시 SQL이 남지 않음

## 인계 노트

### ① 테스트 선작성 (test-engineer)

**파일** `backend/test/db-naming.int-spec.ts`(통합·로컬 테스트 DB, 10건). 헬퍼 변경 요청 없음(`support/` 수정 불필요)
- 이름(public, 마이그레이션 전체 적용 후): 테이블 = 대응표 21개 + `_prisma_migrations`, 컬럼·인덱스·제약 이름 `^[a-z][a-z0-9_]*$`, 컬럼 대표 값(`posts.published_at` 등), enum 타입 3개 이름과 값 불변, 규칙 4의 대표 이름(`posts_pkey`·`posts_slug_key`·`posts_category_id_fkey`·`posts_title_trgm`·`posts_content_trgm`·`post_slugs_current_unique`·`post_tags_pkey`·`users_github_id_key`, 옛 `post_title_trgm`·`post_slug_current_unique` 없음), 시퀀스 이름(아래 해석)
- 데이터 보존: 한 트랜잭션 안에서 임시 스키마 `m3g_old_names`(`SET LOCAL search_path`)에 `init` SQL 을 적용 → 옛 이름으로 8개 테이블(카테고리·글·태그·글태그·slug 2행·작업본·이벤트·사용자)에 데이터 입력 → `init` 외 모든 마이그레이션을 이름순으로 적용 → 새 이름으로 행 수·대표 값(발행일 ISO·enum 값·배열·bigint) 확인, 시퀀스 이어짐(id 생략 INSERT 가 2번), 마지막에 롤백(새 DB·컨테이너·흔적 없음, 스키마 잔존 없음 확인). `init` 외 마이그레이션이 하나도 없으면 실패(이름 변경 마이그레이션 필수)
- 스키마 일치: `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code`(적용된 테스트 DB → `schema.prisma`)가 종료 0·출력 없음. 자식 환경은 `DATABASE_URL`·`JBLOG_SKIP_ENV_FILE=1` 등 필요한 키뿐. 현재는 일치 상태라 구현 전에도 통과하는 회귀 가드(구현이 `@map` 과 마이그레이션을 어긋나게 하면 실패)

**실패 확인(구현 전, head d82137d)**: 통합 741건 중 9건 실패. 새 파일 10건 중 9건이 실패하고(테이블·컬럼·enum·인덱스·제약 이름이 옛 이름, 대표 이름 없음, 시퀀스 `Post_id_seq`, 데이터 보존은 "이름 변경 마이그레이션이 없다"), 스키마 일치 1건은 현재 일치 상태라 통과하는 회귀 가드다. 기존 731건 통과. 건수 정정: 새 파일은 9건이 아니라 10건. Docker 자원 5·4·5 불변, 개발 DB 미접속. 데이터 보존 테스트의 INSERT 8문장은 옛 스키마에서 실제로 성공함을 테스트 DB 의 임시 스키마(롤백)로 확인했다

**가정·해석**
1. 시퀀스 이름: 규칙 1~4 에 명시가 없지만 "이름이 모두 스네이크 케이스"라는 목적에 맞춰 `posts_id_seq` 등을 요구했다. 테이블만 `RENAME` 하면 `"Post_id_seq"` 가 남는다. 구현은 `ALTER SEQUENCE … RENAME TO`(및 `migrate diff` 가 비어 있음)가 필요하다. 오케스트레이터가 이 항목을 제외하기로 하면 해당 1건을 지우면 된다
2. 데이터 보존은 `init` 이후 마이그레이션을 전부 적용해 보는 방식이라, 구현이 마이그레이션을 2개 이상으로 나눠도 동작한다. SQL 은 주석 줄을 뺀 뒤 `;` 로 나누므로 새 마이그레이션에 함수 본문(`$$`)·`;` 가 든 문자열 리터럴을 넣으면 이 테스트가 깨진다(이름 변경 SQL 에는 불필요)
3. 스키마 일치는 "적용된 DB ↔ `schema.prisma`"로 확인한다(shadow DB 불필요). 기존 `pnpm contract:check` 와는 별개

**이전 이름을 단정/사용하는 기존 테스트(③에서 갱신 대상, 이번엔 수정하지 않음)**
- 확정: `test/schema.int-spec.ts`(테이블 목록 `MVP_TABLES`·인덱스 조회 `'Post'`·인덱스 이름), `test/fixtures/admin-posts-app.ts`(`withFailingInserts` 의 테이블 이름 타입·`"${table}"` 트리거 SQL — 호출부 `admin-posts-rollback`·`admin-posts-draft-concurrency` 의 `'RevalidateEvent'`·`'Tag'`·`'PostTag'`·`'PostSlug'` 인자)
- 후보(큰따옴표 PascalCase·camelCase 식별자가 있는 파일, ③에서 내용 확인): `test/public-search.int-spec.ts`, `test/admin-posts-draft-publish.int-spec.ts`, `test/revalidate-scheduled.int-spec.ts`, `test/auth-refresh-lock-wait.int-spec.ts`, `test/auth-sessions-hardening.int-spec.ts`, `test/auth-hardening-logs.e2e-spec.ts`
- 앱 쪽(backend-dev ②): `src/modules/admin-posts/{post-row-lock,post-tags,admin-posts.service}.ts`, `posts/{published-post,search.service}.ts`, `auth/user-session-lock.ts`, `revalidate/{scheduled-publish.job,revalidate-worker.service}.ts` 등의 원시 SQL

### ② 구현 (backend-dev)

**파일**
- `backend/prisma/schema.prisma`: 모델 21개 `@@map`, camelCase 필드 `@map`, enum 3개 `@@map`, 직접 지정 인덱스 이름 3개를 규칙 4대로 변경. 모델·필드 이름·enum 값은 그대로
- `backend/prisma/migrations/20261201000000_snake_case_names/migration.sql`: `ALTER … RENAME`만(enum 타입 3, 테이블 21, 컬럼, FK·PK 제약, 인덱스 25, 시퀀스 8). 순서는 enum → 테이블 → 컬럼 → 제약 → 인덱스 → 시퀀스. 옛 이름(PascalCase·camelCase)과 새 이름(소문자 스네이크)이 겹치지 않아 충돌 없음. `$$`·문자열 속 `;` 없음. `init` 미수정. 개발 DB 미접속
- 원시 SQL 수정(`backend/src`): `admin-posts/{post-tags,post-row-lock,admin-posts.service}.ts`, `posts/{published-post,search.service}.ts`, `auth/user-session-lock.ts`, `revalidate/{scheduled-publish.job,revalidate-worker.service}.ts`. `test-support.service.ts`·`test/support/integration-db.ts`·`prisma/seed.ts` 는 이름을 카탈로그에서 읽거나 원시 SQL 이 없어 수정 불필요
- 생성 클라이언트 `src/generated/prisma` 는 gitignore 대상이라 커밋하지 않음(`prisma generate` 로 갱신함)

**판단**
- 시퀀스 이름도 스네이크 케이스(`posts_id_seq` 등, ① 해석 1, 오케스트레이터 승인)
- `post-row-lock.ts` 는 `LockedPost` 타입이 `publishedAt` 키를 쓰므로 `published_at AS "publishedAt"` 별칭을 둠. 다른 원시 SQL 은 결과 컬럼 이름을 앱이 쓰는 곳이 없어 별칭 없음(`id`·`tags`·`attempts`·`value`·`status` 는 이름이 같음)
- 마이그레이션 파일 안 한국어 주석으로만 설명, 규칙 5의 `migrate diff` 일치는 `db-naming` "스키마 일치" 테스트 통과로 확인

**검사 결과**
- `test` 140건 통과, `test:e2e` 521건 통과, `contract:check` diff 없음, `pnpm verify` 통과
- `pnpm test:integration`: 741건 중 25건 실패(8개 파일), 716건 통과. 새 `db-naming` 10건 중 8건 통과, 2건 실패

**db-naming 실패 2건: test-engineer 수정 요청(구현 문제 아님)**
- "인덱스 이름이 모두 스네이크 케이스다", "제약 이름이 모두 스네이크 케이스다": `_prisma_migrations_pkey`(Prisma 가 만드는 이력 테이블, 이름이 `_` 로 시작)가 `^[a-z][a-z0-9_]*$` 에 걸린다. 테이블 검사처럼 `_prisma_migrations` 와 그 인덱스·제약을 제외하거나 `_prisma_migrations_pkey` 를 허용해야 한다

**③ 에서 고칠 기존 통합 테스트(옛 이름 원시 SQL, 23건)**
- `schema.int-spec.ts` 3건(MVP 테이블 목록, trgm 인덱스 `'Post'`, 부분 unique `'PostSlug'`)
- `admin-posts-rollback.int-spec.ts` 7건, `admin-posts-draft-concurrency.int-spec.ts` 4건(주로 `fixtures/admin-posts-app.ts` 의 `withFailingInserts` 테이블 이름·트리거 SQL, 인자 `'RevalidateEvent'`·`'Tag'`·`'PostTag'`·`'PostSlug'`)
- `admin-posts-draft-publish.int-spec.ts` 1건(잠금 대기 중 예약 시각), `revalidate-scheduled.int-spec.ts` 1건(JobState 잠금 순서 역전)
- `auth-refresh-lock-wait.int-spec.ts` 6건, `auth-sessions-hardening.int-spec.ts` 1건(`"User"` 잠금 SQL)
- 참고: 잠금·트리거 쪽 실패는 타임아웃을 기다려 이 파일들만 합쳐 5분 넘게 걸림

### ③ 테스트 원시 SQL 갱신·독립 검증 (test-engineer)

**테스트 수정**
- `db-naming.int-spec.ts`: 인덱스·제약 이름 검사에서 Prisma 소유 `_prisma_migrations`(와 `_prisma_migrations_pkey`)를 제외(오케스트레이터 판정, 테이블 검사와 같은 취급)
- 이전 이름 원시 SQL 갱신: `schema.int-spec.ts`(테이블 목록 새 이름, `posts`·`post_slugs` 인덱스 조회, 인덱스 정의 `(content_md gin_trgm_ops)`·`(post_id)`·`is_current`), `fixtures/admin-posts-app.ts` `withFailingInserts`의 테이블 인자 타입(`'revalidate_events' | 'tags' | 'post_tags' | 'post_slugs'`)과 호출부(`admin-posts-rollback`·`admin-posts-draft-concurrency` 10곳), `admin-posts-draft-publish`(`posts`), `revalidate-scheduled`(`job_states`·`value`·`key`), `auth-refresh-lock-wait`(`users`), `auth-sessions-hardening`(트리거 대상 `refresh_tokens`)
- 남은 이전 이름 문자열(모두 의도): `db-naming.int-spec.ts` 의 옛 스키마 INSERT 8문장(`init` 상태 데이터를 넣는 것이 목적), `public-search.int-spec.ts` 의 검색어 리터럴 `'; DROP TABLE "Post"; --`(SQL 인젝션 입력 문자열, 실행되는 SQL 아님), `src/modules/admin-posts/post-row-lock.ts` 의 결과 별칭 `AS "publishedAt"`(타입 키 맞춤, 테이블·컬럼 이름 아님). 그 밖의 `backend/test`·`backend/src`(생성 클라이언트 제외)·`prisma/seed.ts` 에는 큰따옴표 PascalCase·camelCase 식별자가 없다

**검사 결과**(head cef61b0 + 위 테스트 수정)
- `pnpm --filter @jblog/backend test` 140건 통과(종료 0), `test:e2e` 521건 통과(0), `pnpm test:integration` 35 suites·741건 전부 통과(0), `pnpm test:e2e:fullstack` 5건 통과(0), `pnpm contract:check` 종료 0(diff 없음), `pnpm verify` 종료 0
- 마이그레이션 `20261201000000_snake_case_names`: `ALTER (TABLE|TYPE|INDEX|SEQUENCE) … RENAME` 문장만(주석·빈 줄 제외 다른 문장 0, `DROP`·`CREATE` 문장 0). `init` 미수정
- Docker 컨테이너·이미지·볼륨 5·4·5 불변, 개발 DB 미접속
- 필수 검증 항목 대조: 이름·enum 값(테이블 21개·컬럼·enum·인덱스·제약·시퀀스) 통과, 데이터 보존(`init` 상태 데이터 → 새 마이그레이션 → 값·시퀀스 이어짐) 통과, 마이그레이션↔스키마 `migrate diff` 비어 있음 통과, 이전 이름 원시 SQL 없음(위 예외 제외)
- 미확인: CI 8개 잡(push 뒤). 구현 결함 없음

## 개발자 안내 (Merge 뒤)

- 개발 DB(`jblog`)에 새 마이그레이션 적용: `backend`에서 `pnpm exec prisma migrate deploy`(데이터 유지, 이름만 바뀐다). 테스트 DB는 테스트가 실행 때마다 다시 만든다
