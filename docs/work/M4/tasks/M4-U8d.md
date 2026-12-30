# M4-U8d 관리자 미디어 검색 화면 (Issue #311)

- 마일스톤: M4 · 이슈: #311 · 브랜치: `feat/M4-U8d-media-search` (`dev` `b63b0528`에서 생성)
- 실행 방식: 서브에이전트 조합 — test-engineer(테스트 선작성) → frontend-dev(구현) → test-engineer(독립 검증) → 오케스트레이터(화면 확인·기준 이미지)
- 참여 역할: test-engineer, frontend-dev
- 난도·모델: 보통 → Sonnet
- 계약 기준: `GET /api/admin/media`의 `q`(M4-U8c, `backend/openapi.json` @ `b63b0528`). API 변경 없음
- 참조: 백엔드 v0.5.9 §5.5 검색, 프론트 v0.7.19 §7.2 "미디어", UI v0.6.24 §7.8. 본보기 `features/admin-posts/components/PostList.tsx`의 `TitleSearch`, `features/admin-posts/lib/list-query.ts`
- 쓰기 범위
  - test-engineer: `frontend/src/**/*.spec.{ts,tsx}`, `frontend/e2e/**`(기준 이미지 제외), `frontend/test/**`
  - frontend-dev: `frontend/src/features/admin-media/**`, `frontend/src/lib/media/media-api.ts`, `frontend/src/components/admin/ui/AdminSearchField.tsx`(새 파일), `frontend/src/features/admin-posts/components/PostList.tsx`(검색 칸을 공용 부품으로 바꾸는 것만)
  - 오케스트레이터: 문서, 기준 이미지(CI 생성물)
- 실행 명령: `pnpm --filter @jblog/frontend test`, `pnpm verify`, `pnpm test:e2e`(시각 회귀 제외)
- 중간 보고 조건: 규약과 다르게 가야 하거나 다른 파일을 고쳐야 하면 멈춘다. 자체 검사 에러 수정은 이 작업 전체에서 3회까지다
- 하지 말 것: 영상(보류), 사용처 보기(M4-U8f), 이미지 선택 창에 검색 넣기, API·토큰·의존성 변경, 시각 회귀 로컬 실행, 기준 이미지 직접 수정, 기획 문서 수정, `.env*` 읽기, `git config` 변경, 개발자 서버·포트(3000·4000) 사용(E2E 픽스처 4100은 비어 있을 때만), Docker 볼륨 삭제·임시 DB 컨테이너

## 필요 토큰·부품 (모두 있음)

글 목록 검색 칸이 쓰는 `text-b4`, `bg-surface`, `text-body`, `text-muted`, `text-input-placeholder`, `border-border-strong`, `rounded-admin-control`, 아이콘 `Search`

## 테스트 대상 인터페이스

- `components/admin/ui/AdminSearchField.tsx`의 `AdminSearchField({ label, value, onSearch, className? })`
  - `form[role=search]` 안에 `input[type=search]`. 접근 가능한 이름과 placeholder는 `label`. `value`는 주소의 검색어, `onSearch(q: string)`는 앞뒤 공백을 뺀 값으로 부른다
- `MediaLibrary()`: `searchbox` "파일 이름 검색"이 더해진다. 나머지 이름은 그대로
- `features/admin-media/lib/media-query.ts`: `MediaQuery`에 `q: string`. 주소 순서는 `kind`·`unused`·`q`·`page`
- `lib/media/media-api.ts`: `MediaListQuery`에 `q?: string`. 비면 쿼리에서 뺀다

## 동작 규약

1. **공용 검색 칸**: 글 목록의 `TitleSearch`를 `AdminSearchField`로 옮겨 두 화면이 같이 쓴다. 글 목록의 이름("제목 검색")·모양·동작은 바뀌지 않는다
2. **찾는 때**: 입력을 멈춘 뒤 300ms, Enter는 바로. Enter 뒤에 같은 검색이 한 번 더 나가지 않는다. 화면을 떠나면 예약된 검색은 나가지 않는다
3. **주소**: 검색어는 `q`에 담고 앞뒤 공백을 뺀다. 비면 주소에서 뺀다. 새로고침·뒤로·앞으로 가기에서 검색 칸의 글자와 목록이 주소를 따른다. 내가 치고 있는 글자는 늦게 바뀐 주소가 덮지 않는다
4. **조건 함께 쓰기**: 검색하면 1쪽으로 간다. 탭·"미사용만"·쪽을 바꿔도 검색어는 유지된다(탭·"미사용만"은 지금처럼 1쪽으로). 마지막 쪽 보정도 검색어를 유지한다
5. **늦게 나가는 검색**: 글자를 치고 300ms가 지나기 전에 탭이나 "미사용만"을 바꾸면, 예약된 검색은 **바뀐 조건에** 검색어를 더한다. 바꾼 탭·"미사용만"을 되돌리지 않는다. 글 목록에도 같게 적용한다
6. **결과 없음**: 검색어가 있으면 "검색 결과가 없습니다."("미사용만"과 함께여도 같다). 없으면 지금 문구 그대로
7. **안내**: 검색어가 바뀌면 이전 삭제 안내를 지운다(탭·쪽과 같다). 올리기 진행·실패 안내는 검색해도 남는다
8. **검색 중 올리기**: 성공이 1개 이상이고 끝났을 때 같은 탭이면, 올린 파일이 보이도록 검색어를 지우고 1쪽으로 간다("미사용만"은 유지). 검색 칸도 비워진다. 모두 실패했거나 401이거나 다른 탭이면 검색어를 그대로 둔다
9. **늦은 응답**: 앞 검색의 응답이 늦게 와도 지금 검색어의 목록을 덮지 않는다. 불러오는 동안은 지금처럼 이전 목록과 안내를 함께 보인다
10. **배치**: DOM·Tab 순서는 탭 → "미사용만" → 검색 칸. 1024 이상은 한 줄(검색 칸 폭 288, 오른쪽). 768은 탭과 "미사용만"이 한 줄, 검색 칸은 아랫줄 전체 폭. 768 미만은 세 줄. 320에서 넘치지 않는다
11. 검색 결과에서도 크게 보기·다운로드·주소 복사·삭제는 같다. 크게 보기의 이전·다음은 보고 있는 결과 안에서 움직인다

## 테스트 정리 (test-engineer)

- 가짜 서버들이 `q`를 거르게 한다: `e2e/fixtures/server.ts`(와 `test/fixture-server.spec.ts`), `test/admin/media-library-harness.tsx`, `e2e/helpers/media-library.ts`의 `mockMediaList`. 이름 부분 일치·대소문자 무시·NFC/NFD까지 서버(M4-U8c)와 같게 한다
- 풀스택 E2E에 실제 서버로 올린 한글 이름 파일을 검색해 찾는 흐름 하나를 더한다
- 미디어 화면을 여는 **다른** 스펙도 함께 확인한다(U8a에서 경력·프로젝트 풀스택을 놓쳤다)
- 새 E2E는 모든 폭 × 테마를 곱하지 않는다. 바뀌는 기준 이미지는 `admin-media` 10장뿐이고 `admin-posts`는 바뀌지 않아야 한다

## 필수 검증

- 성공
  - [x] 멈춘 뒤 검색·Enter 바로 검색, 주소·요청의 `q`, 1쪽으로 이동
  - [x] 탭·"미사용만"·쪽 이동과 함께, 새로고침·뒤로·앞으로 가기
  - [x] 한글(NFD 저장 포함), `%`·`&`·`#`·공백이 든 검색어
  - [x] 검색 결과에서 크게 보기·삭제, 검색 중 올리기
  - [x] 폭별 배치(1440·1024·768·375·320), 포커스 순서
- 거부·회귀
  - [x] 300ms 안에 탭·"미사용만" 바꾸기(미디어·글 목록), 늦은 응답, 화면 떠나기
  - [x] 결과 없음 문구, 조회 실패·401
  - [x] 글 목록 검색의 기존 동작과 모양, 미디어의 삭제·올리기·크게 보기
  - [x] 가로 넘침 없음, axe 위반 없음, 터치 영역 44
  - [x] `pnpm verify`, E2E, 풀스택 E2E

## 인계 노트

### ① 테스트 선작성 (test-engineer)

구현은 보지 않고 지시서 규약 1~11을 기준으로 썼다. 선작성 상태 결과: 단위 5,824개 중 새·고친 5개 파일의 76개가 구현이 없어서 실패(나머지 5,748개 통과), E2E(prod)는 새 파일 30개가 모두 실패하고 기존 미디어·이미지 선택 창·프로필·프로젝트·경력·메뉴·axe·규칙 검사 등 472개는 통과했다. `tsc --noEmit` 오류 없음, 새·고친 파일은 prettier·eslint 통과(아직 없는 `AdminSearchField`는 변수 경로 `import()`로 불러 컴파일 오류가 나지 않는다). 풀스택 E2E는 문법·타입만 확인했고 실행은 독립 검증에서 한다.

**파일별 요약**

| 파일 | 내용 |
|---|---|
| `src/components/admin/ui/AdminSearchField.spec.tsx` (새, 17개) | 구조(form[role=search]·searchbox 이름·placeholder·className), 300ms·계속 치면 다시 셈·Enter 바로·Enter 뒤 중복 없음·공백 trim·공백만·비우기, `value` 변경 반영·비움·치는 중 늦은 주소가 덮지 않음·trim 값 반영, unmount 뒤 검색 없음 |
| `src/features/admin-media/lib/media-query.spec.ts` (고침, 37개) | `q` 읽기(trim·빈 값·인코딩)·주소 순서 kind·unused·q·page·빈 q 생략·특수 문자 왕복. 기존 기대값에 `q: ''`를 더함 |
| `src/lib/media/media-api.manage.spec.ts` (고침) | `listMedia`의 `q`: 한글·`%`·`&`·`#`·공백 왕복, 빈 값·없음이면 쿼리에서 뺌, 다른 조건과 함께 (3개 추가) |
| `src/features/admin-media/components/MediaLibrary.search.spec.tsx` (새, 44개) | 구조·DOM 순서, Enter·300ms·중복 없음·trim·특수 문자·비우기·1쪽·주소의 q로 열기·뒤로/앞으로·치는 중 덮지 않음·unmount(규약 2·3), 탭·미사용만·쪽·쪽 보정에서 검색어 유지(4), 300ms 안 탭·미사용만 변경(5), 결과 없음 문구·조회 실패·401(6), 삭제 안내 지움·올리기 안내 유지(7), 검색 중 올리기(성공·여러 파일·일부 성공·모두 실패·401·다른 탭)(8), 늦은 응답·불러오는 중 이전 목록(9), 크게 보기 범위·삭제·복사·다운로드(11) |
| `src/app/admin/(protected)/posts/page.spec.tsx` (고침) | 글 목록 규약 5: 글자를 치고 300ms 전에 탭을 바꾸면 바뀐 탭에 검색어를 더한다 (1개 추가) |
| `e2e/admin-media-search.spec.ts` (새, 30개) | 주소·요청 q·1쪽·Enter·대소문자·결과 없음·늦은 응답, NFC/NFD 한글·`%&#`·공백, 탭·미사용만과 함께·300ms 안 변경·뒤로/앞으로/새로고침, 크게 보기·삭제·검색 중 올리기(성공·실패), 폭 5개 배치·넘침·터치 44, 포커스 순서, axe |
| `e2e/fullstack/admin-media.spec.ts` (고침) | 흐름 ③: 실제 서버로 올린 NFD·NFC 한글 이름 파일을 화면 검색 칸으로 찾고, 새로고침·결과 없음·비우기까지 (CI에서만 실행) |
| `e2e/fixtures/server.ts`·`test/fixture-server.spec.ts` | 픽스처 GET이 `q`를 걸러 준다(앞뒤 공백 제거·대소문자 무시·NFC/NFD 둘 다·`%`·`_` 글자 그대로). `mediaNameMatches` 내보냄. 픽스처 시험 5개 추가(통과) |
| `test/admin/media-library-harness.tsx` | `FakeLibraryMedia`가 `q`를 거름(`nameMatches`) |
| `e2e/helpers/media-library.ts` | `mockMediaList`·`pinUploadedOnTop`이 `q`를 거름 |

**실패 수와 이유**: 단위 76개는 "AdminSearchField 모듈 없음", "searchbox '파일 이름 검색' 없음", `q`가 쿼리·주소에 안 실림, 글 목록의 늦게 나가는 검색이 탭을 되돌림(현재 코드의 실제 결함: 예약된 검색이 예전 조건을 쥐고 있어 `/admin/posts?q=…`로 간다)이다. E2E 30개는 검색 칸이 없어서 못 찾거나 시간 초과, `?q=`로 열어도 목록이 걸러지지 않는 것이다. 구현 없이도 통과하는 보호용 검사: 검색어 없는 결과 없음 문구·조회 실패·401(규약 6), 복사·다운로드 링크(규약 11).

**고친 기존 테스트(의미가 바뀐 것)**: `media-query.spec.ts`의 `readMediaQuery`·`mediaHref` 기대값. `MediaQuery`에 `q`가 생겨 `{ kind, unused, page }` 비교가 `{ kind, unused, q: '', page }`로 바뀐다(구현 뒤에 통과). 그 밖의 기존 미디어·글 목록 시험은 바꾸지 않았다.

**구현자가 알아야 할 점·가정**
- `AdminSearchField`는 `components/admin/ui/AdminSearchField.tsx`의 `AdminSearchField({ label, value, onSearch, className? })` 이름 내보내기. `className`은 form에 붙는다고 가정했다.
- `value`가 내가 마지막에 보낸(trim한) 값과 같으면 글자를 덮지 않는다(글 목록 `TitleSearch`의 `requested` ref와 같은 방식). 그래서 `"ab "`를 치고 Enter하면 주소가 `ab`여도 칸에는 `ab `가 남는다고 가정했다(단위 시험 1개). 맞지 않으면 알려 달라.
- 규약 5: 예약된 검색이 나갈 때는 그 시점의 최신 조건(탭·미사용만)을 읽어야 한다(콜백이 예전 `query`를 쥐면 단위 시험이 실패한다).
- 규약 8: 올리기가 끝나면 같은 탭일 때 `q`를 비우고 1쪽으로 간다(1쪽이어도 검색어가 있으면 주소를 바꾼다). 검색 칸이 비워지는지는 `value`가 `''`로 바뀌는 것으로 본다.
- E2E 배치: 1024 이상은 탭·"미사용만"·검색 칸(폭 288, 오른쪽 끝이 "이미지 올리기" 버튼의 오른쪽 끝과 같음)이 한 줄, 768은 탭·"미사용만"이 한 줄이고 검색 칸은 아랫줄로 왼쪽 끝이 탭 왼쪽, 오른쪽 끝이 올리기 버튼 오른쪽과 같음, 375·320은 세 줄이다. 검색 칸 터치 영역은 `input` 높이 44 이상으로 본다(오차 ±1.5px). 구현이 다른 기준(예: 칸 안쪽 여백)이면 이 파일의 `layoutOf` 기준만 맞춘다.
- E2E 포커스 순서는 `AdminTabs`가 탭 2개 모두 Tab으로 닿으므로 이미지 탭 → 문서 탭 → "미사용만" → 검색 칸이다(지시서의 "탭"은 이 둘).
- 공유 픽스처 서버: 새 E2E는 시험마다 고유 검색 토큰을 이름에 넣어 그 토큰으로만 본다. 문서가 필요한 시험은 서버에 더하지 않고 `mockMediaList`를 쓴다(`admin-media.spec.ts`의 "마지막 쪽 문서 20n+1" 계산을 흔들지 않기 위해). 올리기 시험은 `pinUploadedOnTop`으로 올린 파일을 1쪽 맨 위에 고정한다.
- 다른 스펙 확인: 미디어 화면을 여는 `admin-media*`·이미지 선택 창·프로필·프로젝트·경력·메뉴 그룹·메뉴 스크롤·재검증 배너·넘침·axe·규칙 검사 스펙을 prod에서 돌려 통과를 확인했다. 풀스택의 경력·프로젝트·프로필·마크다운 스펙은 이 화면의 검색 칸에 의존하지 않아 바꾸지 않았다(독립 검증에서 실행).
- 기준 이미지는 만지지 않았다. 시각 회귀는 실행하지 않았다.

### ② 구현 (frontend-dev)

**바꾼 파일**: `components/admin/ui/AdminSearchField.tsx`(새, 글 목록 `TitleSearch`를 옮김), `features/admin-posts/components/PostList.tsx`(`TitleSearch` 제거·공용 부품 사용·최신 조건), `features/admin-media/components/MediaLibrary.tsx`(검색 칸·q 쿼리 키·결과 없음 문구·`useClearOnConditionChange`에 q), `features/admin-media/lib/media-query.ts`(`q`), `features/admin-media/lib/use-media-navigation.ts`(새), `features/admin-media/lib/use-media-upload-flow.ts`, `lib/media/media-api.ts`(`q`). `MediaLibrary.tsx`는 이동·최신 조건 부분만 새 훅으로 빼고 `sameFilters` 도우미를 더했다.

**규약 5(늦게 나가는 검색)**
- `AdminSearchField`는 최신 `onSearch`를 ref에 두고 타이머가 끝날 때 그것을 부른다.
- 글 목록과 미디어는 "가장 나중에 보낸 조건" ref(`latest`)를 두고, `moveTo`가 그 값 위에 바뀐 조건을 얹어 주소를 옮긴다. 주소가 바뀌면 주소의 조건으로 ref를 맞춘다. 그래서 탭을 누른 직후 주소가 아직 바뀌지 않은 동안 타이머가 끝나도 눌린 탭에 검색어가 더해진다.
- 남는 틈: 탭을 누른 `router.push`가 결국 주소를 바꾸지 못하면(예: 이동 실패) ref가 주소와 달라진 채 남는다. 다음 주소 변경 때 맞춰진다. 이 경우 말고는 못 찾았다.
- 규약 8: 올리기가 끝날 때 `current()`로 최신 조건을 읽어 같은 탭이고 (1쪽이 아니거나 검색 중이면) `moveTo({ q: '', page: 1 })`. "미사용만"은 `latest`에서 그대로 유지된다.
- 마지막 쪽 보정 예외는 `sameFilters`(kind·unused·q 모두 같음)일 때만이다.

**판단**: 검색 칸 DOM은 탭 → "미사용만" → 검색 칸 한 개이고 CSS만 다르다(768: 아랫줄 `basis-full`, 1024 이상: `ml-auto w-72`). 새 토큰은 없다.

**검사 결과**: tsc·eslint·prettier 통과. 단위 5,824개 중 5,823개 통과, 1개 실패(아래). E2E(prod) `admin-media*`·`admin-post*`·`admin-axe`·`admin-layout-overflow`·`admin-rule-compliance` 669개 중 667개 통과, 2개 실패(아래). `pnpm verify`는 아래 단위 1개 때문에 실패한다. 시각 회귀·풀스택은 실행하지 않았다.

**테스트가 틀렸다고 보이는 3건(고치지 않았다, test-engineer 확인 필요)**
1. `AdminSearchField.spec.tsx:129` "앞뒤 공백은 빼고 부른다": `'  a b  '`를 치고 300ms 뒤 검색한 다음 `' c '`를 더 치면 `'a b c'`를 기대한다. 칸 글자는 `'  a b   c '`이므로 trim하면 `'a b   c'`다. 기대값이 맞으려면 검색 뒤 칸 글자를 trim 값으로 바꿔야 하는데, 치는 도중 끝 공백이 사라져 쓰기 나쁘고 같은 파일의 `'ab '` 유지 시험(:227)과도 어긋난다.
2. `admin-media-search.spec.ts:417` 크게 보기: 목록이 최신순(03, 02, 01)인데 02에서 "다음"을 눌러 03을 기대한다. 실제로는 01로 간다.
3. `admin-media-search.spec.ts:598` 긴 검색어: `mockMediaList`가 `q`를 거르므로 `가`×120에 일치하는 파일이 없어 카드가 없다. `openFixed`의 카드 대기와 맞지 않는다.

**에러 수정 횟수**: 1회(복잡도 lint → `sameFilters` 분리). 필수 검증은 체크하지 않았다.

### ③ 화면 확인·코드 리뷰 보완 (오케스트레이터)

- 1440·1024·768·375·320과 결과 없음 화면을 찍어 규약 10의 배치와 가로 넘침 없음을 확인했다
- `AdminSearchField` 보완 두 가지
  - 글자를 치고 300ms 안에 뒤로 가면 예약된 검색이 나가 이동을 되돌렸다 → 주소가 바깥에서 바뀌면 예약을 취소한다
  - 검색을 잇달아 보냈을 때 앞 검색의 주소가 늦게 반영되면 치고 있는 글자를 덮었다 → 보낸 검색어를 순서대로 기억해 구분한다
- 구현 단계가 보고한 테스트 오류 3건은 구현이 맞다고 판정했다(독립 검증에서 테스트를 고친다)
  - 칸 글자가 `'  a b   c '`이면 검색어는 `'a b   c'`이다
  - 목록은 최신순이라 02의 다음은 01이다
  - 긴 검색어 시험은 그 이름의 파일이 고정 목록에 있어야 한다

### ④ 독립 검증 (test-engineer)

**고친 테스트(③에서 틀렸다고 판정한 3건, 검사 강도는 그대로)**
- `AdminSearchField.spec.tsx` 공백 시험: 두 번째 검색의 기대값을 칸 글자 `'  a b   c '`를 trim한 `'a b   c'`로 바꿨다(안쪽 공백 보존·앞뒤만 제거를 더 정확히 본다)
- `e2e/admin-media-search.spec.ts` 크게 보기: 최신순이라 02의 다음은 01(`3 / 3`, 마지막이라 다음 버튼 비활성)로 고쳤다
- 같은 파일 긴 검색어: `openFixed`가 `{ search, names }` 옵션을 받게 하고 120자 이름의 파일을 고정 목록에 둬 카드가 보이게 했다(max-params 규칙 때문에 옵션 객체로. 자체 검사 수정 1회, 이 작업 합계 2회)

**더한 시험(7개)**
- 단위 `AdminSearchField`: 300ms 안에 value가 바깥에서 바뀌면 예약된 검색이 나가지 않고 칸이 새 value를 보인다 / 'a'·'ab'를 잇달아 보낸 뒤 value가 'a' → 'ab'로 차례로 바뀌어도 그 사이 친 'abc'를 덮지 않고 이어서 'abc'로 검색한다
- 단위 `MediaLibrary.search`: 300ms 안에 뒤로 가기 → 검색이 나가지 않고 칸·목록이 주소를 따른다 / 탭을 누른 직후 주소가 아직 안 바뀐 채(router.push가 반영되지 않음) 타이머가 끝나도 `kind=document&q=cache` / "미사용만"도 같다 (규약 5)
- 단위 글 목록 `page.spec`: 탭을 누른 직후 주소가 바뀌기 전에 타이머가 끝나도 `status=published&q=…` (규약 5)
- 규약 7(안내 지움·올리기 안내 유지)·8(성공·일부 성공·모두 실패·401·다른 탭)·9(늦은 응답·불러오는 중)는 ①의 시험이 이미 각 경우를 가려 추가하지 않았다. 구현을 읽어 확인: 올리기 흐름은 `current()`의 최신 조건으로 같은 탭만 옮기고, 모두 실패·401은 이동하지 않는다

**실행 결과**
- 단위 전체: 300개 파일, 5,830개 통과(새로 쓴 시험 포함, 실패 0)
- `pnpm verify`: 통과(exit 0). 프론트 단위 5,830, 백엔드 단위 300, API E2E 1,128, 스크립트·빌드·계약 확인 통과. lint 경고 1건은 기존 `MdImage.tsx`의 `<img>`
- `pnpm test:e2e`(시각 회귀 제외, prod+components): 3,130개 통과, 실패 0
- 새 `admin-media-search.spec.ts`(31개)를 `--repeat-each=3`으로 93개, 리팩터 뒤 `--repeat-each=2`로 62개: 모두 통과, 간헐 실패 없음
- `pnpm test:e2e:fullstack`: 125개 통과, 실패 0. 새 흐름 ③(실제 서버로 올린 NFD·NFC 한글 이름을 검색 칸으로 찾고 비우면 전체로 돌아옴)과 다른 미디어 화면 스펙(admin-media ①②, 경력·프로젝트·프로필 등) 통과

**규약별 근거**
- 1·2: 단위(AdminSearchField 구조·300ms·Enter·중복 없음·unmount)와 E2E 주소·요청 `q`·Enter 중복 없음. 글 목록 `page.spec`로 "제목 검색" 이름·동작 유지
- 3: 주소 q·trim·뒤로/앞으로/새로고침(단위·E2E), 치는 중 늦은 주소가 덮지 않음, 300ms 안 뒤로 가기(새 시험)
- 4: 탭·"미사용만"·쪽·마지막 쪽 보정에서 검색어 유지(단위·E2E)
- 5: 미디어·글 목록 모두 "300ms 안 변경"과 "주소 반영 전 타이머 종료"를 단위로 확인, E2E는 300ms 안 탭·"미사용만" 변경
- 6~9, 11: 위 인계 노트 ①의 시험 전부 통과
- 10: E2E 1440·1024·768·375·320 배치, 포커스 순서, 넘침 없음, 터치 영역(input 높이 44 이상), axe 1440·320

**발견한 문제**: 구현 결함은 찾지 못했다. 보완 두 가지의 회귀 시험은 통과한다.

**확인하지 못한 것**
- 시각 회귀·기준 이미지(`admin-media` 10장 변경, `admin-posts` 불변)는 규칙상 실행하지 않았다(CI 수동 작업)
- frontend-dev가 적은 남는 틈(이동 실패로 `router.push`가 주소를 바꾸지 못하는 경우 ref가 주소와 어긋난 채 남음)은 시험하지 않았다. 새 시험은 주소가 늦게 반영되는 경우만 본다
- 새 단위 시험이 결함이 있을 때 실제로 실패하는지는 결함 주입을 하지 않아 확인하지 못했다(오케스트레이터 몫)

### ⑤ 결함 주입 (오케스트레이터)

- 검색 칸·주소·조회·안내·올리기·글 목록에 결함 19가지를 하나씩 넣어 단위 테스트를 돌렸다. 처음에 16가지를 잡고 3가지를 놓쳤다
- 놓친 3가지(예약 중 `onSearch` 교체, 미디어·글 목록에서 뒤로 간 다음 탭 바꾸기)에 시험을 하나씩 더해 모두 잡는다
- 에러 수정 횟수: 자체 검사 2회(복잡도 lint, 인자 수 lint)
