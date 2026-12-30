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
  - [ ] 멈춘 뒤 검색·Enter 바로 검색, 주소·요청의 `q`, 1쪽으로 이동
  - [ ] 탭·"미사용만"·쪽 이동과 함께, 새로고침·뒤로·앞으로 가기
  - [ ] 한글(NFD 저장 포함), `%`·`&`·`#`·공백이 든 검색어
  - [ ] 검색 결과에서 크게 보기·삭제, 검색 중 올리기
  - [ ] 폭별 배치(1440·1024·768·375·320), 포커스 순서
- 거부·회귀
  - [ ] 300ms 안에 탭·"미사용만" 바꾸기(미디어·글 목록), 늦은 응답, 화면 떠나기
  - [ ] 결과 없음 문구, 조회 실패·401
  - [ ] 글 목록 검색의 기존 동작과 모양, 미디어의 삭제·올리기·크게 보기
  - [ ] 가로 넘침 없음, axe 위반 없음, 터치 영역 44
  - [ ] `pnpm verify`, E2E, 풀스택 E2E

## 인계 노트
