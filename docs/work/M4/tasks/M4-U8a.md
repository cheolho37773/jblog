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
- `lib/download-name.ts`의 `downloadNameOf({ originalName, url }): string`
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
7. **진행 안내**(`aria-live="polite"`): 올리는 동안 "N개 중 M번째 파일을 올리는 중…", 끝나면 "N개를 올렸습니다."(성공이 1개 이상일 때)
8. **실패 안내**(`role="alert"`): "올리지 못한 파일 N개"와 목록 "<파일 이름>: <이유>". 이유는 지금의 `media-messages` 문구. 다음 올리기를 시작하거나 "안내 닫기"를 누르면 사라진다
9. 401이면 로그인으로 보내는 중이므로 안내 없이 남은 파일을 보내지 않는다
10. 올리는 동안 올리기 버튼은 `aria-disabled`(포커스 유지)이고, 끌어 놓은 파일은 받지 않고 "올리는 중입니다. 끝난 뒤 다시 올려 주세요."를 알린다. 탭·쪽은 옮길 수 있고, 시작한 종류로 계속 올린다. 새로고침·창 닫기는 브라우저 경고(`useUnloadWarning`)
11. 성공이 1개 이상이면 목록을 새로 불러오고, 끝났을 때 같은 탭의 1쪽이 아니면 1쪽으로 옮긴다("미사용만"은 유지). 다른 탭을 보고 있으면 옮기지 않는다. 화면을 떠났으면 남은 파일을 보내지 않고 주소도 바꾸지 않는다
12. 끌고 있는 동안 화면에 놓을 자리를 표시한다(테두리·배경). 파일이 아닌 것(글자·링크)을 끌면 반응하지 않는다. 사이드바처럼 본문 밖에 파일을 놓아도 브라우저가 그 파일을 열지 않는다. 큰 창이나 확인창이 열려 있으면 받지 않는다

### 다운로드·크게 보기

13. **다운로드**: `/uploads/…` 주소를 `download` 속성의 일반 링크로 연다(새 API 없음). 파일 이름은 원래 이름에서 확장자만 저장된 파일의 것으로 바꾼다: `photo.JPG`→`photo.webp`, `a.b.png`→`a.b.webp`, `이름`(확장자 없음)→`이름.webp`, 확장자가 같으면(대소문자 무시) 그대로
14. **크게 보기**: 화면을 거의 채우는 모달. 위에 파일 이름·"가로 × 세로 · 크기"·"n / 전체"와 다운로드·주소 복사·닫기, 가운데 이미지. 비율을 지켜 창 안에 다 보이고 원본보다 키우지 않는다. 이름이 길어도 버튼이 밀려나지 않는다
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
  - [ ] 카드 모양·이름·폭별 열 수(1440·1024·768·375·320)
  - [ ] 버튼·끌어 놓기로 이미지 여러 개, PDF 올리기. 순서대로 하나씩. 끝난 뒤 목록 1쪽에 보임
  - [ ] 이미지·GIF·PDF 다운로드 이름, 풀스택에서 실제 파일 내용(CI)
  - [ ] 크게 보기: 열기·이전·다음·화살표·Esc·포커스 복귀·주소 복사
- 거부·회귀
  - [ ] 형식·크기 거부는 요청 없음, 일부 실패, 413·400·503, 401에서 중단
  - [ ] 올리는 중 다시 올리기 막기, 탭 이동, 화면 떠나기, 새로고침 경고
  - [ ] 파일이 아닌 끌기, 본문 밖에 놓기, 창이 열린 동안 놓기
  - [ ] 삭제 204·409·404·500·401, 미사용만, 쪽 보정, 뒤로 가기
  - [ ] 이미지 선택 창·프로필 이력서 올리기 회귀
  - [ ] 가로 넘침 없음, axe 위반 없음, 터치 영역 44
  - [ ] `pnpm verify`, E2E, 풀스택 E2E(CI)

## 인계 노트
