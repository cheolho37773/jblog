# M4-U8c 미디어 검색 API: 파일 이름 `q` (Issue #309, 공유 계약)

- 마일스톤: M4 · 이슈: #309 · 브랜치: `contract/M4-U8c-media-search` (`dev` `50bebafc`에서 생성)
- 실행 방식: **공유 계약 변경(OpenAPI)**, 서브에이전트 조합 — test-engineer(테스트 선작성) → backend-dev(DTO·서비스·OpenAPI·생성 타입) → test-engineer(독립 검증)
- 참여 역할: test-engineer, backend-dev
- 이유: 화면(M4-U8d)이 쓸 요청 형식을 먼저 고정한다(협업 §5.3-a). 받은 쪽 안에서만 거르면 다른 쪽의 파일을 찾지 못한다
- 개발자 결정(2026-12-30, G2): "미디어검색기능도 추가"
- 난도·모델: 낮음 → Sonnet
- 계약 기준: `backend/openapi.json`(`GET /api/admin/media` 쿼리), `frontend/src/generated/**` @ `dev` `50bebafc`
- 참조: 백엔드 v0.5.8 §4.4 Media 행·§5.5 검색, 같은 방식의 앞 작업 `docs/work/M3/tasks/M3-12c0.md`(`unused`), 글 목록 `q`(`backend/src/modules/admin-posts/admin-post-queries.ts`), LIKE 이스케이프(`backend/src/modules/media/media.service.ts`의 `escapeLike`, `backend/src/modules/posts/search.service.ts`의 `escapeLikePattern`)
- 쓰기 범위
  - test-engineer: `backend/test/**`(`support/**`·`setup*.ts` 제외), `backend/src/**/*.spec.ts`
  - backend-dev: `backend/src/**`(spec 제외), `backend/openapi.json`, `frontend/src/generated/**`(둘 다 생성 명령으로만)
- 실행 명령: `pnpm --filter @jblog/backend test` · `test:e2e` · `pnpm test:integration` · `pnpm contract:check` · `pnpm verify`. DB 테스트는 로컬 테스트 DB만
- 중간 보고 조건: 규약과 다르게 가야 하거나, 기존 테스트가 이 변경으로 깨지면 멈춘다
- 하지 말 것: Prisma 스키마·마이그레이션·인덱스 추가(파일 수가 적어 필요 없다), 저장된 파일 이름이나 업로드 처리 변경, 글 목록·공개 검색의 동작 변경, 프론트 화면 코드(M4-U8d), `.env*` 읽기, Docker 컨테이너·볼륨 생성, `git config` 변경, 개발자 서버·포트(3000·4000·4100) 사용

## 동작 규약

| # | 항목 | 규약 |
|---|---|---|
| 1 | 쿼리 | `GET /api/admin/media`에 선택 쿼리 `q`(문자열). 원래 파일 이름(`originalName`)의 부분 일치, 대소문자 무시 |
| 2 | 공백 | 앞뒤 공백은 지운다. 빈 값·공백뿐이면 거르지 않는다(글 목록 `q`와 같다). 가운데 공백은 그대로 찾는다. 최소 길이는 없다 |
| 3 | 특수 문자 | `%`·`_`·`\`는 글자 그대로 찾는다. Prisma `contains`가 대신 처리한다고 가정하지 말고 테스트로 확인한다 |
| 4 | 한글 조합 형태 | 저장된 이름이 NFC든 NFD든 찾는다. 검색어를 NFC·NFD 두 형태로 만들어 **둘 중 하나라도** 맞으면 된다. 저장된 값과 응답의 `originalName`은 그대로 둔다. NFD 이름은 자모 단위로 비교되어 "가"로 "각"이 함께 나올 수 있다(허용) |
| 5 | 함께 쓰기 | `kind`·`unused`·`page`·`size`와 모두 함께 쓴다(모두 만족). `totalItems`·`totalPages`도 같은 조건으로 센다. 정렬은 기존(최신순) 그대로 |
| 6 | 찾지 않는 것 | 저장 경로·UUID·MIME은 찾지 않는다. `photo.png`는 저장 파일이 `.webp`여도 원래 이름 `png`로 찾는다 |
| 7 | 거부 | 같은 이름을 두 번 보내(`q=a&q=b`) 문자열이 아니면 `400 VALIDATION_FAILED`(메시지에 `q`). 비로그인 401 |
| 8 | 회귀 | `q` 생략은 지금과 같은 결과. 응답 형식은 바꾸지 않는다 |
| 9 | 계약 | `MediaListQueryDto`에 `q?: string`(설명 "원래 파일 이름 검색어"). `openapi.json`·생성 타입을 명령으로 갱신하고 `pnpm contract:check`가 통과해야 한다 |
| 10 | 구현 | 값은 바인딩으로만 넘긴다. LIKE 이스케이프 함수를 새로 하나 더 만들지 않는다(있는 것을 쓰고, 옮길 때는 동작을 바꾸지 않는다) |

## 테스트 대상 인터페이스

| 진입점 | 동작 |
|---|---|
| HTTP `GET /api/admin/media?q=…`(관리자 쿠키, `backend/test/fixtures/media-app.ts`의 `seedMedia({ originalName })`) | 규약 1~8. `items`의 id 목록·순서, `totalItems`·`totalPages` |
| 계약 | `openapi.json`의 `GET /api/admin/media`에 `q`(query, string, 선택, 설명), 생성 타입 쿼리에 `q?: string`. 기존 `openapi-media-unused.e2e-spec.ts` 방식 |

## 필수 검증

- 성공
  - [x] 앞·가운데·확장자 부분 일치, 대소문자 무시, 한글, 가운데 공백
  - [x] `%`·`_`·`\`가 글자 그대로(그 글자가 없는 이름은 나오지 않음)
  - [x] NFD로 저장된 이름을 NFC로, NFC로 저장된 이름을 NFD로 찾기. 응답의 이름은 저장된 그대로
  - [x] 실제 업로드로 저장한 한글 이름도 찾기
  - [x] `kind`·`unused`·`page`·`size`와 함께, 걸러진 수 기준 `totalItems`·`totalPages`, 최신순
  - [x] 결과 없음은 빈 쪽
- 거부
  - [x] `q` 두 번은 400, 비로그인 401
- 회귀
  - [x] `q` 생략·빈 값·공백뿐은 기존 결과와 같음. 저장 경로·UUID로는 찾지 않음
  - [x] 기존 미디어·글 검색 테스트
  - [x] `contract:check`, `pnpm verify`, 통합 테스트, E2E·풀스택(④에서 로컬 통과, CI에서 다시 확인)

## 인계 노트

### ① 테스트 선작성 (test-engineer)

- 파일
  - `backend/test/media-search.int-spec.ts` — 통합 31개(실제 PostgreSQL, `createMediaHarness`·`seedMedia`)
  - `backend/test/openapi-media-search.e2e-spec.ts` — 계약 5개(openapi.json·생성 타입)
- 통합 31개 구성: 부분 일치 6(앞·가운데·확장자, 대소문자, 한글, 가운데 공백, 앞뒤 공백, 한 글자, 결과 없음) · 특수 문자 4(`%`·`_`·`\`·섞임, 와일드카드라면 걸릴 이름을 함께 시드) · NFC/NFD 5 · 실제 업로드 2(한글 이름, `photo.png`→`.webp` 저장 후 `png`로 찾기) · 함께 쓰기 6(정렬·totalItems, page·size, kind 2종, unused, usageCount) · 경로·UUID·MIME 미검색 1 · 거부 2 · 회귀 5(생략·빈 값·공백뿐 3, 빈 q+kind·page, 응답 형식)
- 실행 결과(구현 전)
  - 통합: 31개 중 28 실패·3 통과. 실패 27개는 모르는 쿼리 `q`로 `400`(기대 200), 1개(`q` 두 번)는 400이지만 메시지가 값 검증이 아니라 `should not exist`라서 실패. 이슈 없이 의도한 이유
  - 계약: 5개 중 3 실패(openapi에 `q` 없음, 설명 없음, 생성 타입에 `q?: string` 없음)·2 통과(기존 쿼리 유지)
  - 기존 `media-unused-filter`·`media-list-delete` 통합과 `openapi-media-unused` 계약 테스트는 통과
- 지금도 통과하는 새 테스트와 이유
  - NFC≠NFD 시드 확인: 구현과 무관한 문자열 단언
  - 비로그인 `q=photo` 401: 가드가 쿼리 검증보다 먼저
  - `q` 생략은 기존과 같음: 쿼리가 없으면 현재 동작 그대로(회귀 고정용)
  - 계약의 기존 쿼리 유지 2개: 회귀 고정용
- 가정
  - `\`가 든 이름은 업로드 경로(`cleanOriginalName`이 `\`·`/`로 자름)로는 만들 수 없어 DB에 직접 시드
  - `q` 두 번의 400 메시지는 `\bq\b`를 포함하고 `should not exist`가 아니어야 한다(앞 작업과 같은 방식)
  - NFD "가"→"각" 허용은 `toContain`으로만 확인(나오지 않아도 되는 쪽은 단언 안 함)
  - 필수 검증 체크박스는 체크하지 않았다(독립 검증 단계에서 체크)

### ② 구현 (backend-dev)

- 바꾼 파일
  - `backend/src/modules/media/dto/media.dto.ts` — `MediaListQueryDto.q?: string`(설명 "원래 파일 이름 검색어")
  - `backend/src/modules/media/media.service.ts` — `originalNameFilter`: 앞뒤 공백 제거, 비면 거르지 않음, 검색어를 NFC·NFD로 만들어 `OR`(같으면 하나), 기존 `escapeLike` 재사용
  - `backend/openapi.json`, `frontend/src/generated/api-types.ts` — `pnpm --filter @jblog/backend openapi:generate`·`pnpm gen:api-types`로 생성. 이 변경 외 차이 없음
- `contains` 이스케이프 확인: **Prisma `contains`(insensitive)는 `%`·`_`·`\`를 이스케이프하지 않는다**(통합 테스트가 와일드카드로 동작해 실패). 그래서 기존 `escapeLike`를 거쳐 `contains`에 넘긴다(Postgres LIKE 기본 이스케이프 문자가 `\`). 새 함수는 만들지 않았다
- 검사 결과
  - 백엔드 단위 13 스위트 300 통과, `test:e2e` 22 스위트 1128 통과
  - `test:integration`: 89 스위트 중 88 통과, 2462/2464 통과. 실패 2개는 아래 "테스트 수정 요청"
  - 계약 생성 후 차이는 `q` 추가뿐. `pnpm verify`는 커밋 전이라 contract:check의 git diff에서만 실패(lint 오류 0)
- 테스트 수정 요청(test-engineer)
  - `media-search.int-spec.ts`의 NFD→NFC·NFC→NFD 두 테스트: 미끼 이름 `영문 보고서.png`(NFC)가 검색어 `보고서`를 그대로 포함해 NFC 검색에 당연히 맞는다. NFD 검색 테스트도 NFD 검색어가 NFC 이름에도 맞아야 하는 규약 4와 같은 이유로 미끼가 결과에 나온다. 미끼를 검색어와 겹치지 않는 이름으로 바꿔야 한다
- 에러 수정 횟수: 1회(Prisma `contains`가 이스케이프하지 않음 → `escapeLike` 적용). 테스트 오류는 고치지 않고 보고

### ③ 독립 검증 (test-engineer)

- 고친 테스트: `media-search.int-spec.ts` 미끼 이름 `영문 보고서.png`(검색어 "보고서"를 포함)를 `english-notes.png`로 바꿨다. 확인 내용(NFC·NFD 교차 검색, 응답 이름 보존)은 그대로다
- 더한 테스트(통합 5개, 총 36개): 특수 문자+NFD 한글 혼합 검색어(NFC·NFD 검색어 둘 다), `q`·`kind`·`unused` 셋 함께(이름 OR 조건이 다른 조건을 풀지 않음), NFD 이름+`kind`·`unused`, 5000자 검색어(오류 없이 빈 결과), 이름 전체와 같은 긴 검색어
- 규약 대조: 1~8은 통합 테스트로, 9는 계약 테스트·`contract:check`로 확인. 10(바인딩만 사용·이스케이프 함수 재사용)은 diff를 읽어 확인했다(`escapeLike` 재사용, 새 함수 없음, Prisma `contains`에 값 전달)
- 실행 결과(전부 통과)
  - `media-search` 36/36
  - `pnpm test:integration` 89 스위트 2469 통과
  - 백엔드 단위 13 스위트 300 통과, `test:e2e` 22 스위트 1128 통과
  - `pnpm contract:check` 통과, `pnpm verify` 통과
- 구현 결함: 없음. 결함 주입은 하지 않았다(구현 파일 수정은 쓰기 범위 밖이라 오케스트레이터가 판단)
- 실행하지 않은 것: Playwright E2E·풀스택, CI. 그 줄은 체크하지 않았다

### ④ 오케스트레이터 확인

- 결함 주입 9가지(`media-search` 통합만 실행, 모두 되돌림): 공백 지우기 없음, NFD 없음, NFC 없음, 이스케이프 없음, 대소문자 구분, 앞부분만 일치, `kind`·`unused` 조건 풀림, 저장 경로도 검색, 개수를 거르지 않음. 모두 잡았다
- 깨끗한 클론(`36967590`): `pnpm install --frozen-lockfile`, `pnpm verify`, `pnpm test:e2e`(3,099건), 백엔드 없는 프론트 Docker 빌드 통과. 주 작업 폴더에서 풀스택 E2E 124건 통과. 백엔드 Docker 빌드는 CI에서 확인한다
- 이 PR에 후속 작업 M4-U8e·U8f(미디어 사용처 보기, 2026-12-30 G2)의 기획도 담았다
- 에러 수정 횟수: 자체 검사 1
