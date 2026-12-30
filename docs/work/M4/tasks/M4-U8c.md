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
  - [ ] 앞·가운데·확장자 부분 일치, 대소문자 무시, 한글, 가운데 공백
  - [ ] `%`·`_`·`\`가 글자 그대로(그 글자가 없는 이름은 나오지 않음)
  - [ ] NFD로 저장된 이름을 NFC로, NFC로 저장된 이름을 NFD로 찾기. 응답의 이름은 저장된 그대로
  - [ ] 실제 업로드로 저장한 한글 이름도 찾기
  - [ ] `kind`·`unused`·`page`·`size`와 함께, 걸러진 수 기준 `totalItems`·`totalPages`, 최신순
  - [ ] 결과 없음은 빈 쪽
- 거부
  - [ ] `q` 두 번은 400, 비로그인 401
- 회귀
  - [ ] `q` 생략·빈 값·공백뿐은 기존 결과와 같음. 저장 경로·UUID로는 찾지 않음
  - [ ] 기존 미디어·글 검색 테스트
  - [ ] `contract:check`, `pnpm verify`, 통합 테스트, E2E·풀스택(CI)

## 인계 노트
