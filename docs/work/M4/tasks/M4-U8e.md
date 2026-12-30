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
| 8 | 순서 | `post` → `post_draft` → `project` → `experience` → `profile`. 같은 종류는 이름순(한국어 정렬, `null`은 뒤), 같으면 `ownerId` 문자열 순(삭제 거부 목록과 같다). 몇 번을 불러도 같다 |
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
  - [x] 다섯 종류 각각의 `title`·`postId`(실제 저장 API로 만든 사용처)
  - [x] 글과 작업본이 함께 쓰는 경우, 작업본 제목이 글과 다른 경우, 작업본에서만 쓰는 경우
  - [x] 안전장치로만 찾은 글·작업본(목록의 수는 0), 두 경로에 모두 걸려도 한 번
  - [x] 삭제 거부의 `usages`와 대상이 같음
  - [x] 순서(종류, 이름, 같은 이름, `null`), 사용처 없음
- 거부
  - [x] 404·400·401
- 회귀
  - [x] 대상이 없어진 기록, 여러 번 불러도 상태가 그대로, 사용처가 많아도 조회 수가 늘지 않음
  - [x] 목록·삭제의 기존 응답
  - [x] `contract:check`, `pnpm verify`, 통합 테스트

## 인계 노트

### ① 테스트 선작성 (test-engineer)

- 파일
  - `backend/test/media-usages.int-spec.ts` (통합 21개, 규약 1~12): 종류별 title·postId(다섯 종류 모두 실제 저장 API), 글·작업본 동시/작업본만/작업본 제목 다름, 안전장치로만 찾은 글·작업본(목록 수 0), 두 경로 중복 1회, 삭제 409 `usages`와 대상 일치, 없어진 대상(`null`, 숫자 아닌 ownerId 포함), 순서(종류·한국어 이름·null 뒤·같은 이름 ownerId), 404·400·401, 부작용 없음(스냅샷·`FOR UPDATE` 중에도 응답), SQL 수, 목록·삭제 회귀
  - `backend/test/openapi-media-usages.e2e-spec.ts` (계약 약 20개): 경로·id(uuid)·쿼리 없음·200/400/401/404, 두 DTO 필드·필수·nullable, 기존 `MediaUsageDto`·409 불변, 생성 타입(경로·operations·DTO)
  - `backend/test/admin-api-contract.e2e-spec.ts`: 표에 새 경로(OPERATIONS), `MediaUsageItemDto`·`MediaUsageListResponseDto`(응답 필드), enum, 401 표 추가
- 결과(구현 전)
  - 통합 21개 중 19개 실패(새 경로가 없어 404, 의도한 이유), 2개 통과(규약 12 회귀: 목록 `usageCount`·`unused`, 409 본문)
  - 계약·표 추가분은 모두 "새 경로·DTO 없음"으로 실패. 기존 `admin-api-contract` 나머지 457개 통과, 기존 미디어·포트폴리오·프로젝트 통합 141개와 `openapi-media-search|unused` 10개 변화 없음
- 조회 수(규약 11): 기존에 쿼리 수를 세는 방식이 없다. 앱 Prisma 어댑터가 쓰는 `pg`의 `Client.prototype.query`를 요청 동안 감시해 SQL 문장 수를 센다. 사용처를 4개에서 20개로 늘려도 수가 같아야 한다. 한계: 같은 프로세스라 요청 하나만 센다, BEGIN·COMMIT도 센다(일정하므로 비교에는 무관). 기존 목록 API로 세어 동작 확인(2건)
- 가정
  - 작업본의 `ownerId`는 작업본 UUID, `postId`는 속한 글 ID
  - "ownerId 순"은 문자열 비교로 가정(같은 이름 테스트는 문자열 정렬과 비교)
  - 안전장치 작업본은 DB에 직접 넣음(API로는 추적 기록 없이 만들 수 없음)
  - 경로 오류 코드는 `MEDIA_NOT_FOUND`·`VALIDATION_FAILED`·`UNAUTHORIZED`, 계약 operationId는 구현이 정한 값을 문서에서 읽어 확인

#### ①에 대한 오케스트레이터 판정

- 같은 이름의 `ownerId`는 문자열 순으로 비교한다(기존 `findAllUsages`와 같다)
- 작업본의 `ownerId`는 작업본 UUID, `postId`는 속한 글 ID가 맞다
- 숫자가 아닌 `ownerId`를 가진 기록도 규약 6에 넣는다(500 없이 `title`·`postId`가 `null`)

### ② 구현 (backend-dev)

- 바꾼 파일
  - `backend/src/modules/media/media-usage-lookup.ts`(새 파일): `findAllUsages`·UUID 안전장치·`escapeLike`를 `media.service.ts`에서 **동작 변경 없이** 옮김. 사용처 이름 붙이기·정렬 `listUsageItems` 추가
  - `backend/src/modules/media/media.service.ts`: 옮긴 함수를 import, `listUsages(id)` 추가(삭제의 응답·`FOR UPDATE` 동작은 그대로)
  - `backend/src/modules/media/media.controller.ts`: `GET :id/usages`(200·400·404, 401은 `@AdminApi`)
  - `backend/src/modules/media/dto/media.dto.ts`: `MediaUsageItemDto`(title·postId 필수+nullable), `MediaUsageListResponseDto`
  - `backend/openapi.json`, `frontend/src/generated/api-types.ts`: 생성 명령(`openapi:generate`, `gen:api-types`)으로만 갱신
- 판단한 점
  - 삭제 409의 `usages`는 기존 정렬(종류 문자열순)을 유지해야 해서(규약 12), 공유하는 것은 "대상 찾기"까지다. 화면 순서(종류 → 이름 → ownerId)는 `listUsageItems`에서 앱 정렬한다(`Intl.Collator('ko')`, null 뒤, ownerId는 `localeCompare`로 기존과 같은 방식)
  - 이름 조회는 종류마다 `findMany` 1회(최대 4회, 해당 종류가 있을 때만). 조회는 잠금 없는 `findUnique`+읽기만
  - 숫자가 아닌 ownerId·int 범위를 넘는 값·UUID가 아닌 작업본 ID는 조회 조건에서 걸러 500 없이 `title`·`postId` `null`
- 테스트 의견(Test Agent 수정 요청): `media-usages.int-spec.ts` 393행 "이름이 같으면 ownerId 순" 테스트가 이름 없는 항목 ownerId를 `["999999","1000000"]`로 기대한다. 판정(문자열 순)대로면 `"1000000"` < `"999999"`라 구현이 `["1000000","999999"]`를 준다. 같은 테스트의 391행(`[...same].sort()` 문자열 순)과도 기준이 다르다. 기대값을 문자열 순으로 고쳐야 한다(구현은 판정대로 두었다)
- 검사 결과
  - 통합 전체 2490개 중 2489 통과, 1 실패(위 테스트 의견). 새 통합 21개 중 20 통과
  - `pnpm --filter @jblog/backend test` 300 통과, `test:e2e` 1157 통과(새 계약 포함), `pnpm lint` 오류 0(경고 1, 기존)
- 에러 수정 횟수: 0회

### ③ 독립 검증 (test-engineer)

- 확인한 상태: HEAD `863d8572`, 작업 트리 깨끗
- 규약별 근거(구현을 규약마다 따로 읽고 대조)
  - 1·9: 컨트롤러 `GET :id/usages`가 `UuidIdParamDto`를 쓴다. 404·400·401 시험 통과
  - 2·4·5: 다섯 종류 title·postId를 실제 저장 API로 확인, 키는 4개뿐. 이력서 PDF(문서)를 쓰는 프로필도 profile 1건(title·postId `null`) 확인
  - 3: 삭제 409의 `usages`와 조회 대상이 같은지 종류별 단독(글·작업본·프로젝트·경력·프로필)과 전체 혼합에서 확인
  - 6: 없는 대상, 숫자가 아닌 ownerId, int 범위 초과(2147483648, 20자리), UUID가 아닌 작업본 ownerId 모두 500 없이 `null`
  - 7: 같은 미디어를 글은 커버로, 작업본은 본문으로 쓰면 두 항목
  - 8: 종류 순서, 한국어 이름순, null 뒤, 같은 이름에서 ownerId 문자열 순(`999999`·`1000000` → `1000000`이 앞). 영문·한글 혼합은 `Intl.Collator('ko')`대로 한글이 영문 앞이다(대소문자 무시). 기획이 이 순서를 따로 정하지 않아 구현 동작을 기대값으로 고정했다
  - 10·11: 스냅샷 불변, `FOR UPDATE` 중에도 응답, 항목 4개→20개에서 SQL 수 동일
  - 12: 목록 `usageCount`·`unused`, 409 본문 불변
- 고치거나 더한 시험(`backend/test/media-usages.int-spec.ts`, 21 → 32개)
  - 고침: "이름이 같으면 ownerId 순" 기대값을 문자열 순(`1000000`, `999999`)으로
  - 더함 11개: int 범위 초과, UUID 아닌 작업본 ID, 글 커버+작업본 본문, 초안·예약·발행 글, 영문·한글 혼합 이름순, 이력서 PDF 프로필, 삭제·조회 대상 일치 종류별 5개
- 결과
  - `pnpm test:integration` 90 스위트, 2501 통과, 실패 0 (새 스펙 32개를 5회 반복해 모두 통과)
  - `pnpm --filter @jblog/backend test` 300 통과, `test:e2e` 1157 통과(23 스위트), `pnpm contract:check` 통과, `pnpm verify` 종료 0
- 발견한 문제: 구현 결함 없음. 시험 쪽 수정 3회(① 기대값 순서, ② 영문·한글 혼합 기대값을 내 추측에서 구현 동작으로, ③ `items[0]` 타입 오류)
- 확인하지 못한 것: 결함 주입(오케스트레이터 담당), 조회 수는 `pg` 문장 수 감시라 요청 하나만 센다, 이름 정렬은 Node ICU 버전에 따라 달라질 수 있다

### ④ 결함 주입 (오케스트레이터)

- 대상 찾기·이름·순서·거부·잠금·조회 수에 결함 16가지를 하나씩 넣어 통합 스펙을 돌렸다. 15가지를 잡고 1가지(숫자 형식 검사)를 놓쳤다. `not-a-number`는 범위 검사에서도 걸러지기 때문이다. 정수 표기가 아닌 값 7개(`1.5`·`-99999999999`·`1e3` 등)를 시험에 더했고, 그중 int 범위 아래의 음수가 이 결함을 잡는다
- 이름순에서 한글이 영문보다 앞인 것은 한국어 정렬의 기본 순서라 규약 8에 맞는 것으로 판정했다
- 에러 수정 횟수: 자체 검사 3회(상한). 더 필요하면 개발자 승인을 받는다
