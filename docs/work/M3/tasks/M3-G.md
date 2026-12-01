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
  - [ ] 테이블 21개 이름이 대응표와 같고, 컬럼·enum·인덱스·제약 이름이 모두 스네이크 케이스, enum 값 불변
  - [ ] 데이터가 있는 `init` 상태에서 새 마이그레이션 적용 → 데이터 보존
  - [ ] 마이그레이션과 스키마 차이 없음
- 회귀
  - [ ] backend 단위·e2e·통합(731건 기준)·풀스택 E2E 통과, `contract:check` diff 없음(OpenAPI 불변), `pnpm verify`, CI 8개 잡
  - [ ] 소스·테스트에 이전 이름(`"Post"`, `"publishedAt"` 같은 큰따옴표 PascalCase·camelCase 식별자)을 쓰는 원시 SQL이 남지 않음

## 인계 노트

### ① 테스트 선작성 (test-engineer)

### ② 구현 (backend-dev)

### ③ 테스트 원시 SQL 갱신·독립 검증 (test-engineer)

## 개발자 안내 (Merge 뒤)

- 개발 DB(`jblog`)에 새 마이그레이션 적용: `backend`에서 `pnpm exec prisma migrate deploy`(데이터 유지, 이름만 바뀐다). 테스트 DB는 테스트가 실행 때마다 다시 만든다
