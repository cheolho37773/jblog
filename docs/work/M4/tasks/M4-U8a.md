# M4-U8a 관리자 미디어 카드·직접 올리기·다운로드·크게 보기 (Issue #307)

- 마일스톤: M4 · 이슈: #307 · 브랜치: `feat/M4-U8a-admin-media` (`dev` `d0e28833`에서 생성)
- 실행 방식: 서브에이전트 조합 — test-engineer(테스트 선작성) → frontend-dev(구현) → test-engineer(독립 검증) → 오케스트레이터(화면 확인·기준 이미지)
- 참여 역할: test-engineer, frontend-dev
- 난도·모델: 보통 → Sonnet
- 이유: 목록 조회·삭제·주소 규칙은 그대로 두고 표를 카드로 바꾸며, 올리기·다운로드·크게 보기가 새로 생겨 새 완료 기준이 필요하다
- 계약 기준: API 변경 없음. `POST·GET·DELETE /api/admin/media`, `GET /uploads/*`(`backend/openapi.json` @ `d0e28833`)
- 참조: UI v0.6.22 §7.8 "미디어"·§5.10, 프론트 v0.7.17 §7.2 "미디어", `docs/work/M4/plan.md` M4-U8a. 본보기 `features/admin-projects/components/{ProjectCard,ProjectCardList,ProjectManager}.tsx`, `components/admin/ImagePickerDialog.tsx`(모달·끌어 놓기)
- 쓰기 범위
  - test-engineer: `frontend/src/**/*.spec.{ts,tsx}`, `frontend/e2e/**`(기준 이미지 제외), `frontend/test/**`
  - frontend-dev: `frontend/src/features/admin-media/**`(`MediaTable.tsx`는 지운다), `frontend/src/components/admin/ui/AdminIconButton.tsx`(`AdminIconLink`에 `download`만), `frontend/src/lib/media/**`(아래 도우미를 여기 둘 필요가 있을 때만)
  - 오케스트레이터: 문서(영상 기획 반영 포함), 기준 이미지(CI 생성물)
- 실행 명령: `pnpm --filter @jblog/frontend test`, `pnpm verify`, `pnpm test:e2e`(시각 회귀 제외)
- 중간 보고 조건: 아래 규약과 다르게 가야 하거나 다른 파일을 고쳐야 하면 멈춘다. 자체 검사 수정은 이 작업 전체에서 3회까지다
- 하지 말 것: 영상 구현(M4-V1~V3), API·이미지 선택 창 변경, 토큰 변경, 새 의존성, 시각 회귀 로컬 실행, 기준 이미지 직접 수정, 기획 문서 수정, `.env*` 읽기, `git config` 변경, 개발자 서버·포트(3000·4000) 사용(E2E 픽스처 4100은 비어 있을 때만), Docker 볼륨 삭제·임시 DB 컨테이너

## 필요 토큰·부품 (모두 있음)

`text-admin-title`, `text-h4`, `text-b4-medium`, `text-b5`, `strong`·`body`·`muted`·`danger`, `surface`, `bg-subtle`, `admin-line`, `border-primary`, `bg-primary-soft`, `overlay`, `rounded-lg` / `AdminTabs`, `AdminButton`, `AdminIconButton`, `AdminIconLink`, `StatusTag`, `Pager`, `ConfirmDialog`, `useFocusReturn`, `trapTabFocus`, `useUnloadWarning`, `useCopyFeedback`, `useImageUploader`, `useDocumentUploader` / 아이콘 `lucide-react`의 Upload·Download·Link·Trash2·FileText·ImageOff·ChevronLeft·ChevronRight·X

## 테스트 대상 인터페이스

- `MediaLibrary()`: props 없음. `h1` "미디어", `tablist` "파일 종류"(탭 "이미지"·"문서"), 체크박스 "미사용만"(지금 그대로)
- `MediaCardList({ items, isDeleting, onOpen, onCopy, onDelete })`: `ul` 이름 "미디어 목록", 파일마다 `li`
  - 이미지: 버튼 "<파일 이름> 크게 보기"(안에 `img alt="" loading="lazy"`). 문서: 문서 아이콘(누를 수 없음)
  - `h2` 파일 이름, 링크 "<파일 이름> 다운로드", 버튼 "<파일 이름> 주소 복사"·"<파일 이름> 삭제"
- 올리기: 버튼 "이미지 올리기"(이미지 탭)·"PDF 올리기"(문서 탭), 숨긴 `input[type=file][multiple]`
- `MediaPreviewDialog({ items, initialId, onClose })`: `dialog` 이름 = 지금 보는 파일 이름. 버튼 "이전 이미지"·"다음 이미지"·"주소 복사"·"닫기", 링크 "다운로드"
- `features/admin-media/lib/download-name.ts`의 `downloadNameOf({ originalName, url }): string`
- `AdminIconLink`: 선택 props `download?: string`. 주면 Next `Link` 대신 일반 `<a download="…">`를 그린다

## 동작 규약

### 목록

1. **제목 줄**: `h1` + 안내 "파일을 이 화면에 끌어 놓아도 올라갑니다.", 오른쪽에 주 버튼(올리기). 아래에 `AdminTabs`와 "미사용만"
2. **카드 배치**: 열 최소 폭 300, 자동 열 수, 간격 20. 300이 안 되면 한 열이고 넘치지 않는다. 같은 줄은 높이가 같고 작업 줄은 바닥에 맞춘다
3. **카드**: 1px `admin-line`, radius 12. 위에 16:9 미리보기(이미지는 `object-cover`, 문서는 같은 크기 칸에 FileText와 "PDF"), 아래에 파일 이름(길면 줄바꿈) → "가로 × 세로 · 크기 · 올린 날짜"(문서는 가로·세로 없음) → 작업 줄(왼쪽 사용처, 오른쪽 다운로드·주소 복사·삭제 아이콘)
   - 사용처: `StatusTag` "사용 N곳"(info, 점 없음) / "미사용"(neutral, 점 없음)
   - 이미지를 불러오지 못하면 같은 칸에 ImageOff를 보인다
4. 조회·빈 목록·쪽 이동·URL 조건·삭제 확인·삭제 결과 안내(204·409·404·401·그 밖)·주소 복사 안내는 문구까지 지금 그대로다

### 올리기

5. 보고 있는 탭의 종류로 올린다. 파일 고르기의 `accept`도 그 종류만 준다. 고르기와 끌어 놓기는 같은 길을 탄다
6. 여러 파일은 **고른 순서대로 하나씩** 올린다(동시에 보내지 않는다). 형식·크기 검사에 걸린 파일은 요청 없이 실패로 적고 다음 파일로 간다. 한 파일이 실패해도 나머지는 계속한다
7. **진행 안내**(`aria-live="polite"`): 올리는 동안 "N개 중 M번째 파일을 올리는 중…", 끝나면 "N개를 올렸습니다."(성공이 1개 이상일 때). 앞의 N·M은 검사에 걸린 파일까지 포함한 고른 파일 수와 순서, 뒤의 N은 성공한 수다
8. **실패 안내**(`role="alert"`): "올리지 못한 파일 N개"와 목록 "<파일 이름>: <이유>". 이유는 지금의 `media-messages` 문구. 다음 올리기를 시작하거나 "안내 닫기"를 누르면 사라진다
9. 401이면 로그인으로 보내는 중이므로 안내 없이 남은 파일을 보내지 않는다
10. 올리는 동안 올리기 버튼은 `aria-disabled`(포커스 유지)이고, 끌어 놓은 파일은 받지 않고 "올리는 중입니다. 끝난 뒤 다시 올려 주세요."를 알린다. 탭·쪽은 옮길 수 있고, 시작한 종류로 계속 올린다. 새로고침·창 닫기는 브라우저 경고(`useUnloadWarning`)
11. 성공이 1개 이상이면 목록을 새로 불러오고, 끝났을 때 같은 탭의 1쪽이 아니면 1쪽으로 옮긴다("미사용만"은 유지). 다른 탭을 보고 있으면 옮기지 않는다. 화면을 떠났으면 남은 파일을 보내지 않고 주소도 바꾸지 않는다
12. 끌고 있는 동안 화면에 놓을 자리를 표시한다(테두리·배경). 파일이 아닌 것(글자·링크)을 끌면 반응하지 않는다. 사이드바처럼 본문 밖에 파일을 놓아도 브라우저가 그 파일을 열지 않는다. 큰 창이나 확인창이 열려 있으면 받지 않되, 이때도 브라우저가 파일을 열지는 않는다

### 다운로드·크게 보기

13. **다운로드**: `/uploads/…` 주소를 `download` 속성의 일반 링크로 연다(새 API 없음). 파일 이름은 원래 이름에서 확장자만 저장된 파일의 것으로 바꾼다: `photo.JPG`→`photo.webp`, `a.b.png`→`a.b.webp`, `이름`(확장자 없음)→`이름.webp`, 확장자가 같으면(대소문자 무시) 그대로
14. **크게 보기**: 화면을 거의 채우는 모달(폭·높이 각각 화면의 90% 안팎, 768 미만은 더 채워도 된다). 위에 파일 이름·"가로 × 세로 · 크기"·"n / 전체"와 다운로드·주소 복사·닫기, 가운데 이미지. 비율을 지켜 창 안에 다 보이고 원본보다 키우지 않는다. 이름이 길어도 버튼이 밀려나지 않는다
15. 이전·다음은 **지금 쪽의 이미지 안에서** 옮긴다. 첫·마지막에서는 그 버튼이 `aria-disabled`. 왼쪽·오른쪽 화살표 키도 같다. 이미지가 하나면 두 버튼을 그리지 않는다. 열려 있는 동안 목록이 바뀌어도 연 때의 목록으로 보인다
16. 불러오는 동안 이전 이미지가 새 이름과 함께 보이지 않는다. 실패하면 "이미지를 불러오지 못했습니다."
17. 주소 복사 결과는 **창 안**에서 알린다(바깥은 inert). 닫기 버튼·Esc로 닫고 포커스는 연 카드의 버튼으로 돌아간다. Tab은 창 안에서 돈다
18. 터치 영역 44, axe serious·critical 0, 320에서 가로 넘침 없음

## 테스트 정리 (test-engineer)

- 표(행·열 머리)를 전제로 한 검사를 카드로 고친다: 단위 `MediaLibrary*.spec`, `e2e/admin-media.spec.ts`, `e2e/fullstack/admin-media.spec.ts`, `e2e/helpers/admin.ts`의 준비 확인. 삭제·URL 조건·안내 검사는 약하게 만들지 않는다
- 풀스택 E2E에 화면에서 실제 PNG를 올리고 다운로드한 파일의 이름·WebP 내용을 확인하는 흐름을 넣는다(실행은 CI)
- 새 E2E는 모든 폭 × 테마를 곱하지 않는다. 배치는 폭마다 한 테마면 충분하다
- 바뀌는 기준 이미지는 `admin-media` 10장뿐이다

## 필수 검증

- 성공
  - [x] 카드 모양·이름·폭별 열 수(1440·1024·768·375·320)
  - [x] 버튼·끌어 놓기로 이미지 여러 개, PDF 올리기. 순서대로 하나씩. 끝난 뒤 목록 1쪽에 보임
  - [x] 이미지·GIF·PDF 다운로드 이름, 풀스택에서 실제 파일 내용(④)
  - [x] 크게 보기: 열기·이전·다음·화살표·Esc·포커스 복귀·주소 복사
- 거부·회귀
  - [x] 형식·크기 거부는 요청 없음, 일부 실패, 413·400·503, 401에서 중단
  - [x] 올리는 중 다시 올리기 막기, 탭 이동, 화면 떠나기, 새로고침 경고
  - [x] 파일이 아닌 끌기, 본문 밖에 놓기, 창이 열린 동안 놓기
  - [x] 삭제 204·409·404·500·401, 미사용만, 쪽 보정, 뒤로 가기
  - [x] 이미지 선택 창·프로필 이력서 올리기 회귀
  - [x] 가로 넘침 없음, axe 위반 없음, 터치 영역 44
  - [x] `pnpm verify`, E2E, 풀스택 E2E(첫 CI의 실패 2건을 고친 뒤 로컬에서 통과, 전체는 최종 CI에서 다시 확인. ④)

## 인계 노트

### ① 테스트 선작성 (test-engineer)

구현은 보지 않고 지시서 규약 1~18을 기준으로 썼다. 선작성 상태 결과: 단위 5,726개 중 새·고친 파일의 88개가 구현이 없어서 실패(나머지 5,638개 통과), E2E는 새 파일 83개와 고친 `admin-media.spec.ts` 1개가 실패하고(같은 파일 14개는 serial이라 건너뜀) 기존 이미지 선택 창·프로필·검수 시험 82개는 통과했다. `pnpm lint` 통과, `tsc --noEmit` 오류 없음(아직 없는 모듈은 변수 경로 `import()`로 불러 컴파일 오류가 나지 않는다).

**파일별 요약**

| 파일 | 내용 |
|---|---|
| `src/features/admin-media/components/MediaLibrary.spec.tsx` (고침) | 표 행·열 머리 검사를 카드로 바꿈. 제목 줄(안내·올리기 버튼), 카드 모양, 사용 N곳, 문서 카드. 조회·URL·삭제·쪽 보정 검사는 그대로(41개 통과 유지) |
| `.../MediaLibrary.codex-r1.spec.tsx` | 바꾸지 않음(삭제 버튼 이름만 써서 카드에서도 그대로 통과) |
| `.../MediaCardList.spec.tsx` (새) | ul "미디어 목록", 이미지·문서 카드, 크게 보기 버튼, 다운로드 링크 이름, 사용처, 콜백, isDeleting, 이미지 오류 시 ImageOff (11개) |
| `.../MediaPreviewDialog.spec.tsx` (새) | 이름·메타·n / 전체, 이전·다음·화살표·첫/끝 aria-disabled, 1개면 버튼 없음, 불러오기·실패, 주소 복사 안내(창 안), 닫기 (16개) |
| `.../MediaLibrary.upload.spec.tsx` (새) | 올리기 버튼·accept·multiple, 순차 올리기·진행 안내, 형식·크기 거부(요청 없음), 413·400·503 일부 실패, 안내 닫기, 401 중단, 올리는 중 막기·탭·쪽 이동·새로고침 경고, 끝난 뒤 1쪽 이동, unmount, 끌어 놓기(종류 판별·표시·글자 끌기·본문 밖·큰 창·확인창) (39개) |
| `.../MediaLibrary.preview.spec.tsx` (새) | 카드에서 열기, 쪽 안 이동 범위(2쪽 1/5, 1쪽 20/20), 열린 동안 목록이 바뀌어도 연 때의 목록, 창 안 주소 복사 (7개) |
| `.../lib/download-name.spec.ts` (새) | `downloadNameOf` 규약 13 전부(JPG→webp, a.b.png, 확장자 없음, 대소문자 같은 확장자, GIF, PDF) (10개) |
| `src/components/admin/ui/AdminIconButton.spec.tsx` (고침) | `AdminIconLink`의 `download` 3개(속성·`<a>`·className). `download`는 펼침 객체로 넘겨 구현 전에도 타입 검사를 통과한다 |
| `test/admin/media-library-harness.tsx` (새) | 올리기를 흉내 내는 가짜 미디어 API(`FakeLibraryMedia`), 이미지·문서 만들기, multipart에서 파일 이름·kind 읽기 |
| `e2e/admin-media.spec.ts` (고침) | 행 → 카드. 삭제·409·404·500·쪽 보정·뒤로 가기·URL 조건·axe 검사는 약하게 하지 않고 그대로 유지(사용 N곳, 카드 메타 줄, 다운로드 링크만 추가) |
| `e2e/admin-media-layout.spec.ts` (새) | 폭 5개(1440·1024·768·375·320) × Light: 제목 줄, 열 수·간격·최소 폭, 카드 모양(선·radius·16:9), 사용처 태그(info·neutral, 높이 26, 점 없음), 같은 줄 높이·작업 줄 바닥(긴 이름 카드 포함), 긴 이름 줄바꿈, 문서 카드, 터치 44. 1440 Dark 색 1개, axe 2개(1440·320) |
| `e2e/admin-media-upload.spec.ts` (새) | 버튼·accept, 순차 올리기(동시 요청 1개), PDF, 거부·413·400·503·401, 올리는 중 끌어 놓기·버튼·탭 이동·창 닫기 경고, 1쪽 이동(미사용만 유지), 끌어 놓기 표시·글자 끌기·본문 밖·큰 창·확인창 |
| `e2e/admin-media-preview.spec.ts` (새) | 크게 보기: 열기·화면 채움, 폭 3개에서 비율·원본 이하·창 안, 1×1 원본, 긴 이름·44, 이전·다음·화살표·Esc·닫기·포커스 복귀·Tab 순환, 주소 복사, 다운로드 이름, 느린 이미지·실패, axe 2개 |
| `e2e/admin-media-download.spec.ts` (새) | 이미지(대소문자·점 여럿·확장자 없음)·GIF·PDF 다운로드 이름과 받은 파일의 실제 내용 |
| `e2e/fullstack/admin-media.spec.ts` (고침) | 흐름 ①을 카드로 바꾸고, 흐름 ② 추가: 화면에서 실제 PNG 올리기 → 카드 → 카드·크게 보기 창의 다운로드가 `.webp` 이름과 WebP(RIFF/WEBP) 내용 (CI에서만 실행) |
| `e2e/helpers/admin.ts` | 미디어 준비 확인을 table에서 `list "미디어 목록"`으로 |
| `e2e/helpers/media-library.ts` (새) | 새 E2E 공용 도구(씨앗·올리기 기록·지연·끌어 놓기 이벤트·목록 흉내·정리) |
| `e2e/fixtures/server.ts`·`test/fixture-server.spec.ts` | 픽스처 보강: `kind=document` 올리기는 DOCUMENT(PDF)로 더하고, `/uploads/fixtures/document-<n>.pdf`는 작은 PDF로 답한다(계약의 POST kind=document와 같다). 픽스처 시험 2개 추가(통과) |

**실패 수와 이유**: 단위 88개 모두 "모듈 없음(MediaCardList·MediaPreviewDialog·download-name)" 또는 "카드·버튼·입력이 없음"이다. E2E 83개는 카드·올리기 버튼·크게 보기가 없어서 못 찾거나 시간 초과다(`admin-media.spec.ts`는 serial이라 첫 테스트가 실패하면 나머지 14개가 건너뛰기로 나온다: 구현 뒤에는 모두 실행된다). 구현 없이도 통과하는 부정 검사 5개가 있다(AdminIconLink의 download 없음·className, 글자 끌기, 화면 떠난 뒤 본문 밖 놓기, 확인창이 열린 때 놓기): 구현 뒤에 잘못 받아들이면 실패하는 보호용이다.

**구현자가 알아야 할 점**
- 끌어 놓기: 끄는 동안(dragenter·dragover)은 `dataTransfer.files`가 비어 있으므로 `types`에 `"Files"`가 있는지로 판별해야 한다. 놓을 때(drop)는 `dataTransfer.files`를 읽는다(테스트는 `items`를 주지 않는다). 파일이 아닌 끌기에서는 `preventDefault`를 하지 않는다. 본문 밖 놓기는 window 수준에서 파일일 때만 `preventDefault`(dragover·drop), 화면을 떠나면 해제.
- 놓을 자리 표시는 모양 이름을 정하지 않았다. 단위는 화면 HTML이 달라지는지, E2E는 제목에서 `<main>`까지 조상들의 배경·테두리·윤곽선·그림자가 달라지는지로 본다. 끌기가 끝나거나 놓으면 원래대로 돌아와야 한다.
- 올리기 요청은 multipart `file`, `kind`(image·document) 순서이고, 이전 안내 문구는 `media-messages`의 이미지·문서 문구를 쓴다(테스트가 같은 문구를 쓴다).
- 크게 보기: 방향키는 대화상자 안에서 눌리면 동작해야 한다(단위는 dialog 요소에 keydown, E2E는 실제 키). 비활성 이전·다음은 `disabled`가 아니라 `aria-disabled`로 포커스를 받는다.
- 카드: 첫 번째 자식이 16:9 미리보기 칸이어야 E2E가 비율을 잰다. 메타 줄은 한 요소에 `640 × 480 · 2.0 KB · 2026. 12. 3.` 형태, 사용처는 `사용 N곳`·`미사용`, 아이콘 이름은 `<이름> 다운로드·주소 복사·삭제`. 문서 아이콘은 lucide FileText(`svg.lucide-file-text`), 이미지 실패는 ImageOff(`svg.lucide-image-off`)를 찾는다.
- 파일 `download-name.ts`는 `features/admin-media/lib/`로 가정했다(지시서에 `lib/download-name.ts`만 적혀 있다). 다른 위치면 `download-name.spec.ts`의 import 경로만 바꾼다.
- 기준 이미지 영향: `e2e/helpers/admin.ts`의 미디어 준비 확인을 목록으로 바꿨다(시각 회귀가 같은 화면 열기를 쓴다).
- 같은 픽스처 서버 메모리를 병렬 시험이 나눠 쓴다. 새 시험은 고유 이름으로 올리고 끝에 지운다. 프로필 시험의 이력서 PDF는 이제 문서로 저장된다(전엔 이미지로 저장됐다): 문서 탭 개수에 의존하는 시험은 기존 admin-media 하나뿐이고 읽기·시드가 연속이라 영향이 거의 없지만 CI에서 문서 개수가 어긋나면 이 변경을 의심한다.


### ② 구현 (frontend-dev)

**구조** (`frontend/src/features/admin-media/`, `MediaTable.tsx`는 지웠다)

| 파일 | 맡은 일 |
|---|---|
| `components/MediaLibrary.tsx` | 조회·URL 조건·쪽 보정·삭제는 그대로, 표시만 카드. 끌어 놓는 영역(`div`) 밖에 큰 창·확인창을 그려 React 이벤트가 영역으로 올라오지 않게 했다. 복사·삭제 안내는 `ResultNotice`로 뺐다 |
| `components/MediaCardList.tsx` | `ul "미디어 목록"` + 카드(16:9 미리보기 → 이름·메타 → 사용처·다운로드·복사·삭제). 이미지 실패 시 ImageOff |
| `components/MediaPreviewDialog.tsx` | 크게 보기. 네이티브 dialog, `useFocusReturn`·`trapTabFocus`, 이전·다음(`aria-disabled`)·화살표 키, 창 안 복사 안내, 이미지는 id를 key로 새로 불러옴(이전 그림이 남지 않음) |
| `components/MediaUploadButton.tsx` · `MediaUploadNotices.tsx` | 올리기 주 버튼+숨긴 입력, 진행·"올리는 중입니다" 안내(각각 `aria-live`), 실패 목록(`role="alert"`)+안내 닫기 |
| `lib/use-media-uploads.ts` | 순차 올리기. 동기 `runningRef`로 같은 틱의 두 번째 호출도 막고, 종류는 시작할 때 고정, `mountedRef`로 화면을 떠나면 남은 파일을 보내지 않고 주소도 바꾸지 않음, `useUnloadWarning` |
| `lib/use-media-upload-flow.ts` | 올리기+끌어 놓기를 한 길로 묶음. 끝난 뒤 쪽 이동은 호출 시점의 최신 `query`로 판단(최신 함수를 ref로 들고 있음) |
| `lib/use-file-drop.ts` | `types`에 "Files"가 있을 때만 반응, window에서 파일 끌기 기본 동작 차단(본문 밖), 창이 열려 있으면 받지 않음 |
| `lib/upload-kinds.ts` · `download-name.ts` · `media-format.ts`(`sizeSummary` 추가) | 종류별 accept·검사·문구 / 다운로드 이름 / "가로 × 세로 · 크기" |
| `components/admin/ui/AdminIconButton.tsx` | `AdminIconLink`에 `download?`(주면 일반 `<a download>`) |

**판단한 것**
- 올리기가 끝난 뒤 1쪽 이동은 `router.push`(기존 쪽 이동과 같은 방식)로 했다. 테스트는 push·replace를 구분하지 않는다.
- 끌기 표시는 영역 전체에 `bg-primary-soft`+점선 outline, 벗어남 판정은 `relatedTarget`이 영역 안이면 무시.
- "올리는 중입니다" 안내는 진행 문구와 별도 `aria-live` 요소로 두고(진행 문구가 바뀌어도 같이 읽히지 않게), 올리기가 끝나면 지운다.
- 이전·다음 버튼은 이미지 칸이 폭을 다 차지해도 44 아래로 줄지 않게 `shrink-0`을 줬다(E2E 긴 이름 시험에서 40.9로 줄어든 것을 고침).
- 날짜는 단위 시험대로 `formatDateTime`(날짜+시각)을 썼다. E2E 정규식은 날짜 부분만 보므로 통과한다.

**에러 수정 횟수: 1회** (E2E 첫 실행에서 크게 보기 이전·다음 버튼 폭 40.9 → `shrink-0`). 단위·lint·typecheck는 처음 구현을 완성하는 과정에서만 고쳤다(린트 복잡도·매개변수 수 초과, 안내 문구 요소 분리).

**검사 결과**: `pnpm verify` 통과(프론트 단위 5,726/5,726, 백엔드 300·통합 1,123). `admin-media*`·`admin-image-picker`·`admin-profile`·관리자 규칙·axe·넘침 E2E 결과는 아래 "E2E" 참고.

**테스트 쪽 문제로 보이는 것 (고치지 않음, 범위 밖)**
1. `admin-media-upload.spec.ts:245` "올리기 버튼은 포커스를 유지한 채 aria-disabled…": Playwright `click()`은 `aria-disabled` 요소를 "활성"이 될 때까지 기다린다. 올리기(1.5초 지연)가 끝나 버튼이 다시 활성이 된 뒤 눌러서 파일 고르기 창이 열린다(구현은 올리는 동안 클릭을 막는다: 단위 시험이 같은 동작을 확인). `click({ force: true })`나 `dispatchEvent('click')`가 필요하다.
2. `admin-media-upload.spec.ts:301` "끝난 뒤에는 창을 닫아도 경고가 없다": `page.close({ runBeforeUnload: true })`는 닫힘을 기다리지 않아 바로 `isClosed()`가 false다. 이 화면에는 올리기가 끝나면 `beforeunload` 핸들러가 없다(코드로 확인). `page.waitForEvent('close')` 등으로 기다려야 한다.
3. `admin-media-download.spec.ts:77` GIF: `page.route`로 만든 응답(`/uploads/e2e/anim.gif`)을 `<a download>`로 받으면 `download.path: canceled`(3회 반복 모두). 같은 링크 구현으로 실제 픽스처 파일을 받는 이미지·PDF 시험은 통과한다. 라우트 응답 다운로드가 취소되는 것으로 보이며 실제 픽스처 파일 URL을 쓰는 방식이 필요해 보인다.
4. `admin-media-layout.spec.ts`: 기본 병렬(5 워커)에서 1440 폭 시험 몇 개가 번갈아 실패한다(제목 줄·사용처·같은 줄 높이 등, 실행마다 다름). 시험마다 이미지 9장을 같은 픽스처 서버에 씨앗으로 넣어 병렬 시험이 겹치면 20개 한 쪽 밖으로 밀리는 것으로 보인다. `--workers=1`에서는 43개 모두 통과.
5. `e2e/helpers/admin.ts` `openMedia`(규칙 준수·넘침 시험이 씀): 모든 `document.images`를 `decode()`로 기다리는데, 규약(단위 시험)이 요구하는 `loading="lazy"` 이미지는 화면 밖(375·768처럼 한 열이라 카드가 길게 늘어선 폭)에 있으면 불러오지 않아 `decode()`가 끝나지 않는다. `admin-layout-overflow` 미디어 768·375와 `admin-rule-compliance` 미디어 375(light·dark 각 2개)가 30초 시간 초과로 실패한다. 화면 안 이미지만 기다리거나 스크롤해야 한다.

**E2E 결과** (prod 프로젝트, `--workers=1`, `admin-media*`·`admin-image-picker`·`admin-profile`·`admin-rule-compliance`·`admin-axe`·`admin-layout-overflow`): 423개 중 414개 통과, 9개 실패 — 모두 위 테스트 쪽 문제(1·2·3·5번)이고, `admin-media-layout`(43개)은 `--workers=1`에서 전부 통과(4번). 풀스택 E2E와 시각 회귀는 실행하지 않았다.

**확인하지 못한 것**: 풀스택 E2E(실제 PNG 올리기·다운로드한 WebP 내용), 시각 회귀 기준 이미지, Dark 테마 눈으로 보기. 위 1·2·3·5번 시험은 구현이 규약대로 동작하는지 아직 E2E로 확인되지 않은 부분이 있다(1: 단위 시험으로는 확인, 2: 코드로 확인, 3: 실제 파일 다운로드 이름은 이미지·PDF 시험으로 확인).

**보완 5건** (오케스트레이터 검토 뒤, 에러 수정 횟수에 세지 않음)
1. 크게 보기 768 미만: 이미지가 창 폭을 다 쓰고 이전·다음은 이미지 아래 한 줄이다. DOM은 하나(이전 → 이미지 → 다음)이고 grid 배치만 CSS로 바꾼다. 측정(이미지 폭 / 가로 넘침): 1440 1174 / 0, 768 569 / 0, 375 334 / 0, 320 281 / 0. 버튼은 모두 44×44.
2. 머리글: "가로 × 세로 · 크기 · " 뒤에 `<span>n / 전체</span>`를 한 줄로 이었다.
3. 카드 미리보기 버튼 포커스 선은 `focus-visible:-outline-offset-2!`로 안쪽에 그린다(카드 overflow-hidden에 잘리지 않게; 잘림 여부를 화면으로 재 보지는 않고 AdminTabs와 같은 방식으로 적용).
4. 끌기 표시 outline 간격을 0으로 해 배경이 점선까지 이어진다(배치는 움직이지 않음).
5. 401이면 성공 안내·실패 안내·1쪽 이동을 모두 하지 않는다.
검사: 단위 188개·lint·typecheck 통과, `admin-media-preview` 18개 통과.

### ③ 독립 검증 (test-engineer)

구현은 고치지 않았다. 아래 판단은 직접 실행·재현한 결과다(구현자의 주장은 근거로 쓰지 않았다).

**① 구현자가 "테스트 쪽 문제"라고 한 5건: 모두 테스트 문제였다**
1. `admin-media-upload` "올리기 버튼은 포커스를 유지한 채 aria-disabled": Playwright `click()`이 aria-disabled 해제를 기다렸다. `click({ force: true })`로 올리는 중에 실제로 누르게 하고, 누른 직후에도 aria-disabled임을 확인한다. 고르기 창이 안 열리는 것은 그대로 본다.
2. "끝난 뒤에는 창을 닫아도 경고가 없다": `waitForEvent('close')`를 먼저 걸고 닫는다. 경고가 떴다면 핸들러가 머물러 닫히지 않아 시간 초과로 실패한다. 올리는 중 시험에는 "경고에서 머물면 화면이 그대로이고 올리기는 끝까지 간다"를 더했다.
3. GIF 다운로드: `page.route` 응답을 `<a download>`로 받으면 취소되는 것을 재현했다(같은 링크 구현으로 이미지·PDF는 통과). 픽스처 서버가 `/uploads/fixtures/anim-<n>.gif`를 실제 1×1 GIF로 주도록 하고(`e2e/fixtures/server.ts`, 픽스처 시험 1개 추가) 시험은 그 주소를 쓴다. `GIF89a` 내용까지 확인한다.
4. `admin-media-layout` 간헐 실패: 원인은 서버 메모리의 공유(다른 시험이 20개 넘게 더해 시험 파일이 1쪽 밖으로 밀림)였다. 목록 응답(GET)을 정해 둔 목록으로 고정했다(`mockMediaList`가 `kind`·`unused`를 서버처럼 거른다). 기본 병렬 `--repeat-each=5`(215개) 통과.
5. `openMedia`(`e2e/helpers/admin.ts`): 모든 이미지를 하나씩 화면 가운데로 가져와 실제로 불러온 뒤(decode) 맨 위로 돌아오고, 안 불러온 이미지가 0개인지 확인한다. 규칙 준수·넘침 시험의 시간 초과가 사라졌다.

**② 픽스처가 PDF를 DOCUMENT로 저장하는 위험**: 실제 위험이었다. `admin-media.spec`의 "마지막 쪽의 마지막 파일을 삭제하면 이전 쪽으로 이동한다"가 문서 개수를 읽고 20n+1로 맞추는데, 병렬로 도는 PDF 올리기·이력서 올리기가 그 사이에 문서를 더하면 어긋난다. 맞추기부터 화면에 카드가 정확히 하나 보일 때까지를 `toPass`로 다시 하도록 바꿨다(삭제 직전의 짧은 틈만 남는다). 지우거나 약하게 만든 검사는 없다.

**③ 더한 시험** (규약·필수 검증 대조에서 빠졌던 것)
- 단위 `MediaLibrary.upload.spec`: 앞 파일 성공 뒤 401(안내·성공 안내·이동 없음, 남은 파일 없음), 올리는 중 주소가 여러 번 바뀐 뒤 끝났을 때의 주소로 1쪽 판단(2건), 같은 틱 두 번 놓기·두 번 고르기(2건)
- 단위 `MediaLibrary.preview.spec`: 열린 동안 다른 곳에서 지워져 목록에서 빠져도 큰 창 유지, 지운 뒤 카드 없음·다른 이미지의 "n / 전체"에서 제외
- 단위 `download-name.spec`: 한글·공백·`#`·`%` 이름 3건
- E2E `admin-media-upload`: 앞 파일 성공 뒤 401(로그인 이동, 나머지 미전송), 끌기 전후·끄는 동안 배치 이동 0(제목·탭·카드·버튼 좌표와 문서 크기)
- E2E `admin-media-preview`: 이미지 하나일 때 실제 화살표 키, 폭별 이전·다음 배치(768 미만은 이미지 아래 한 줄·이미지가 창 폭 80% 이상, 768 이상은 양옆), 포커스 선(카드 미리보기 버튼은 Tab으로 닿아 선이 그려지고 카드 안에 있음, 창 안 버튼도 선이 그려짐)
- E2E `admin-media-download`: 한글·공백·`#`·`%` 이름의 실제 다운로드 이름·내용
- 고친 시험: 놓을 자리 표시가 "벗어나면 되돌아온다"는 배경 전환 중 값을 읽어 간헐 실패 → `expect.poll`. 올린 순서 확인은 병렬 시험이 1쪽 밖으로 미는 경우를 견디게 "가장 최근 것은 맨 위, 보이는 것은 올린 순서의 반대"로 바꿈

**④ 결함 주입**: 못 했다. `frontend/src/features/admin-media/**` 수정이 소유권 훅에 막혔고(test-engineer 범위 밖) 우회하지 않았다. 대신 구현 코드를 읽어 "이 결함이면 어느 시험이 잡는가"만 대조했다(실행한 확인이 아님): 같은 틱 두 번 놓기(`runningRef` 제거) → 단위 2건, 401 뒤 안내(`signedOut` 반환 제거) → 단위 3건·E2E 2건, 끌기 판별(`types`에 Files) → 단위 글자 끌기·E2E 글자 끌기, 큰 창 중 받기(`blocked`) → 단위·E2E 각 2건, 다운로드 이름 → 단위 `download-name`·카드·창·E2E, 이전·다음 끝 표시(`hasNext`) → 단위·E2E, 이미지 하나 버튼(`showSteps`) → 단위·E2E, 화면 이탈(`mountedRef`) → 단위 1건. 결함 주입 확인은 오케스트레이터가 훅 범위를 풀어 주면 다시 한다.

**⑤ 풀스택 E2E**: 실행하지 않았다. 새 화면과 이름·구조(`list "미디어 목록"`, `<이름> 크게 보기`·다운로드 링크, `이미지 올리기`, 크게 보기 창의 `다운로드`)가 `e2e/fullstack/admin-media.spec.ts`의 로케이터와 맞는지 코드로 대조했고 어긋남은 없었다. CI에서 처음 실행된다.

**⑥ 검사 결과(기본 병렬)**: 단위 5,737개 통과, `eslint` 오류 0(기존 경고 1건 `MdImage.tsx`), `tsc --noEmit` 통과, prettier 통과. E2E prod(`admin-media*`·`admin-image-picker`·`admin-profile`·`admin-rule-compliance`·`admin-axe`·`admin-layout-overflow`·`admin-menu*`·`admin-shell*`·`admin-list-tables*`) 977개 모두 통과. 시각 회귀·풀스택·`pnpm verify`는 실행하지 않았다.

**알아 둘 점**: (a) `admin-media.spec.ts`는 한 파일이 serial이라 `--repeat-each`로 자기 자신을 겹쳐 돌리면(예: 5) 문서 20개 쪽 계산이 어긋나 간헐 실패한다. 기본 실행에서는 통과하며 기존 설계의 한계다. (b) 구현은 파일 하나가 올라갈 때마다 목록을 새로 불러온다(공용 올리기 훅의 무효화). 규약 11("끝났을 때")과 어긋나지는 않지만 올리는 중에도 목록이 갱신된다. (c) 구현 결함은 찾지 못했다.


**③ 추가 보강 (오케스트레이터 결함 주입 뒤)**: 결함 주입은 오케스트레이터가 했다.
- `use-media-upload-flow`의 `query.kind === uploadedKind` 놓침: 옮긴 탭이 1쪽이라 못 잡았다. 다른 탭(문서) 2쪽을 보는 동안 이미지 올리기가 끝나도 주소를 옮기지 않는 단위 시험을 더했다.
- `use-file-drop`의 `drop()` `blocked` 놓침: 시험이 영역 밖(창 자체)에 놓았다. 큰 창·삭제 확인창이 열린 채 끌어 놓는 영역 안(h1)에 놓아도 요청 0건이고 기본 동작이 막히는 단위 시험 2건을 더했다.
- `admin-media-upload` 503 시험 간헐 실패: 병렬 시험이 공유 서버에 이미지를 20개 넘게 더해 방금 올린 파일이 1쪽 밖으로 밀리는 것이 원인이었다. `pinUploadedOnTop`(올리기 응답을 기록해 목록 1쪽 맨 앞에 끼움)을 카드가 보이기를 기다리는 8개 시험에 적용했다. "올린 파일이 1쪽에 보인다"는 서버 목록 그대로 보는 시험(순차 올리기, 2쪽에서 올리기)에 남겼다. `--repeat-each=5`를 두 번 돌려 110개 모두 통과했다.

### ④ 오케스트레이터 확인

- 화면: 목록·크게 보기를 폭 5개(1440은 두 테마)로, 문서 탭·실패 안내·끌어 놓기 표시를 1440에서 찍어 봤다. 768 미만 크게 보기 배치, 머리글, 포커스 선, 끌어 놓기 표시, 401 뒤 안내를 보완하게 했고(`88b2544e`), 끌어 놓는 자리 여백과 순번 줄바꿈은 직접 고쳤다(`34d63baf`)
- 결함 주입 14가지(단위만 실행, 모두 되돌림): 같은 틱 가드, 떠난 뒤 중단, 실패 뒤 계속, 사전 검사, 다른 탭의 쪽 이동, 글자 끌기, 창이 열린 동안 놓기, 본문 밖 놓기, 다운로드 확장자, 마지막 이미지, 이미지 key, 연 때의 목록, 이탈 경고, 401. 처음에 2가지를 놓쳐 테스트를 보강했고 지금은 모두 잡는다
- 깨끗한 클론(`b8f9bf60`): `pnpm install --frozen-lockfile`, `pnpm verify`, `pnpm test:e2e`(3,099건), 백엔드 없는 프론트 Docker 빌드 모두 통과. 풀스택 E2E와 시각 회귀는 CI에서 확인한다
- 첫 CI(`a9ce82df`): 시각 회귀는 예상한 미디어 화면에서 실패했다. 풀스택 E2E는 2건이 예상 밖으로 실패했다. `fullstack/admin-experiences.spec.ts` ③과 `fullstack/admin-projects.spec.ts` ③이 미디어 화면을 옛 표의 행으로 찾고 있었다(그 뒤 3건은 실행되지 않음). 확인하는 내용은 그대로 두고 카드 목록에서 찾게 고쳤다. 로컬 풀스택 실행에서 미디어·경력·프로젝트 11건이 모두 통과했다
- 기준 이미지: CI에서 만든 `admin-media` 10장을 받아, 그중 6장(1920·1440·1024·768·375, 두 테마 섞음)을 눈으로 확인하고 갱신했다
- 두 번째 CI(`7c17bc50`): 미디어 시각 회귀만 흔들렸다(1920 Light 실패, 1440 Dark는 재시도에서 통과. 25~43픽셀, 카드 위쪽 둥근 모서리의 색 1~2단계). 같은 커밋으로 이미지를 세 번 만들어도 1440·1920이 서로 달랐다. 로컬에서 비교 없이 25번씩 찍어 보니 스크롤을 빼도 4가지가 나왔고, 다 불러온 뒤 화면 전체를 다시 그리면 모두 같았다. `helpers/admin.ts`의 미디어 준비 끝에 `repaintAll`을 더했고, 5폭 × 2테마를 30번씩 찍어 모두 같음을 확인했다. 기준 이미지 10장은 이 상태로 다시 만든다
- 다시 만든 기준 이미지(`100e61e2`에서 세 번): 두 번(Intel 8370C, EPYC 9V74)은 10장이 모두 같았고, 지금 기준과는 1440·1920 4장의 모서리만 달라 그 4장을 갱신했다. 나머지 한 번(EPYC 7763)은 로고·메뉴·파일 이름의 글자만 달랐고(#115) 모서리는 같아 쓰지 않았다
- 세 번째 CI(`100e61e2`, Intel 8573C): 시각 회귀가 바꾸지 않은 공개·관리자 화면까지 225건 실패했다(#115의 대량 재발로 판단). 그 밖의 검사는 모두 통과했다
- 에러 수정 횟수: 자체 검사 1 · CI 2
