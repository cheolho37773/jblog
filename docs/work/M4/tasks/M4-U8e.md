# M4-U8e 미디어 사용처 조회 API (Issue #313, 공유 계약)

- 마일스톤: M4 · 이슈: #313 · 브랜치: `contract/M4-U8e-media-usages` (`dev` `780fd5df`에서 생성)
- 실행 방식: **공유 계약 변경(OpenAPI)**, 서브에이전트 조합 — test-engineer(테스트 선작성) → backend-dev(DTO·서비스·OpenAPI·생성 타입) → test-engineer(독립 검증)
- 참여 역할: test-engineer, backend-dev
- 이유: 화면(M4-U8f)이 쓸 응답 형식을 먼저 고정한다(협업 §5.3-a)
- 개발자 결정(2026-12-30, G2): 미디어 상세에서 어디서 쓰는지 보이고, 누르면 그곳으로 이동
- 난도·모델: 보통 → Sonnet
- 계약 기준: `backend/openapi.json`, `frontend/src/generated/**` @ `dev` `780fd5df`
- 참조: 백엔드 v0.5.10 §4.4 Media 행·§5.5 "사용처 보기"·"참조 추적 & 삭제 보호", `backend/src/modules/media/media.service.ts`의 `findAllUsages`
- 쓰기 범위
  - test-engineer: `backend/test/**`(`support/**`·`setup*.ts` 제외), `backend/src/**/*.spec.ts`
  - backend-dev: `backend/src/**`(spec 제외), `backend/openapi.json`, `frontend/src/generated/**`(둘 다 생성 명령으로만)
- 실행 명령: `pnpm --filter @jblog/backend test` · `test:e2e` · `pnpm test:integration` · `pnpm contract:check` · `pnpm verify`. DB 테스트는 로컬 테스트 DB만
- 중간 보고 조건: 규약과 다르게 가야 하거나, 기존 테스트가 이 변경으로 깨지면 멈춘다. 자체 검사 에러 수정은 이 작업 전체에서 3회까지다
- 하지 말 것: Prisma 스키마·마이그레이션·인덱스, 목록·삭제 API의 응답과 동작 변경, 사용처 기록 방식 변경, 프론트 화면 코드(M4-U8f), `.env*` 읽기, Docker 컨테이너·볼륨 생성, `git config` 변경, 개발자 서버·포트(3000·4000·4100) 사용

## 동작 규약

| # | 항목 | 규약 |
|---|---|---|
| 1 | 요청 | `GET /api/admin/media/{id}/usages`. `id`는 UUID. 쿼리 없음 |
| 2 | 응답 | `200 { items: [{ ownerType, ownerId, title, postId }] }`. 사용처가 없으면 `{ items: [] }`. 쪽 나누기 없음 |
| 3 | 범위 | 삭제가 거부될 때의 `usages`와 항상 같은 대상이다. `MediaUsage` 기록과, 글·작업본의 본문·커버에 파일 UUID가 남은 곳을 합치고 중복은 없앤다. 두 경로가 같은 함수를 쓴다 |
| 4 | `title` | 글·프로젝트는 제목, 작업본은 **작업본의** 제목(글 제목과 다를 수 있다), 경력은 회사 이름, 프로필은 `null` |
| 5 | `postId` | 글은 그 글, 작업본은 속한 글의 ID(정수). 프로젝트·경력·프로필은 `null` |
| 6 | 없어진 대상 | 기록만 남고 대상 행이 없으면 항목은 그대로 두고 `title`·`postId`를 `null`로 준다. 500이 나지 않는다 |
| 7 | 구분 | 글과 그 작업본이 모두 쓰면 두 항목이다 |
| 8 | 순서 | `post` → `post_draft` → `project` → `experience` → `profile`. 같은 종류는 이름순(한국어 정렬, `null`은 뒤), 같으면 `ownerId` 순. 몇 번을 불러도 같다 |
| 9 | 거부 | 없는 미디어 `404 MEDIA_NOT_FOUND`, UUID가 아니면 `400 VALIDATION_FAILED`, 비로그인 401 |
| 10 | 부작용 없음 | 미디어·사용처·글을 바꾸지 않고 행을 잠그지 않는다. 캐시 갱신 이벤트도 없다 |
| 11 | 조회 수 | 이름은 종류마다 한 번에 묶어 조회한다(항목마다 조회하지 않는다) |
| 12 | 회귀 | `GET /api/admin/media`의 `usageCount`·`unused`, `DELETE`의 409 본문(`usages`의 필드와 순서)은 그대로 |
| 13 | 계약 | DTO `MediaUsageItemDto`(`MediaUsageDto`에 `title`·`postId`를 더함, 둘 다 필수이면서 nullable), `MediaUsageListResponseDto`(`items`). `openapi.json`·생성 타입은 명령으로 갱신하고 `pnpm contract:check`가 통과해야 한다 |

## 테스트 대상 인터페이스

| 진입점 | 동작 |
|---|---|
| HTTP `GET /api/admin/media/{id}/usages`(관리자 쿠키, `backend/test/fixtures/media-app.ts`) | 규약 1~12 |
| 계약 | `openapi.json`의 새 경로(200 `MediaUsageListResponseDto`, 401, 400, 404)와 DTO, 생성 타입. 기존 `admin-api-contract.e2e-spec.ts`·`openapi-media-*.e2e-spec.ts` 방식 |

## 필수 검증

- 성공
  - [ ] 다섯 종류 각각의 `title`·`postId`(실제 저장 API로 만든 사용처)
  - [ ] 글과 작업본이 함께 쓰는 경우, 작업본 제목이 글과 다른 경우, 작업본에서만 쓰는 경우
  - [ ] 안전장치로만 찾은 글·작업본(목록의 수는 0), 두 경로에 모두 걸려도 한 번
  - [ ] 삭제 거부의 `usages`와 대상이 같음
  - [ ] 순서(종류, 이름, 같은 이름, `null`), 사용처 없음
- 거부
  - [ ] 404·400·401
- 회귀
  - [ ] 대상이 없어진 기록, 여러 번 불러도 상태가 그대로, 사용처가 많아도 조회 수가 늘지 않음
  - [ ] 목록·삭제의 기존 응답
  - [ ] `contract:check`, `pnpm verify`, 통합 테스트

## 인계 노트
