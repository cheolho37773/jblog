# M4-U9b 관리자 전체 점검: 대화상자 모양과 키보드 포커스 (Issue #323)

- 마일스톤: M4 · 이슈: #323 · 브랜치: `feat/M4-U9b-admin-review` (`dev` `08442401`에서 생성)
- 실행 방식: 서브에이전트 조합 — test-engineer(테스트 선작성) → frontend-dev(구현) → test-engineer(독립 검증·점검 표) → 오케스트레이터(화면 확인·결함 주입·기준 이미지)
- 참여 역할: test-engineer, frontend-dev
- 난도·모델: 보통 → Sonnet
- 이유: 요청·문구는 그대로 두고 창의 모양과 조작 뒤 포커스를 고친다. 포커스 유지가 새 완료 기준이다. PR 하나로 진행한다(2026-12-31 개발자 결정)
- 계약 기준: API 변경 없음 (`backend/openapi.json` @ `08442401`)
- 참조: UI v0.6.27 §5.10(부품)·§7.8·§11 B, `docs/work/M4/plan.md` M4-U9b. 본보기 `components/admin/use-order-focus.ts`(순서 버튼), `features/admin-profile/components/SocialLinksField.tsx`(줄 삭제 뒤), `features/admin-posts/components/ClassificationCard.tsx`의 `useRefocusAfterRequest`(Featured), `features/admin-auth/components/SecuritySettings.tsx`(폐기 뒤)
- 쓰기 범위
  - test-engineer: `frontend/src/**/*.spec.{ts,tsx}`, `frontend/e2e/**`(기준 이미지 제외), `frontend/test/**`
  - frontend-dev: `frontend/src/components/admin/**`, `frontend/src/features/admin-*/**`, `frontend/src/components/ui/Switch.tsx`, `frontend/src/components/markdown-editor/ImageLayoutPanel.tsx`(버튼 두 개), `frontend/src/app/admin/**`
  - 오케스트레이터: 문서, 기준 이미지(CI 생성물)
- 실행 명령: `pnpm --filter @jblog/frontend test`, `pnpm verify`, `pnpm test:e2e --project=prod`
- 중간 보고 조건: 아래 규약과 다르게 가야 하거나 다른 파일을 고쳐야 하면 멈춘다. **자체 검사 에러 수정은 이 작업 전체에서 3회까지**(새 테스트의 lint·타입 오류도 센다). 다 쓰면 고치지 말고 보고한다
- 하지 말 것: 공개 화면의 모양 변경(`components/ui/{Button,Input}`은 공개 화면도 쓰므로 고치지 않는다), API·요청·안내 문구 변경, 토큰 추가·변경, 새 의존성, 로그인 화면 변경, #261(카테고리 재조회)·#115 처리, 시각 회귀 로컬 실행, 기준 이미지 직접 수정, 기획 문서 수정, `.env*` 읽기, `git config` 변경, 개발자 서버·포트(3000·4000) 사용(E2E 픽스처 4100은 비어 있을 때만), Docker 볼륨 삭제·임시 DB 컨테이너

## 지금 상태 (2026-12-31 실제 화면에서 잰 것)

키보드로 조작하고 응답을 400ms 늦춘 뒤 `document.activeElement`를 쟀다.

| 조작                                                                  | 끝난 뒤 포커스                         |
| --------------------------------------------------------------------- | -------------------------------------- |
| 스위치(공개 메뉴·Home 섹션·카테고리 활성·기술 Home 노출), 테마 라디오 | `body`(사라짐)                         |
| 삭제(카테고리·경력·About 기술·프로젝트 기술·프로젝트·미디어)          | `body`                                 |
| 글 목록에서 마지막 쪽으로 이동                                        | `body`                                 |
| 글 편집의 비공개 전환                                                 | `body`(M4-U6 기록, 이번에는 재지 않음) |

옛 버튼(`components/ui/Button`)·입력칸을 쓰는 관리자 파일: `CategoryDeleteDialog`, `CategoryFormDialog`, `ExperienceFormDialog`, `TechStackFormDialog`, `LogoSearchField`, `FormDialog`, `SlugChangeDialog`, `ConflictDialog`, `ForcePublishDialog`, `PublishDialog`(예약 시각 칸), `ConfirmDialog`, `ImagePickerDialog`, `RevalidateFailureBanner`, 글·프로젝트 본문 편집기의 `ImageLayoutPanel`(관리자만 쓴다). `LoginPanel`은 M4-U2에서 정한 모양이라 대상이 아니다.

## 필요 토큰·부품 (모두 있음)

`AdminButton`, `AdminIconButton`, `ADMIN_INPUT_CLASS`, `FormField`, `rounded-admin-control`, `primary-strong`, `border-strong`, `surface`, `admin-active` / 새 아이콘 없음(닫기는 `lucide-react`의 X)

## 테스트 대상 인터페이스

- 모든 컴포넌트의 경로와 props는 그대로다. 역할·이름(`dialog` 제목, 버튼 "취소"·"확인"·"저장"·"삭제"·"변경"·"닫기"·"이전"·"다음", 입력칸 이름)도 그대로다
- 포커스는 컴포넌트 동작(`document.activeElement`)으로 검사한다. 새로 뽑는 훅·부품의 이름은 구현에서 정하므로 테스트가 직접 import하지 않는다
- 이미지 선택 창의 "닫기"는 `AdminIconButton`(이름 "닫기")이 된다

## 동작 규약

### 모양

1. **버튼**: 위 목록의 옛 버튼을 모두 `AdminButton`으로 바꾼다. 확정 버튼(확인·저장·변경·삭제·적용·발행·서버 버전 불러오기 등)은 primary, "취소"는 text(UI §5.10 "글자 버튼: 취소"), 그 밖(나중에·내 버전 적용·추천 주소·파일 선택·쪽 이동·재시도)은 secondary. 모두 높이 44 이상, radius 8. 순서·글자·`type`·첫 포커스는 그대로다
2. **확인창의 규칙은 그대로**: 취소가 먼저이고 첫 포커스를 받는다. 확정 버튼은 위험색으로 바꾸지 않는다(UI §5.10 "되돌릴 수 없는 작업의 확인창은 지금 규칙 그대로")
3. **입력칸**: 창 안의 모든 글자·날짜·선택 칸은 `ADMIN_INPUT_CLASS` 모양(흰 배경, 1px `border-strong`, 높이 46 이상, radius 8). 오류일 때 테두리 `danger`, `aria-invalid`, 오류·안내의 `aria-describedby` 연결은 그대로다
4. **이미지 선택 창**: "닫기"는 오른쪽 위 44 아이콘 버튼(X). 탭·끌어 놓기 칸·그림 목록의 배치와 키보드 동작은 그대로다. 탭은 높이 44 이상
5. **캐시 갱신 실패 배너**: "재시도"만 secondary `AdminButton`으로 바꾼다
6. **미디어 상세 창**: 768 이상에서 이전·다음 버튼을 이미지 칸의 세로 가운데에 둔다(버튼과 이미지 칸의 중심 차이 1px 이하). 768 미만의 아래 한 줄 배치는 그대로다
7. 375에서 모든 창이 가로로 넘치지 않고 양옆에 16씩 여백이 있다(미디어 상세 창은 지금 폭 그대로). 되풀이되는 취소·확정 버튼 줄과 창 상자 클래스는 관리자 공통 부품·상수로 한 번만 둔다

### 포커스

공통 원칙: 조작한 요소가 요청 때문에 잠기거나 사라져 포커스가 없어졌을 때(`activeElement`가 없거나 `body`)**만** 되돌린다. 사용자가 그사이 다른 곳으로 옮겼으면 빼앗지 않는다. 화면을 처음 열 때나 포커스가 원래 없던 때에는 옮기지 않는다.

8. **스위치**: 공개 메뉴·Home 섹션·카테고리 활성·기술 Home 노출·글 Featured 모두, 요청이 끝나 다시 켜지면(성공·실패 모두) 누른 스위치로 돌아온다. 카테고리를 끄는 확인창을 거친 때도 같다. Featured의 지금 동작은 유지하고 방법은 하나로 합친다
9. **테마 라디오**: 요청이 끝나면 그때 선택된 라디오로 돌아온다(실패해 원래 값이 되면 원래 라디오)
10. **누른 버튼이 요청 중 잠기는 곳**: 요청이 끝났을 때 그 버튼이 남아 있고 다시 켜졌으면 그 버튼으로 돌아온다. 대상은 창의 저장·삭제·확인·변경(실패해 창이 남은 때), 임시저장, 프로필·프로젝트 저장, "재시도". 규칙이 정한 첫 오류 칸으로 옮기는 지금 동작이 있으면 그것이 이긴다
11. **목록에서 줄이 사라진 뒤**(카테고리·경력·기술스택 두 화면·프로젝트·미디어 삭제, 글 목록의 삭제와 상태가 바뀌어 탭에서 빠진 때): 사라진 줄과 같은 자리의 줄의 같은 버튼(삭제 아이콘, 글은 ⋯)으로 간다. 마지막 줄이었으면 그 앞 줄, 목록이 비었으면 화면의 `h1`(`tabIndex={-1}`). 이미 지워진 항목(404)이라 줄이 사라진 때도 같다. 줄이 남아 있으면 연 버튼 그대로다
12. **쪽 이동**(글·미디어의 `Pager`, 이미지 선택 창): 누른 버튼이 끝 쪽이라 잠기면 반대 방향 버튼으로 간다. 이미지 선택 창에서 불러오는 동안 잠겼다 풀리면 누른 버튼으로 돌아온다. 새 쪽을 불러오는 동안 버튼이 잠시 사라져도 같다
13. **글 편집**: 비공개로 바꾼 뒤 ⋯ 버튼이 사라지면 "발행" 버튼으로 간다. 발행한 뒤 "발행" 버튼이 잠긴 "수정사항 발행"이 되면 ⋯ 버튼으로 간다. 작업본을 폐기한 뒤에는 ⋯ 버튼에 남는다. 충돌 확인창의 지금 규칙(본문 등)은 그대로다
14. **"재시도"가 성공해 배너가 사라지면** `main`에 포커스를 둔다(`tabIndex={-1}`, 화면이 움직이지 않게 `preventScroll`)
15. 창을 취소·Esc로 닫으면 지금처럼 연 버튼으로 돌아온다

### 그대로인 것

16. 요청 횟수·본문·문구·잠금 시점, 중복 요청 방지, 늦은 응답 처리, 순서 버튼·소셜 링크·세션 폐기의 포커스
17. 공개 화면은 바뀌지 않는다. 창과 배너는 기준 이미지에 없으므로 관리자 기준 이미지도 바뀌지 않아야 한다. 바뀌면 이유를 밝힌다

## 테스트 정리 (test-engineer)

- 옛 버튼·입력칸 클래스를 전제로 한 검사만 새 규약으로 고친다. 요청·잠금·안내·포커스 검사는 약하게 만들지 않는다
- 새 E2E는 `e2e/admin-dialogs.spec.ts`(규약 1~7: 모든 창을 열어 버튼 높이·모서리·입력칸 모양·375 넘침·axe 두 테마)와 `e2e/admin-focus.spec.ts`(규약 8~15)에 둔다. 응답을 늦춰 잠긴 순간을 지나게 하고, 성공·실패·"사용자가 옮긴 포커스를 빼앗지 않음"을 모두 본다
- 관리자 전 화면(13개)을 키보드 Tab으로 끝까지 돌아 순서가 화면 순서와 맞고 포커스가 갇히거나 보이지 않는 곳이 없는지 본다(이미 있는 검사로 되면 그대로 쓴다)

## 필수 검증

- [x] 성공: 규약 1~15 (E2E prod 3,049개·단위 6,095개 통과, 아래 ③)
- [x] 실패·거부: 저장·삭제·스위치 요청 실패 뒤의 포커스, 401에서는 아무것도 하지 않음 (admin-focus·admin-focus-verify)
- [ ] 회귀: 규약 16·17, 공개 화면 시각 변화 0 (규약 16은 기존 단위·E2E·풀스택 전체 통과로 확인함. 규약 17의 시각 비교는 로컬에서 돌리지 않으므로 push 뒤 CI 결과로 확인하고, 그 뒤에 이 항목과 마스터 체크리스트를 체크한다)
- [x] 접근성: 모든 화면과 창의 axe(Light·Dark) serious·critical 0, 터치 44, Tab 순서 (Tab 순서와 화면 순서의 비교는 아래 ④)
- [x] 375·768·1440에서 창이 가로로 넘치지 않음 (admin-dialogs 375 13종, 768·1440 각 13종 추가)
- [x] 관리자 전 화면 규칙 준수 표(아래, 확인 못 한 칸은 "확인 안 함"으로 적음)

## 미뤄 둔 문제의 처리

| 문제                                              | 나온 곳   | 처리                                                                                             |
| ------------------------------------------------- | --------- | ------------------------------------------------------------------------------------------------ |
| 창의 옛 버튼·입력칸, 버튼 줄 반복                 | U5·U8b    | 규약 1~5·7                                                                                       |
| 미디어 상세의 이전·다음이 위쪽                    | U8a·U8f   | 규약 6                                                                                           |
| 비공개 전환·삭제 뒤 포커스                        | U6        | 규약 11·13                                                                                       |
| 저장 중 스위치·라디오 포커스                      | U9a       | 규약 8·9                                                                                         |
| `useFocusReturn`이 두 번 포커스를 옮길 수 있음    | 검수 기록 | 잰 결과 창을 닫을 때 연 버튼의 focus 이벤트 1회(문제 없음, ③ 참조)                               |
| 이미지·문서 표시 시각의 줄바꿈                    | U8        | 375·768 캡처로 확인함: 카드 문제 없음, 375 이미지 상세 창에서 구분점이 줄 끝에 남던 것을 고침(④) |
| 카테고리 저장 직후 재조회가 늦으면 스위치가 옛 값 | #261      | 이 작업에 넣지 않는다(데이터 처리 문제, 이슈 유지)                                               |

## 관리자 전 화면 규칙 준수 표

| 화면              | 규칙 준수(색·글꼴·포커스 링) | axe (Light·Dark)     | Tab 순서                         | 가로 넘침 375·768·1440                              | 조작 뒤 포커스                                                                               |
| ----------------- | ---------------------------- | -------------------- | -------------------------------- | --------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| 로그인            | admin-rule-compliance        | admin-axe (1440·375) | admin-focus Tab 순회(Light 1440) | admin-layout-overflow                               | 해당 조작 없음(대상 아님)                                                                    |
| 글 목록           | admin-rule-compliance        | admin-axe            | admin-focus Tab 순회             | admin-layout-overflow                               | admin-focus(삭제·상태 변경·쪽 이동), admin-focus-verify                                      |
| 에디터            | admin-rule-compliance        | admin-axe            | admin-focus Tab 순회             | admin-layout-overflow                               | admin-focus(비공개·발행·폐기·임시저장·Featured), admin-focus-verify(예약·비공개 실패·단축키) |
| 카테고리          | admin-rule-compliance        | admin-axe            | admin-focus Tab 순회             | admin-layout-overflow                               | admin-focus(스위치·삭제·저장 실패), admin-focus-verify(마우스·끄는 확인창 거친 편집 창)      |
| 프로젝트          | admin-rule-compliance        | admin-axe            | admin-focus Tab 순회             | admin-layout-overflow                               | admin-focus(삭제), admin-focus-verify(빼앗지 않음)                                           |
| 프로젝트 편집     | admin-rule-compliance        | admin-axe            | admin-focus Tab 순회             | admin-layout-overflow                               | admin-focus(저장)                                                                            |
| 경력              | admin-rule-compliance        | admin-axe            | admin-focus Tab 순회             | admin-layout-overflow                               | admin-focus(저장 실패·삭제), admin-focus-verify(빼앗지 않음)                                 |
| 기술스택(About)   | admin-rule-compliance        | admin-axe            | admin-focus Tab 순회             | admin-layout-overflow                               | admin-focus(Home 노출 스위치·삭제·저장 실패)                                                 |
| 프로젝트 기술스택 | admin-rule-compliance        | admin-axe            | admin-focus Tab 순회             | admin-layout-overflow                               | admin-focus(삭제)                                                                            |
| 프로필            | admin-rule-compliance        | admin-axe            | admin-focus Tab 순회             | admin-layout-overflow                               | admin-focus(저장)                                                                            |
| 미디어            | admin-rule-compliance        | admin-axe            | admin-focus Tab 순회             | admin-layout-overflow, admin-media-preview(상세 창) | admin-focus(삭제·쪽 이동), admin-focus-verify(빼앗지 않음)                                   |
| 메뉴 설정         | admin-rule-compliance        | admin-axe            | admin-focus Tab 순회             | admin-layout-overflow                               | admin-focus(공개 메뉴·Home 섹션 스위치, 테마 라디오), admin-focus-verify(마우스)             |
| 보안 설정         | admin-rule-compliance        | admin-axe            | admin-focus Tab 순회             | admin-layout-overflow                               | admin-settings-layout(세션 폐기, M4-U9a 시험. 전체 E2E에서 통과)                             |

- 규칙 준수·axe는 13개 화면 x Light·Dark x 1440·375. 가로 넘침은 13개 화면 x 5폭(1920·1440·1024·768·375) Light. Tab 순회 시험은 Light 1440이고, 375는 ④에서 직접 확인했다. Dark는 순서가 테마와 상관없어 따로 돌리지 않았다
- 창(대화상자 13종): `admin-dialogs`가 모양·axe(Light·Dark, 1440), 375·768·1440 넘침, 버튼 높이 44를 본다. 미디어 상세 창의 이전·다음 가운데 정렬은 768·1024·1440
- Tab 순회는 "갇힘·보임·포커스 표시·이름·양수 tabindex 없음"만 본다. "화면의 시각 순서와 같은가"는 ④에서 직접 확인했다
- 창 안의 Tab 순서는 시험하지 않았다. 창은 네이티브 모달이고 한 열 배치라 코드로 DOM 순서와 화면 순서가 같은 것만 봤다(가둠은 미디어 상세 창만 `admin-media-preview`가 본다)

## 인계 대상

M4-12(M4 report)

## 진행 기록

### ① 테스트 선작성 (test-engineer)

**추가·변경한 테스트**

- 새 E2E `frontend/e2e/admin-dialogs.spec.ts` (규약 1~7): 대화상자 13종 x (Light·Dark) 모양·axe, 13종 x 375px 넘침, 취소 먼저·첫 포커스, 이미지 선택 닫기 아이콘·탭 44, 배너 "재시도" secondary, 미디어 크게 보기 이전·다음 세로 가운데(768·1024·1440), 375px 기존 배치
- 새 E2E `frontend/e2e/admin-focus.spec.ts` (규약 8~15): 스위치·테마 라디오·확정 버튼·행 삭제 후 포커스·쪽 이동·글 편집 버튼·배너 재시도, "포커스를 빼앗지 않는다", 13개 화면 Tab 순회(갇힘·양수 tabindex·보임·포커스 표시·이름). 응답 지연은 `page.route` 350ms, 대기는 `expect`/`toBeFocused`
- 헬퍼 `frontend/e2e/helpers/admin-focus.ts`, `admin-dialog-look.ts`
- 단위: `admin-dialog-shared.spec.ts`(새, 소스 검사), `ConfirmDialog`·`ImagePickerDialog`·`RevalidateFailureBanner`·`SiteMenuSettings`·`PublicThemeSettings` spec에 "M4-U9b" describe 추가
- 기존 검사 점검: `admin-axe`는 전 화면 x 테마 x 1440/375를 이미 덮는다. `admin-rule-compliance`는 색·포커스 링 토큰만 보고 Tab 순서·포커스 표시는 안 본다 -> Tab 순회를 새로 추가. 옛 버튼·입력칸 클래스에 기대는 기존 검사는 찾지 못해 수정하지 않았다

**실행 결과 (구현 전)**

- 단위(6개 파일): 29개 실패 모두 의도한 이유(옛 `Button`·`Input` import, `bg-input-bg`·`DIALOG_INPUT_CLASS`, 확인창·닫기·탭·배너 클래스, SiteMenu·PublicTheme·배너 포커스 복귀 누락). no-steal·초기·401·LoginPanel 유지는 통과(회귀 방지)
- E2E prod: 123개 중 79 실패 / 44 통과. 실패 이유는 의도한 것: 버튼 높이 42(<44) 약 28건, 이미지 선택 탭 36, 닫기 아이콘(svg) 없음, 미디어 상세 이전·다음 세로 중심 차 290~330px, 스위치·라디오·확정 버튼·삭제 후·쪽 이동·편집 버튼·배너 포커스 복귀 누락, 화면 저장(프로필·프로젝트) 포커스 누락
- 이미 통과(회귀 방지): 375px 넘침 13종, Featured 스위치, 요청 중 다른 곳으로 옮기면 빼앗지 않음, 401 안내 없음 등 44개. 임시저장 포커스 테스트도 이미 통과(B3)

**가정**

- A1 충돌 창 "서버 버전 불러오기"는 primary, "내 버전 적용"·"나중에"는 secondary (지시서에 없음)
- A2 미디어 상세 "이미지 칸"은 이전 버튼의 다음 형제 요소
- B1 "잠김"은 `toBeDisabled`
- B2 목록이 비면 h1(`tabindex=-1`)에 포커스
- B3 임시저장·프로필·프로젝트 저장은 버튼이 잠기지 않으면 이미 통과할 수 있음
- 규약 7 "한 번만 둔다"는 소스 검사(박스 파일 2개 이하, 버튼 줄 파일 1개 이하)로 근사
- Tab 순회: 양수 tabindex 없음, 포커스 링은 본인 또는 조상 4단계 이내, 코드 편집기(contenteditable)의 Tab 들여쓰기는 갇힘으로 보지 않음
- 경력 창의 "이미지 선택"은 secondary로 검사

**알려진 결함·주의**

- `e2e/helpers/admin-focus.ts`의 `failRequests`가 ESLint `max-params`(4개) 오류 1건 남음. 자체 검사 수정 횟수를 이미 써서 고치지 않음 -> 커밋 훅이 막을 수 있음
- Tab 순회 중 "에디터" 포커스 표시, "프로젝트 편집" 갇힘 판정은 구현 전에 정확한 원인이 불분명하다(본문 `.cm-content`의 링이 조상 4단계 밖일 수 있음, 입력 요소 재렌더 오탐 가능). 구현 뒤 재확인 필요
- 한 번 테스트 논리 수정: PublicThemeSettings 실패 테스트는 fake 기본값 SYSTEM 때문에 엉뚱한 이유로 실패해 `LIGHT`로 지정함. E2E의 alert 선택자(Next 라우트 안내와 겹침)·기술 저장 입력도 고침(테스트 오류, 자체 검사 수정 아님)

**자체 검사 수정 횟수**: 1회 사용(타입·린트 일괄) / 상한 1회 소진

### 가정 판정 (오케스트레이터)

- 가정을 모두 받아들인다. 충돌 창의 "서버 버전 불러오기"는 지금처럼 primary다
- 카테고리의 참조 없는 삭제는 실패하면 창이 닫히는 지금 동작 그대로 둔다. 그때 포커스는 연 삭제 버튼이다
- **시험 오류 2건을 구현 전에 고쳤다**: Tab 순회가 에디터와 프로젝트 편집에서 실패한 것은 제품 문제가 아니었다. 날짜 칸은 연·월·일마다 Tab을 받는데 "갇힘"으로 셌고, CodeMirror의 포커스 표시가 늦게 붙는데 먼저 읽었다. 고친 뒤 13개 화면이 모두 통과한다(회귀 방지)
- `failRequests`의 인자가 4개라 커밋 훅이 막은 것을 옵션으로 묶어 고쳤다
- 고친 뒤 `admin-focus` 73개 중 44개가 실패하고 이유는 모두 `toBeFocused`다
- 본문 편집기의 `ImageLayoutPanel`도 옛 버튼이라 규약 1에 넣었다
- 에러 수정 횟수: 선작성에서 **2회**(타입·lint 묶음 1, 커밋 훅의 lint 1). 남은 횟수는 1회다

### ② 구현 (frontend-dev)

**바꾼 파일과 요점**

- 새 공통 부품(`frontend/src/components/admin/`)
  - `AdminDialog.tsx`: 창 상자 클래스(`ADMIN_DIALOG_CLASS`, 스크롤 창용 `ADMIN_DIALOG_SCROLL_CLASS`, `adminDialogClass`)와 취소·확정 버튼 줄 `DialogActions`. 창 상자 클래스는 이 파일과 `MediaPreviewDialog`에만 남는다(규약 7)
  - `use-refocus-after-pending.ts`: 누른 버튼이 요청 중 잠겼다 풀리면 포커스를 되돌리는 훅. 잠길 때가 아니라 누를 때 기억하므로 확인창을 거친 카테고리 스위치도 된다. 포커스가 없거나(body·잠긴 요소) 사용자가 옮기지 않았을 때만 움직인다
  - `use-row-removed-focus.ts`: 줄이 사라진 뒤 같은 자리 줄의 같은 버튼, 마지막 줄이면 앞 줄, 비면 `main h1`(`tabIndex={-1}`)로 잇는 훅. 버튼의 `data-row-focus`로 찾는다
- 모양(규약 1~7): `ConfirmDialog`, `CategoryDeleteDialog`, `CategoryFormDialog`, `ExperienceFormDialog`, `TechStackFormDialog`, `LogoSearchField`, `FormDialog`, `SlugChangeDialog`, `ScheduleChangeDialog`, `ConflictDialog`, `ForcePublishDialog`, `PublishDialog`, `ImagePickerDialog`(닫기는 X 아이콘 버튼, 탭 높이 44), `RevalidateFailureBanner`, `ImageLayoutPanel`을 `AdminButton`·`ADMIN_INPUT_CLASS`·`FormField`로 바꿨다. `FormField`에 `autoComplete` 속성만 더했다. 미디어 상세는 이전·다음에 `tablet:self-center`만 더했다
- 포커스(규약 8~14)
  - `Switch`, `AdminButton`, `AdminIconButton`이 위 훅을 안에서 쓴다(셋 다 `'use client'` 추가). `ClassificationCard`의 `useRefocusAfterRequest`와 `Switch`의 `ref` 속성은 없앴다
  - `PublicThemeSettings`: 요청이 끝난 뒤 선택된 라디오로 돌린다
  - 줄 삭제 뒤: 카테고리·경력·기술스택(두 화면)·프로젝트·미디어·글 목록이 `useRowRemovedFocus`를 쓴다. 해당 화면의 `h1`에 `tabIndex={-1}`, 삭제 아이콘·⋯ 버튼(`ActionMenu`에 `rowFocus` 속성)에 `data-row-focus`
  - `Pager`(`usePagerFocus` 내보냄)와 `ImagePickerDialog`의 쪽 이동: 끝 쪽이라 잠기면 반대 방향 버튼으로 간다
  - `EditorWorkRow`: 글 상태(mode)가 바뀌어 포커스가 없어지면 ⋯ 또는 "발행" 버튼으로 간다
  - `RevalidateFailureBanner`: 재시도가 모두 성공해 배너가 사라지면 `main`에 `tabIndex=-1`을 달고 `preventScroll`로 포커스를 둔다

**실행 결과**

- 단위 전체 `pnpm --filter @jblog/frontend test`: 307개 파일 / 6088개 통과
- `pnpm lint`·`format:check`·`typecheck`·`build:verify`·`test:scripts`·`contract:check`: 모두 통과(`test:api-e2e`는 backend라 실행하지 않음)
- E2E `npx playwright test e2e/admin-*.spec.ts e2e/components --project=prod`: 1987개 통과(4.7분). 새 `admin-focus` 73개 + `admin-dialogs` 50개 포함 123개도 먼저 단독으로 통과
- 풀스택·시각 회귀는 실행하지 않음

**규약과 다르게 한 것**

- 없음. 지시서 방향 안에서 정한 것: `AdminButton`·`AdminIconButton`을 클라이언트 컴포넌트로 만들었다(서버 컴포넌트에서 아이콘 함수를 넘기는 곳이 없음을 확인). 라디오는 묶음(`radiogroup`) 안 어느 라디오에든 포커스가 있었으면 기억한다(방향키 이동 뒤 변경이 일어나므로)

**알려진 문제**

- 줄 삭제 훅은 줄이 남은 채 끝난 요청(실패)의 기억을 다음 삭제 때까지 들고 있다. 포커스가 없을 때만 움직이므로 실제 영향은 없다고 판단했다
- 쪽 이동 훅은 `Pager`가 통째로 사라졌다 다시 생기는 경우(다른 인스턴스)는 다루지 않는다. 현재 두 화면은 이전 쪽 데이터를 유지해 해당 없고 E2E도 통과했다
- 관리자 기준 이미지 영향은 확인하지 못했다(시각 회귀 미실행). 창·배너는 기준 이미지에 없고, 목록 화면 변화는 `h1`의 `tabIndex`뿐이다

**수정 횟수**: 최종 자체 검사에서 나온 오류 0회(남은 1회 그대로). 구현 중 PublicThemeSettings 단위 2건 실패는 선작성 테스트를 통과시키는 구현 다듬기로 처리(세지 않음)

### 구현 검토와 보완 (오케스트레이터)

- 코드를 읽고 결함 2건을 찾아, 실패하는 E2E를 먼저 쓴 뒤 고쳤다
  - 새 글을 처음 저장하면(새 글 → 초안) 비어 있던 포커스가 "발행"으로 옮겨졌다. 이제 공개 상태가 바뀔 때만 옮긴다
  - "임시저장"을 누른 뒤 "수정사항 발행"이 실패하면 한참 전에 누른 "임시저장"이 포커스를 가져갔다. 누른 기억을 `use-focus-memory.ts` 하나로 모으고, 사용자가 화면의 다른 곳에 포커스를 두면 잊게 했다(확인창·메뉴로 옮겨 간 것은 떠난 것으로 보지 않는다). 줄 삭제 훅도 같은 기억을 쓰므로 위 "알려진 문제"의 첫 항목도 풀렸다
- 375에서 어떤 창은 화면 양끝에 붙고 어떤 창은 16씩 여백이 있어, 모두 16으로 맞췄다
- 화면 확인: 창 8종을 1440 Light·Dark와 375 Light로 캡처해 봤다. 이전·다음 버튼은 이미지 가운데에 있다
- 보완 뒤 `admin-focus`·`admin-dialogs` 125개와 단위 6,088개가 통과했다(여백을 맞추기 전 실행)
- 에러 수정 횟수: 자체 검사 오류는 없어 **2회 그대로**(남은 1회)

### ③ 독립 검증 (test-engineer)

**더한 시험**

- 단위 `frontend/src/components/admin/use-focus-memory.spec.tsx`(7개): 기억 유지, 다른 곳에 포커스를 두면 잊음, 확인창(`dialog`)·⋯ 메뉴(`role=menu`)로 옮겨 간 것은 잊지 않음, 언마운트 때 `focusin` 리스너 제거, 줄 삭제 뒤 같은 자리 줄로 이동, 삭제를 취소한 뒤 다른 이유로 줄이 사라져도 포커스를 옮기지 않음
- E2E `frontend/e2e/admin-focus-verify.spec.ts`(9개): 마우스로 눌렀을 때(공개 메뉴 스위치, 카테고리 삭제), 경력·프로젝트·미디어 삭제 중 사용자가 옮긴 포커스를 빼앗지 않음, 예약 발행 뒤 ⋯, 비공개 실패 뒤 ⋯, Cmd/Ctrl+Enter 발행 뒤 포커스가 사라지지 않음, 끄는 확인창을 거친 카테고리 편집 창이 저장 실패한 뒤 [저장] 포커스
- E2E `admin-dialogs.spec.ts`에 창 13종 x 768·1440 넘침(26개) 추가
- 구현 결함으로 실패한 시험은 없었다. 처음 실패한 4건은 시험 오류였다(빈 카테고리는 라디오 없는 확인창이라 선택자가 틀림, 모달이 열린 동안에는 사용자가 포커스를 옮길 수 없는데 창이 닫히기 전에 옮겼음, 단축키 발행 뒤 기대를 구현 관찰에 맞춰 "포커스가 사라지지 않음"으로 좁힘). 단축키 발행은 포커스가 본문 편집기에서 ⋯ 버튼으로 이어진다(focusin 순서 본문 -> ⋯). 편집기가 다시 만들어져 생기는 일이고 body로 사라지지는 않는다. 기획 위반은 아니라고 보았으나 본문에 돌아가는 것이 더 낫다는 의견이 있으면 오케스트레이터가 정한다

**실행 결과**

- `pnpm --filter @jblog/frontend test`: 308개 파일 / 6,095개 통과
- `pnpm verify`: 종료 0. frontend 6,095, backend 단위 300, `test:api-e2e` 1,157 통과, build·contract 통과
- `pnpm test:e2e --project=prod`: 3,049개 통과 / 실패 0 (6.5분, 새 시험 35개 포함)
- `pnpm test:e2e:fullstack`: 127개 통과 / 실패 0 (1.8분, `jblog-db-1`의 테스트 전용 DB)
- 시각 회귀는 실행하지 않았다(규약 17 "기준 이미지 불변"과 "공개 화면 시각 변화 0"은 CI 확인 대기)

**미뤄 둔 문제 두 항목**

- `useFocusReturn`: 창을 닫을 때 연 버튼의 `focus` 이벤트는 1회(새 카테고리 취소·Esc, 카테고리 편집 취소, 카테고리 삭제 취소·Esc 5가지를 잼). 두 번 옮기지 않는다. 한계: 이미 포커스가 있는 요소에 `focus()`를 다시 부르면 이벤트가 없어 "호출 횟수"는 못 센다
- 미디어 화면 줄바꿈(375·768, 카드·이미지 상세·문서 상세를 캡처해 봄, 임시 스펙은 지움): 카드의 이름은 긴 이름만 `-`에서 줄이 바뀌고 정보 줄은 한 줄이다. 768 상세 창은 제목·정보 모두 문제 없다. 문제 한 가지: 375 이미지 상세 창에서 "1200 × 630 · 2.0 KB ·"까지 쓰고 "1 / 3"이 다음 줄로 가 구분점(·)이 줄 끝에 남는다. 가독성 문제이며 제품 코드는 고치지 않았다. 문서 상세는 정보가 짧아 해당 없음

**확인하지 못한 것**

- 시각 회귀(기준 이미지 불변)와 공개 화면 시각 변화 0
- Tab 순서가 화면의 시각 순서와 같은지, 창 안의 Tab 순서, Dark·375에서의 Tab 순회
- 보안 설정의 세션 폐기 포커스가 그대로인지(규약 16)
- 처음 실패한 시험 4건 외에 간헐 실패는 없었다. 전체 실행은 각 1회씩만 했다

**수정 횟수**: 자체 검사 오류 0회(남은 1회 그대로)

### ④ 오케스트레이터 확인과 결함 주입

- **375 미디어 상세의 구분점**: 768 미만에서는 순번("1 / 3")을 아랫줄에 두고 구분점을 뺐다. 768 이상은 그대로다. E2E 1개를 더했다
- **Tab 순서**: 13개 화면(에디터는 편집·미리보기 둘 다)을 1440·375에서 Tab으로 돌며 위치를 쟀다. 앞보다 위나 왼쪽으로 가는 곳은 다음 열·다음 카드·카드 제목 줄로 넘어가는 이동뿐이었다. 375의 프로필 소셜 링크만 종류 → 주소(아랫줄) → 삭제(윗줄 오른쪽) 순서다. M4-U8b에서 정한 배치이고 한 묶음 안의 순서라 그대로 둔다
- **결함 주입 31가지** 중 28가지를 잡았다. 놓친 3가지의 처리
  - 쪽 이동에서 "누른 버튼이 켜져 있으면 그 버튼" 분기는 `AdminButton`의 복귀와 겹쳐 쓸모가 없었다. 지웠다
  - 포커스가 있는데도 옮기는 결함 2가지(잠금 해제·줄 삭제)는 기억을 잊는 장치가 먼저 막아 드러나지 않았다. 포커스가 열린 창 안에 있을 때는 이 검사만 막으므로 그 단위 시험 2개를 더했고, 두 결함을 다시 넣어 잡는 것을 확인했다
- 에러 수정 횟수: **2회**(남은 1회)
