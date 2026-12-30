# M4-U8f 관리자 미디어 상세의 사용처 보기·이동 (Issue #315)

- 마일스톤: M4 · 이슈: #315 · 브랜치: `feat/M4-U8f-media-usages` (`dev` `73302922`에서 생성)
- 실행 방식: 서브에이전트 조합 — test-engineer(테스트 선작성) → frontend-dev(구현) → test-engineer(독립 검증) → 오케스트레이터(화면 확인)
- 참여 역할: test-engineer, frontend-dev
- 난도·모델: 보통 → Sonnet
- 계약 기준: `GET /api/admin/media/{id}/usages`(M4-U8e, `backend/openapi.json` @ `73302922`). API 변경 없음
- 참조: 백엔드 v0.5.10 §5.5 "사용처 보기", 프론트 v0.7.20 §7.2 "미디어", UI v0.6.25 §7.8. `docs/work/M4/tasks/M4-U8a.md` 규약 14~18(크게 보기)은 아래에서 바꾸는 것 말고는 그대로다
- 쓰기 범위
  - test-engineer: `frontend/src/**/*.spec.{ts,tsx}`, `frontend/e2e/**`(기준 이미지 제외), `frontend/test/**`
  - frontend-dev: `frontend/src/features/admin-media/**`, `frontend/src/lib/media/media-api.ts`
  - 오케스트레이터: 문서
- 실행 명령: `pnpm --filter @jblog/frontend test`, `pnpm verify`, `pnpm test:e2e`(시각 회귀 제외)
- 중간 보고 조건: 규약과 다르게 가야 하거나 다른 파일을 고쳐야 하면 멈춘다. 자체 검사 에러 수정은 이 작업 전체에서 3회까지다
- 하지 말 것: API·생성 타입·토큰·의존성 변경, 카드의 사용처 개수 표시 변경, 영상(보류), 편집 화면 쪽 변경, 시각 회귀 로컬 실행, 기준 이미지 수정, 기획 문서 수정, `.env*` 읽기, `git config` 변경, 개발자 서버·포트(3000·4000) 사용(E2E 픽스처 4100은 비어 있을 때만), Docker 볼륨 삭제·임시 DB 컨테이너

## 필요 토큰·부품 (모두 있음)

`text-h4`, `text-b4-medium`, `text-b5`, `strong`·`body`·`muted`·`primary`, `admin-line`, `bg-subtle` / `StatusTag`, `AdminButton`, `AdminIconButton`, `AdminIconLink` / `FileText`

## 테스트 대상 인터페이스

- `lib/media/media-api.ts`: `MediaUsageItem` 타입, `fetchMediaUsages(id: string): Promise<MediaUsageItem[]>`(응답의 `items`, 실패는 `MediaApiError`). `MediaApiError`의 `usages`는 더 쓰지 않으므로 지운다(`isInUse`는 그대로)
- `features/admin-media/lib/usage-target.ts`의 `usageTargetOf(usage: MediaUsageItem): { kind: string | null; name: string; href: string | null }`
- `features/admin-media/components/MediaUsageList.tsx`의 `MediaUsageList({ mediaId })`: 제목 없이 상태와 목록만. `ul` 이름 "사용처"
- `MediaPreviewDialog({ items, initialId, onClose })`: `h3` "사용처"가 붙은 `region` "사용처"가 더해진다. 문서도 받는다
- `MediaCardList`: 문서 미리보기 칸이 버튼 "<파일 이름> 상세 보기"가 된다. 이미지는 "<파일 이름> 크게 보기" 그대로

## 동작 규약

### 사용처 목록 (`MediaUsageList`)

1. 이름과 이동

| `ownerType` | 종류 표시(`StatusTag`, 점 없음) | 이름 | 이동 |
|---|---|---|---|
| `post` | 글 | `title` | `/admin/posts/{postId}` |
| `post_draft` | 수정본 | `title` | `/admin/posts/{postId}` |
| `project` | 프로젝트 | `title` | `/admin/projects/{ownerId}` |
| `experience` | 경력 | `title` | `/admin/experiences` |
| `profile` | (없음) | 프로필 | `/admin/profile` |

2. **없어진 대상**: 프로필이 아닌데 `title`이 `null`이면 종류 표시와 "삭제된 항목"을 보이고 링크로 만들지 않는다
3. 순서는 API가 준 그대로다. 이름이 길면 줄바꿈하고 넘치지 않는다. 링크의 접근 가능한 이름은 이름만이다
4. 상태: 불러오는 중 "사용처를 불러오고 있습니다…"(`role="status"`), 없음 "사용하는 곳이 없습니다.", 실패 "사용처를 불러오지 못했습니다."(`role="alert"`)와 버튼 "다시 시도". `404`는 "이미 삭제된 파일입니다."이고 다시 시도가 없다. `401`은 로그인으로 보내는 중이라 아무것도 보이지 않는다
5. 창을 열거나 다른 파일로 옮길 때마다 새로 조회한다(다른 화면에서 고치고 돌아온 뒤 옛 목록이 남지 않게). 앞 파일의 응답이 늦게 와도 지금 파일의 목록을 덮지 않고, 앞 파일의 목록이 새 파일 이름 옆에 보이지 않는다
6. "다시 시도"를 누르면 다시 조회하는 동안 버튼은 `aria-disabled`로 남는다. 성공해서 버튼이 사라질 때 포커스가 버튼에 있었다면 창(또는 삭제 안내)의 사용처 영역으로 옮긴다(`body`로 잃지 않는다)

### 상세 창

7. 사용처 영역: 1024 이상은 미리보기 오른쪽 280 폭, 미만은 미리보기 아래. 길면 그 영역 안에서만 스크롤하고 창과 이미지는 밀려나지 않는다. 영역이 좁아져도 이미지는 비율을 지켜 다 보인다. 375×667에서도 이미지 자리가 창 높이의 40% 이상이다
8. 문서: 문서 탭의 카드에서도 창을 연다. 미리보기 자리에 `FileText`와 "PDF"를 둔다. 이전·다음 이름은 "이전 문서"·"다음 문서"이고 보고 있는 쪽의 문서 안에서 옮긴다. 다운로드·주소 복사·닫기·"n / 전체"는 이미지와 같다. 크기 줄은 크기만 쓴다
9. 사용처를 불러오지 못해도 미리보기·다운로드·주소 복사·이동은 그대로 쓴다
10. 화살표 키: 포커스가 사용처 영역 안에 있으면 파일을 옮기지 않는다(누르려던 링크가 사라지지 않게). 그 밖은 지금 그대로다
11. DOM·Tab 순서: 다운로드 → 주소 복사 → 닫기 → 이전 → 다음 → 사용처. Tab은 창 안에서 돈다
12. 사용처를 누르면 같은 탭에서 이동한다. 뒤로 가면 미디어 목록의 조건(탭·검색어·쪽)이 그대로다(창은 닫힌 채)

### 삭제 거부

13. `409 MEDIA_IN_USE`면 `role="alert"`에 지금 문구 "사용 중인 파일이라 삭제할 수 없습니다. 아래 사용처에서 먼저 빼 주세요."를 두고, 그 **아래에**(alert 밖) 그 파일의 `MediaUsageList`를 보인다. "글 #12"처럼 번호로 적던 것은 없앤다. 다른 삭제 실패 문구와 안내가 지워지는 때는 그대로다
14. 카드의 "사용 N곳"·"미사용"은 그대로다. 상세의 수가 더 많을 수 있다(백엔드 §5.5 안전장치)

### 공통

15. 터치 영역 44, axe serious·critical 0, 320에서 가로 넘침 없음

## 테스트 정리 (test-engineer)

- 가짜 서버(`e2e/fixtures/server.ts`, `test/admin/media-library-harness.tsx`, `e2e/helpers/media-library.ts`)에 사용처 조회를 더한다. 시험 도구의 `usages`는 `title`·`postId`를 선택으로 받는다. 409 본문은 지금처럼 `ownerType`·`ownerId`만 준다
- "글 #번호"와 `MediaApiError.usages`를 전제로 한 검사를 새 규약으로 고친다(약하게 만들지 않는다). "문서는 누를 수 없다"를 전제로 한 검사도 고친다
- 미디어 화면을 여는 **다른** 스펙(경력·프로젝트·프로필·풀스택)도 함께 확인한다
- 풀스택 E2E: 실제 서버에서 올린 이미지를 글에 넣고, 상세 창에서 글 제목을 눌러 편집 화면으로 가는 흐름 하나
- 새 E2E는 모든 폭 × 테마를 곱하지 않는다. 바뀌는 기준 이미지는 없어야 한다

## 필수 검증

- 성공
  - [x] 다섯 종류의 이름·종류 표시·이동 주소
  - [x] 문서 상세 창, 이전·다음, 다운로드·주소 복사
  - [x] 삭제 거부 안내의 사용처
  - [x] 사용처를 눌러 이동하고 뒤로 가면 조건 유지
- 거부·회귀
  - [x] 사용처 없음, 없어진 대상, 실패·다시 시도·404·401
  - [x] 파일을 옮길 때 늦은 응답, 열 때마다 새로 조회
  - [x] 화살표 키와 포커스, 다시 시도 뒤 포커스
  - [x] 긴 이름·많은 사용처(30개)·작은 화면에서 배치(1440·1024·768·375·320)
  - [x] 크게 보기·올리기·검색·삭제의 기존 동작
  - [x] 가로 넘침 없음, axe 위반 없음, 터치 영역 44
  - [x] `pnpm verify`, E2E, 풀스택 E2E

## 인계 노트

### ① 테스트 선작성 (test-engineer)

**새 파일과 개수** (모두 구현 전이라 의도한 이유로 실패)

| 파일 | 개수 | 실패 이유 |
|---|---|---|
| `frontend/src/features/admin-media/lib/usage-target.spec.ts` | 12 | 모듈 없음 |
| `frontend/src/features/admin-media/components/MediaUsageList.spec.tsx` | 16 | 모듈 없음 |
| `frontend/src/features/admin-media/components/MediaPreviewDialog.usages.spec.tsx` | 17 (13 실패, 4 통과) | region "사용처"·이전/다음 문서·PDF 칸 없음. 통과 4건은 이미지 창 이름 유지·문서 다운로드/복사·문서 1개 등 회귀 보호 |
| `frontend/src/lib/media/media-api.usages.spec.ts` | 5 | `fetchMediaUsages` 없음 |
| `frontend/e2e/admin-media-usages.spec.ts` | 26 (25 실패, 1 통과) | 사용처 region 없음. 통과 1건은 375×667 이미지 40%(구현 전엔 영역이 없어 이미지가 다 차지함 — 구현 후 의미가 생김) |
| `frontend/e2e/fullstack/admin-media.spec.ts` ④ | +1 | 문법·타입만 확인, 실행은 독립 검증 |
| `frontend/test/fixture-server.spec.ts` (사용처 조회 흉내) | +6 | 통과(가짜 서버 시험) |

**가짜 서버**: `e2e/fixtures/server.ts`(GET `/api/admin/media/:id/usages`, 시험 도구 `usages`의 `title`·`postId` 선택, 409 본문은 `ownerType`·`ownerId`만), `test/admin/media-library-harness.tsx`(`usagesById`·`onUsages`·`usageItem`), `e2e/helpers/media-library.ts`(`mockUsages`·`usageRegion`·`usageSeed`).

**고친 기존 테스트와 이유** (검사 강도는 낮추지 않음)
- `MediaLibrary.spec.tsx` 삭제 409: "글 #12" 목록을 alert 안에서 보던 것 → alert는 안내 문구만, 그 아래(alert 밖)에 사용처 조회의 이름·링크. 실패·409 아닌 실패·포커스 시험 3건 추가
- `MediaLibrary.codex-r1.spec.tsx`: "글 #12" 링크 확인 → 사용처 조회의 이름 링크가 보였다가 조건 변경 때 목록째 사라지는지
- `MediaCardList.spec.tsx`·`MediaLibrary.preview.spec.tsx`·`admin-media-layout.spec.ts`: "문서는 누를 수 없다" → 문서 칸이 "<이름> 상세 보기" 버튼(크기·16:9 그대로)
- `media-api.manage.spec.ts`: `MediaApiError.usages` 검사 → `usages` 속성이 없음을 확인(더 엄격). `isInUse`는 그대로
- `media-format.spec.ts`: `usageLabel` 검사 삭제(함수가 없어짐, 대체는 `usage-target.spec.ts`)
- `MediaPreviewDialog.spec.tsx`: 창 안에 사용처 영역이 생겨 QueryClient·가짜 응답 추가(검사 내용 그대로)
- `e2e/admin-media.spec.ts` 409, `e2e/fullstack/admin-media.spec.ts` ①: "글 #번호" → 제목 링크
- 다른 스펙(경력·프로젝트·프로필·이미지 선택 창)은 업로드·목록만 쓰고 사용처 조회를 쓰지 않아 변경 없음

**실행 결과** (구현 전 빌드 `.next` 기준)
- 단위(`vitest run` 전체): 5833 통과, 60 실패 — 전부 위 새·고친 테스트가 구현 없음 이유로 실패(9개 파일). 나머지 기존 테스트 통과
- E2E prod(미디어 6개 스펙 + 새 스펙): 기존 127 통과, 실패는 고친 2건(문서 카드·409)뿐
- 새 `admin-media-usages.spec.ts`: 25 실패(사용처 region 없음, 로그인 이동 1건은 사용처 요청이 없어서)·1 통과
- tsc·eslint·prettier 통과. 기준 이미지·시각 회귀 변경 없음

**가정·모호한 점**
- 목록 DOM: `li` 안에 `StatusTag`(종류)와 이름 링크. 이름 텍스트 모양은 `종류 이름`(공백 무시)로 확인
- 종류 표시: 글=`글`, 작업본=`수정본`, 프로젝트=`프로젝트`, 경력=`경력`(규약 1 표 그대로)
- 사용처 목록 컴포넌트는 react-query 유무와 무관하게 시험하되 `QueryClientProvider`로 감싼다
- 다시 시도 뒤 포커스: 창은 "region 안(또는 그 자체)"로 확인. 삭제 안내 쪽 "사용처 영역"은 요소가 지정돼 있지 않아 `body가 아님`만 확인
- "터치 영역 44"는 사용처 링크 자체의 높이 ≥ 44로 확인(행이 아니라 링크)
- 규약 7 "이미지 자리 40%"는 세로로 긴 SVG(600×1200)를 써서 이미지 요소 높이 = 자리 높이로 본다
- 409 후 사용처 조회 횟수는 정확히 1회로 못 박지 않음(목록 무효화로 다시 조회될 수 있음)

#### ①에 대한 오케스트레이터 판정

- 터치 영역 44는 **사용처 링크 자체**의 높이로 본다
- 삭제 안내에도 `region` "사용처"(`h3` 없이 이름만)를 두고 그 안에 `MediaUsageList`를 넣는다. 다시 시도 뒤 포커스가 갈 곳이다
- 이미지 자리 40%는 창 높이 기준이며, 세로로 긴 이미지의 높이로 재는 방식을 인정한다
- `MediaUsageList`는 409 뒤 목록 무효화로 다시 조회될 수 있다(1회 이상). 다시 조회하는 동안 이미 보이던 같은 파일의 목록은 그대로 둔다

### ② 구현 (frontend-dev)

**바꾼 파일**: `lib/media/media-api.ts`(`MediaUsageItem`·`fetchMediaUsages` 추가, `MediaApiError.usages`·`usagesOf` 삭제), `features/admin-media/lib/usage-target.ts`(새), `components/MediaUsageList.tsx`(새), `MediaPreviewDialog.tsx`(사용처 영역·문서 모드·화살표 예외), `MediaCardList.tsx`(문서 칸 버튼), `MediaLibrary.tsx`(409 안내를 alert + 아래 `region` "사용처"로, 열기는 같은 종류끼리), `lib/media-format.ts`(`usageLabel` 삭제).

**판단한 점**
- 쿼리 키 `[...MEDIA_QUERY_KEY, 'usages', mediaId]`, `gcTime: 0`·`staleTime: 0`. QueryClient 기본 staleTime은 0이지만, 쓰이지 않는 동안 캐시에 남으면 다시 열 때 옛 목록이 잠깐 보이므로 gcTime 0으로 맞췄다. `keepPreviousData`는 쓰지 않는다. 409 뒤 목록 무효화로 다시 조회돼도 같은 파일의 보이던 목록은 그대로다.
- 다시 시도 중에는 react-query 상태가 pending으로 바뀌어 버튼이 사라지므로 `retrying` 상태로 붙잡아 `aria-disabled`로 남긴다. 버튼에 포커스가 있었다면 성공 뒤 목록 컴포넌트의 바깥 div(`tabIndex=-1`, 사용처 영역 안)로 포커스를 옮긴다.
- 화살표 키: `target.closest('[data-usage-area]')`이면 창이 파일을 옮기지 않는다.
- 이동 주소는 `postId`·`ownerId`로만 만들고 프로젝트 `ownerId`는 `encodeURIComponent`한다. 글·수정본인데 `postId`가 null이면 링크 없이 이름만 보인다.
- 사용처 링크 색은 `text-primary`가 라이트에서 대비 4.37이라 axe가 막아 `text-primary-text` 토큰을 쓴다.
- 배치: DOM 하나, `laptop:flex-row`로 오른쪽 280, 미만은 아래(`max-h-[28dvh]`, 안에서만 스크롤). 카드 모양·클래스는 그대로(문서 칸만 `<div>` → 같은 클래스의 `<button>`).

**검사 결과**: 단위 전체 304 파일 5893 통과, tsc·eslint·prettier 통과, E2E prod `admin-media*`·`admin-axe`·`admin-layout-overflow`·`admin-rule-compliance`·`admin-image-picker` 440 통과(새 `admin-media-usages` 26 포함), `pnpm verify` 통과.

**에러 수정 횟수**: 3회 중 2회 사용(eslint refs·max-params 1회, axe 대비 1회).

### ③ 화면 확인·코드 리뷰 보완 (오케스트레이터)

- 1440·1024·768·375·320, 사용처 없음·30개, 문서, 삭제 거부, Light·Dark를 찍어 배치를 확인했다
- `MediaUsageList` 보완
  - 다시 시도 중에 다른 파일로 옮기면 앞 파일의 실패 상태가 새 파일에 남았다 → 파일 id를 key로 줘 상태를 새로 시작한다
  - 다시 시도의 결과가 404여도 버튼이 사라지므로 포커스를 사용처 영역으로 옮긴다
  - 다시 시도가 또 실패한 뒤 저절로 재조회에 성공해도, 다른 곳에 있는 포커스는 빼앗지 않는다
  - 제목이 두 줄이면 종류 표시가 앞 항목에 붙어 보였다 → 항목 사이에 선을 넣었다
- 후속(M4-U9): 768 이상에서 이전·다음 버튼이 이미지 세로 가운데가 아니라 위쪽에 있다(M4-U8a부터 같음)

### ④ 독립 검증 (test-engineer)

**규약별 근거** (구현을 규약마다 따로 읽고 시험과 대조)
- 1~4 이름·이동·없어진 대상·상태: `usage-target.spec.ts` 12, `MediaUsageList.spec.tsx`, E2E "다섯 종류…"·상태 묶음(401 포함)
- 5 열 때마다 새 요청·늦은 응답: 쿼리 키에 파일 id, `gcTime: 0`을 읽고 확인. 목록·상세 창·`MediaLibrary.preview.spec`(닫았다 다시 열면 조회 2회)·E2E에서 시험(늦은 성공·늦은 실패 둘 다)
- 6 다시 시도: `aria-disabled` 유지, 성공·404 뒤 포커스 이동, 포커스가 다른 곳이면 빼앗지 않음(아래 새 시험)
- 7 배치: E2E 1440·1024·768·375·320에서 30개·긴 이름, 1024 이상 280 폭·미만 아래, 375×667 이미지 자리 40%
- 8~9 문서·실패해도 동작: 창 단위·`MediaLibrary.preview`·E2E
- 10 화살표: 링크·다시 시도 버튼에서 안 옮기고 밖에서는 옮김(단위·E2E). 11 Tab 순서·순환: 단위(DOM 순서)·E2E(Tab 순환). 12 뒤로 가기: E2E(탭·검색어·쪽 유지, 창 닫힘)
- 13 삭제 거부: 안내는 alert에 문구만, 사용처는 alert 밖 아래, "글 #번호" 없음, 사용처 조회 실패·포커스·409 아닌 실패에는 목록 없음. 안내가 지워지는 때는 `codex-r1` 스펙이 그대로 통과(구현 diff에서 지우는 코드는 바뀌지 않음)
- 15 터치 44·axe·320 가로 넘침: E2E

**더한 시험**: `MediaUsageList.spec.tsx` +3(보완 세 가지)
- 다시 시도 중 다른 파일로 옮기면 앞 파일의 실패·버튼이 새 파일에 남지 않고, 앞 파일의 늦은 실패도 덮지 않는다
- 다시 시도 결과가 404여도 버튼에 있던 포커스가 사용처 영역(body 아님)으로 간다
- 다시 시도가 또 실패하고 포커스를 다른 곳으로 옮긴 뒤 재조회가 성공해도 포커스를 빼앗지 않는다

**고친 시험(①이 놓친 것)**: `e2e/fullstack/admin-experiences.spec.ts`·`admin-projects.spec.ts`의 ③은 삭제 거부 alert 안에서 "경력"·"프로젝트"를 찾았다. 지시서 ①은 "다른 스펙은 사용처 조회를 쓰지 않는다"고 했지만 이 둘은 409 안내를 확인한다. 규약 13에 맞춰 alert는 안내 문구만 보고, 종류·이름·이동은 region "사용처"에서 확인하도록 고쳤다(약하게 만들지 않고 링크 주소까지 확인).

**결과**
- 단위 전체: 304 파일 5896 통과(0 실패) — 구현 때 5893에서 +3
- `pnpm verify`: 종료 코드 0(백엔드 단위 300, 백엔드 통합 1157, 프론트 5896, 빌드·API 타입 일치)
- `pnpm test:e2e` prod(시각 회귀·design-review·components 제외): 2773 통과, 0 실패
- 새 `admin-media-usages.spec.ts` 26개 ×5 반복: 130 통과(불안정 없음)
- `pnpm test:e2e:fullstack`: 처음 124 중 2 실패(위의 고친 시험, 실패로 3 미실행), 고친 뒤 126 통과·0 실패(새 ④ 포함)
- 고친 파일의 prettier·eslint·tsc 통과

**발견한 문제**: 구현 결함 없음. 시험 쪽 누락 1건(위, 고침).

**확인하지 못한 것**: 시각 회귀(CI 전용, 기준 이미지 변경 없음 — 새 스타일이 기존 기준 이미지 화면에 영향이 없는지는 CI에서), 실제 브라우저 Safari·Firefox, 결함 주입(오케스트레이터 담당), 후속 M4-U9의 이전·다음 버튼 세로 위치.

**에러 수정 횟수**: 3회 중 사용 2회에 더해 이번 검증에서 0회(전체 2회 사용, 1회 남음). 실패한 풀스택 2건은 시험 수정이며 제품 코드는 바꾸지 않았다.


### ⑤ 결함 주입 (오케스트레이터)

- 조회·다시 시도·포커스·이동 주소·상세 창·삭제 안내에 결함 19가지를 하나씩 넣어 미디어 단위 테스트를 돌렸다. 처음에 15가지를 잡고 4가지를 놓쳤다
- 3가지(옛 목록이 잠깐 보임, 같은 파일의 목록이 떠 있을 때 새로 조회하지 않음, 주소 인코딩)는 시험을 더해 잡는다
- 1가지(상세 창에 다른 종류의 파일이 섞임)는 목록 API가 한 종류만 주므로 화면에서 생기지 않아 시험을 더하지 않았다
- 에러 수정 횟수: 자체 검사 3회(상한) — lint, 링크 색 대비, 풀스택 시험 2건의 옛 안내 형식(④는 횟수에 넣지 않았으나 자체 검사 실패 수정이라 1회로 센다)
