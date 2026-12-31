# M4-U9a 관리자 메뉴 설정·보안 설정 화면, 스위치 색 (Issue #319)

- 마일스톤: M4 · 이슈: #319 · 브랜치: `feat/M4-U9a-admin-settings` (`dev` `e9a0feec`에서 생성)
- 실행 방식: 서브에이전트 조합 — test-engineer(테스트 선작성) → frontend-dev(구현) → test-engineer(독립 검증) → 오케스트레이터(화면 확인·결함 주입·기준 이미지)
- 참여 역할: test-engineer, frontend-dev
- 난도·모델: 보통 → Sonnet
- 이유: 조회·즉시 반영·폐기·로그아웃 동작은 그대로 두고 배치와 부품을 바꾼다. 두 열 배치·테마 그림·폐기 뒤 포커스가 새 완료 기준이다
- 계약 기준: API 변경 없음 (`backend/openapi.json` @ `e9a0feec`)
- 참조: UI v0.6.27 §3.3-a·§5.10·§7.8 "메뉴 설정"·"보안 설정", 프론트 §7.2 "메뉴 설정", `docs/work/M4/plan.md` M4-U9a, 개발자가 고른 시안(메뉴 A·보안 A). 본보기 `features/admin-profile/components/{ProfileEditor,ProfileHeader}.tsx`(두 열·제목 줄), `features/admin-categories/components/CategoryTable.tsx`(표), `features/admin-auth/components/LoginBrandPanel.tsx`(`data-theme` 고정)
- 쓰기 범위
  - test-engineer: `frontend/src/**/*.spec.{ts,tsx}`, `frontend/e2e/**`(기준 이미지 제외), `frontend/test/**`
  - frontend-dev: `frontend/src/features/admin-site-menus/**`, `frontend/src/features/admin-site-settings/**`, `frontend/src/features/admin-auth/components/{SecuritySettings,SessionList,LoginAuditTable}.tsx`, `frontend/src/app/admin/(protected)/settings/**`, `frontend/src/components/ui/Switch.tsx`(꺼짐 색 한 곳)
  - 오케스트레이터: 문서, 기준 이미지(CI 생성물)
- 실행 명령: `pnpm --filter @jblog/frontend test`, `pnpm verify`, `pnpm test:e2e --project=prod`
- 중간 보고 조건: 아래 규약과 다르게 가야 하거나 다른 파일을 고쳐야 하면 멈춘다. **자체 검사 에러 수정은 이 작업 전체에서 3회까지**(새 테스트의 lint·타입 오류도 센다). 다 쓰면 고치지 말고 보고한다
- 하지 말 것: 공개 화면의 모양 변경, API·요청·안내 문구의 뜻 변경, 토큰 추가·변경, `ThemeToggle` 변경, `ConfirmDialog` 등 다른 공통 부품 변경(M4-U9b), 새 의존성, 시각 회귀 로컬 실행, 기준 이미지 직접 수정, 기획 문서 수정, `.env*` 읽기, `git config` 변경, 개발자 서버·포트(3000·4000) 사용(E2E 픽스처 4100은 비어 있을 때만), Docker 볼륨 삭제·임시 DB 컨테이너

## 필요 토큰·부품 (모두 있음)

`text-admin-title`, `text-admin-group`, `text-b4`, `text-b4-medium`, `text-b5`, `text-b5-medium`, `strong`·`body`·`muted`·`danger`, `surface`, `border`, `border-strong`, `primary-strong`, `admin-line`, `switch-off`(M4-U9a0), `status-info-*`·`status-neutral-*`, `rounded-admin-control`, `rounded-lg` / `AdminCard`, `AdminButton`, `StatusTag`, `Notices`, `Switch`, `admin-table.ts`의 클래스 / 아이콘 `lucide-react`의 House·BookOpen·Briefcase·User·Mail·Cpu·LayoutGrid·KeyRound·LogOut

## 테스트 대상 인터페이스

- `SiteMenuSettings()`, `HomeSectionSettings()`, `PublicThemeSettings()`, `SecuritySettings()`, `SessionList({ sessions, onRevoke })`, `LoginAuditTable({ audits })`, `Switch(...)`: 경로와 props 그대로
- **옮기는 것**: `h1` "메뉴 설정"은 `SiteMenuSettings`에서 `settings/menus/page.tsx`로 간다. `SiteMenuSettings`는 `h2` "공개 메뉴"가 있는 카드가 된다
- 이름이 그대로인 것: 스위치 "Home 표시" 등 8개, `group` "Home 포트폴리오 섹션", `radiogroup` "공개 화면 테마", `radio` "라이트"·"다크"·"기기 설정", `h2` "Home 포트폴리오 섹션"·"공개 화면 테마"·"활성 세션"·"최근 로그인 기록", `region` "로그인 기록", 버튼 "폐기", 확인창의 제목·설명·"취소"·"확인", `main` 안의 `list`는 메뉴 설정에서 공개 메뉴 하나뿐
- 이름이 바뀌는 것
  - 보안 설정 `h2` "모든 기기" → "모든 기기에서 로그아웃"
  - 버튼 "모든 기기에서 로그아웃" → "모두 로그아웃" (UI §5.10의 이름)
- 테마 그림: `data-testid="theme-thumbnail-light" | "theme-thumbnail-dark" | "theme-thumbnail-system"`, 모두 `aria-hidden="true"`

## 동작 규약

### 스위치

1. 꺼진 스위치의 바탕은 `bg-switch-off`, 켜진 스위치는 지금처럼 `bg-primary-strong`. 크기·터치 영역·잠김 모양은 그대로다. 테마 전환 버튼(`ThemeToggle`)은 바뀌지 않는다

### 메뉴 설정

2. **제목 줄**: `h1` "메뉴 설정"(`text-admin-title`) + 안내 "바꾸면 공개 사이트에 바로 반영됩니다."(`text-b5`, `muted`). 불러오는 중이나 실패에도 늘 있다
3. **두 열**: 1024 이상에서 같은 폭 두 열, 간격 24. 왼쪽 "공개 메뉴" 카드, 오른쪽 "Home 포트폴리오 섹션" 카드와 그 아래 "공개 화면 테마" 카드. 열의 높이는 서로 맞추지 않는다(위쪽 맞춤). 1024 미만은 한 열이고 순서는 공개 메뉴 → Home 포트폴리오 섹션 → 공개 화면 테마. DOM 순서도 같다. 지금의 `max-w-2xl`은 없앤다
4. **카드**: `AdminCard`. 안에 `h2`(`text-b4-medium`, `strong`) → 지금 설명(`text-b5`, `muted`, 문구 그대로) → `Notices` → 내용. 바깥 테두리가 두 겹이 되지 않게 목록 자체의 테두리는 없앤다
5. **스위치 줄**(공개 메뉴·Home 섹션 공통 모양): 왼쪽에 아이콘 20(`muted`, 장식), 이름(`text-b4-medium`), 공개 메뉴는 이름 아래에 주소(`text-b5`, `muted`), 오른쪽에 스위치. 줄 사이에만 1px `admin-line`(마지막 줄 아래는 없음)
   - 아이콘: Home House, Blog BookOpen, Projects Briefcase, About User, Contact Mail / 프로필 소개 User, 기술 로고 Cpu, 대표 프로젝트 LayoutGrid
   - Home 줄의 도움말("Home을 꺼도 로고를 누르면 홈으로 갑니다.")과 `aria-describedby`는 그대로
6. **테마 선택지**: 세 개가 각각 상자이고 위에 작은 그림, 아래에 라디오와 이름. 상자 전체가 그 라디오의 `label`이라 어디를 눌러도 고를 수 있다. radius 8. 고른 상자는 2px `primary-strong` 테두리, 나머지는 `border-strong` 1px이고, 골라도 안의 내용이 움직이지 않는다
   - 카드 안쪽 폭이 420 이상이면 세 열, 아니면 한 열이고 그림이 왼쪽에 온다(컨테이너 쿼리)
   - 그림은 글 두 줄이 있는 작은 화면 모양(1px `border`). 라이트·다크 그림은 관리자 테마와 상관없이 늘 자기 색이다(`data-theme`으로 고정, hex 금지). "기기 설정"은 왼쪽 반이 라이트, 오른쪽 반이 다크
   - 키보드 포커스가 라디오에 있으면 보인다(지금 전역 포커스 표시)
   - "기기 설정"의 도움말은 상자들 아래 한 줄 "기기 설정은 방문자 기기의 라이트·다크 설정을 따릅니다."로 옮기고 그 라디오의 `aria-describedby`로 잇는다. 라디오 이름에는 섞이지 않는다
   - 저장 중에는 지금처럼 셋 다 잠기고, 잠긴 상자는 흐려진다
7. 불러오는 중·실패 문구는 지금 문구 그대로 그 카드 안에 보인다. 한 카드의 실패가 다른 카드를 막지 않는다

### 보안 설정

8. **제목 줄**: `h1` "보안 설정"(`text-admin-title`) + 지금 안내(`text-b5`, `muted`). 오류·불러오는 중 안내는 그 아래
9. **순서**: 활성 세션 카드 → 최근 로그인 기록 표 → 모든 기기에서 로그아웃 카드. 간격 24. 지금은 기록이 먼저였다
10. **활성 세션 카드**: `AdminCard` + `h2`. 줄마다 왼쪽에 44 정사각형(radius 8) 안의 KeyRound(장식), "`<생성 시각>` 로그인"(`text-b5-medium`, `strong`)과 "`<만료 시각>` 만료"(`text-b5`, `muted`). 시각 표시 함수는 지금 것(`formatDateTime`)을 그대로 쓴다
    - 지금 세션: 네모 바탕·아이콘은 `status-info`, 오른쪽에 `StatusTag` info "현재 세션". 폐기 버튼 없음
    - 다른 세션: 네모는 `status-neutral`, 오른쪽에 `AdminButton` danger "폐기". 어느 세션인지 알 수 있게 버튼의 `aria-describedby`로 그 줄의 로그인 시각을 잇는다(이름은 "폐기" 그대로)
    - 줄 사이에만 1px `admin-line`. 세션이 없으면 지금 문구
    - 좁은 폭에서 글자가 줄을 바꾸고 버튼은 줄이 깨지지 않는다
11. **최근 로그인 기록**: `h2` 아래 표. 카드로 감싸지 않는다. `admin-table.ts`의 클래스로 바깥 테두리와 머리글 배경 없이 그린다. 칸은 시각·결과·GitHub 로그인(`strong`)·User-Agent. 결과는 `StatusTag`(성공 success, 거부·오류 danger). 표만 가로로 스크롤하고 그 영역은 지금처럼 포커스를 받고 이름이 있다. 기록이 없으면 지금 문구
12. **모든 기기에서 로그아웃 카드**: 왼쪽에 `h2`와 "이 기기를 포함한 모든 세션을 끝냅니다."(`text-b5`, `muted`), 오른쪽에 `AdminButton` danger, LogOut "모두 로그아웃". 좁으면 버튼이 아랫줄로 내려간다. 불러오는 중이나 실패에도 지금처럼 보인다
13. **폐기 뒤 포커스**: 확인한 뒤 목록이 다시 그려져 누른 "폐기" 버튼이 사라지면, 포커스를 `h2` "활성 세션"으로 옮긴다(`tabIndex={-1}`). 버튼이 남아 있으면(실패 등) 그 버튼에 그대로 둔다. 그사이 사용자가 다른 곳으로 포커스를 옮겼으면 빼앗지 않는다. 확인창에서 취소하면 지금처럼 연 버튼으로 돌아간다

### 그대로인 것

14. 메뉴·섹션·테마의 즉시 반영, 낙관적 반영 없음, 누른 스위치만 잠금, 중복 요청 방지, 안내 문구와 지우는 때, 늦은 응답 처리, 401 처리, 세션 폐기·모두 로그아웃의 확인창과 요청, 실패 안내
15. 공개 화면은 바뀌지 않는다. 바뀌는 기준 이미지는 `admin-menus`·`admin-security`와, 꺼진 스위치가 보이는 관리자 화면(카테고리·About 기술스택·프로젝트 편집·글 편집 중 해당하는 것)뿐이다

## 테스트 정리 (test-engineer)

- 옛 배치(순서, `h1` 위치, "모든 기기" 이름, `bg-toggle-track`, 결과 배지 모양)를 전제로 한 검사를 새 규약으로 고친다. 요청·잠금·안내·늦은 응답·401 검사는 약하게 만들지 않는다
- 풀스택 E2E(`admin-auth`·`admin-site-menus`·`admin-home-sections`·`admin-public-theme`·`portfolio-flow`)와 도우미의 이름도 맞춘다
- 새 배치 E2E는 `e2e/admin-settings-layout.spec.ts`에 둔다

## 필수 검증

- [x] 성공: 규약 1~13
- [x] 거부·실패: 한 카드의 조회 실패가 다른 카드를 막지 않음, 저장 실패 시 원래 값, 폐기 실패 시 목록 유지와 포커스
- [x] 회귀: 규약 14·15(기준 이미지 갱신은 CI 몫), `ThemeToggle` 그대로
- [x] 접근성: axe(Light·Dark) serious·critical 0, 터치 44, 키보드(라디오 화살표, Tab 순서)
- [x] 375·768·1024·1440·1920에서 페이지가 가로로 넘치지 않음

## 인계 대상

M4-U9b(관리자 전체 점검)

## 진행 기록

### ① 테스트 선작성 (test-engineer)

**고친 시험(옛 이름·배치 → 새 규약)**

- 단위: `Switch.spec`(꺼짐 `bg-switch-off`, 옛 `bg-toggle-track` 금지), `HomeSectionSettings.spec`(같은 클래스), `SiteMenuSettings.spec`(h1 없음·h2 "공개 메뉴"·로딩/실패가 카드 안), `PublicThemeSettings.spec`(도움말 새 문구·상자 밖 한 줄·라디오 `aria-describedby`), 보안 `page.spec`(버튼 "모두 로그아웃" 3곳).
- E2E: `admin-site-menus`(h2·안내 확인 추가), `admin-home-sections`·`admin-public-theme`(세로 순서 검사는 768에서, 도움말 문구), `admin-auth`(새 이름·h2 순서), 풀스택 `admin-auth`(버튼 이름, 폐기 뒤 포커스). 풀스택 `admin-site-menus`·`admin-home-sections`·`admin-public-theme`·`portfolio-flow`는 `main` 안 `list`·h1 기준이라 고칠 곳이 없었다.

**더한 시험**

- 단위 약 50개: `ThemeToggle`(트랙 `toggle-track` 그대로) 1, `SiteMenuSettings` 9(카드·줄·아이콘 5종·목록 테두리·max-w-2xl), `HomeSectionSettings` 5, `PublicThemeSettings` 8(그림 testid·aria-hidden·`data-theme`·label 전체 누름·흐림·카드), 메뉴 `page.spec` 5(제목 줄·DOM 순서·list 하나·카드), 보안 `page.spec` 20(제목 줄·순서·세션 줄·표·로그아웃 카드·폐기 뒤 포커스 4가지).
- E2E 신규 `e2e/admin-settings-layout.spec.ts` 67개: 메뉴 설정(제목 줄·두 열/한 열 5폭·카드 순서·스위치 줄·줄 사이 선·스위치 색 두 테마·ThemeToggle 회귀·테마 상자 열 수·테두리·움직임 없음·그림 색 고정·키보드·axe·터치), 보안 설정(순서·간격 24·세션 줄·표·로그아웃 카드·폐기 포커스·Tab 순서·axe). 보안 API는 파일 안에서 `page.route`로 흉내 낸다.

**실행 결과(구현 전)**

- 단위 관련 9파일: 304개 중 **52 실패**·252 통과. 실패는 모두 새 기대(없는 h2 "공개 메뉴"·`bg-switch-off`·아이콘·그림 testid·새 도움말 문구·"모두 로그아웃"·카드 순서·포커스 이동) 때문이다. 옛 동작 회귀(폐기 실패 시 버튼에 포커스 유지, 취소 시 연 버튼 복귀 등)는 통과.
- E2E(prod, 관련 7파일): 267개 중 **57 실패**·210 통과. 실패는 `admin-settings-layout` 52, `admin-auth` 1, `admin-public-theme` 1, `admin-site-menus` 1 등이며 이유는 새 h1 클래스·카드·아이콘·그림·도움말·"모두 로그아웃"·포커스 이동·스위치 색이 없어서다. `admin-home-sections`·`admin-review-fixes`·`admin-rule-compliance`와 `admin-settings-layout`의 회귀성 시험(ThemeToggle 색, 가로 넘침, Tab 순서 앞부분)은 통과.
- prettier·eslint·tsc 통과. 풀스택·시각 회귀는 실행하지 않음.

**지시서에 없어 스스로 정한 가정**

1. 카드는 `AdminCard`의 표식(`border-admin-line`, E2E는 1px 테두리·radius 12)으로 찾는다. 단위는 `closest('[class*="border-admin-line"]')`.
2. h1은 `settings/menus/page.tsx`가 그리고 안내 "바꾸면 공개 사이트에 바로 반영됩니다."도 같은 페이지에 둔다(컴포넌트에 없음).
3. "기기 설정" 도움말은 어느 상자(label) 안에도 없고 세 상자 뒤에 오며 라디오가 `aria-describedby`로 잇는다. 라디오 묶음 안/밖은 가리지 않는다.
4. 고른 상자의 2px 테두리는 border·outline·box-shadow 중 무엇이든 인정한다. 테마 그림은 가장자리 4px 안쪽 한 점의 칠한 색으로 읽는다(글 막대와 겹치지 않는다고 가정).
5. 줄 사이 선은 위 줄의 아래선이든 아래 줄의 윗선이든 인정하고, 첫 줄 위·마지막 줄 아래·목록·묶음 자체 테두리는 0이어야 한다.
6. 세로로 쌓이는 순서 검사(`admin-home-sections`·`admin-public-theme`)는 768에서, 두 열은 신규 파일에서 본다. 잠긴 상자의 흐림은 label의 computed opacity < 1로 본다(단위는 `opacity-` 클래스).
7. 폐기 뒤 포커스를 빼앗지 않는 검사는 응답 대기 중 "모두 로그아웃" 버튼에 포커스를 옮겨 두는 방식이다.

**알려진 시험 결함(수정 횟수를 다 써서 고치지 않음, 구현 전 오케스트레이터 판단 필요)**

- `admin-settings-layout.spec.ts`의 "라디오에 키보드로 닿으면 …화살표로 옮기면 그 값을 저장한다"는 화살표 뒤 `expect(radio(page, '다크')).toBeFocused()`를 단언한다. 규약 6이 저장 중 셋 다 잠그므로 비활성 라디오는 포커스를 잃어 구현이 맞아도 실패한다. 그 한 줄을 지워야 한다.
- 같은 파일 "Dark에서 꺼진 스위치와 켜진 스위치는 서로 다른 색" 검사는 `off !== on`만 봐서 옛 구현(거의 같은 파랑)도 통과한다. 두 색의 RGB 거리가 약 60 이상인지로 바꾸는 편이 낫다.

**에러 수정 횟수**: 1회 사용(남은 2회) — eslint 2건(미사용 상수, `openSecurity` 인자 4개)을 한 번에 고쳤다. 위 두 결함은 이 단계의 한도(1회) 때문에 손대지 않았다.

### 가정 판정 (오케스트레이터)

- 가정 1~7을 모두 받아들인다
- 모호했던 점: 한 열일 때 카드 사이 간격도 24로 한다. 테마 그림의 크기는 구현에서 정하고 화면으로 확인한다
- 시험 결함 2건을 구현 전에 고쳤다: 화살표 뒤 `toBeFocused()`를 지웠다(저장 중 잠금으로 포커스를 잃을 수 있음, 이 문제는 M4-U9b에서 확인). Dark의 켜짐·꺼짐 색 비교를 RGB 거리 60 이상으로 강하게 했다
- 에러 수정 횟수: 선작성에서 서로 다른 eslint 오류 2건을 고쳤으므로 1회가 아니라 **2회**로 센다. 남은 횟수는 1회다

### ② 구현 (frontend-dev)

**바꾼 파일과 요점**

- `components/ui/Switch.tsx`: 꺼짐 바탕 `bg-switch-off`(규약 1).
- `app/admin/(protected)/settings/menus/page.tsx`: h1·안내를 페이지가 그리고, 1024 이상 두 열(`laptop:grid-cols-2`, 위쪽 맞춤, 간격 24)에 왼쪽 공개 메뉴·오른쪽 Home 섹션+테마를 조립한다. 한 열일 때 카드 사이도 24.
- `features/admin-site-menus/SiteMenuSettings.tsx`: `AdminCard`+h2 "공개 메뉴", 공용 `Notices` 사용, 스위치 줄(아이콘 20·이름·주소·스위치, 줄 사이 선), `max-w-2xl`·목록 테두리 제거. Home 도움말은 글 칸 안으로 옮겨 아이콘·스위치가 `li`의 직계 자식이 되게 했다.
- `features/admin-site-settings/HomeSectionSettings.tsx`: 같은 카드·줄 모양(User·Cpu·LayoutGrid).
- `features/admin-site-settings/PublicThemeSettings.tsx` + 새 `ThemeThumbnail.tsx`: 상자 전체가 label, 그림 위·라디오와 이름 아래(컨테이너 쿼리 `@min-[420px]`으로 세 열, 아니면 한 열에 그림 왼쪽). 고른 상자는 1px 테두리+안쪽 1px 링으로 2px, 안의 내용은 안 움직인다. 그림은 `data-theme`으로 색 고정, 저장 중 상자는 `opacity-50`. 기기 설정 도움말은 상자들 아래 한 줄이고 라디오 `aria-describedby`.
- `features/admin-auth/SecuritySettings.tsx`: 순서(세션 카드 → 기록 표 → 로그아웃 카드), 제목 줄, `AdminButton` danger "모두 로그아웃"(LogOut). 폐기 뒤 포커스: 폐기 끝 → 목록 재조회가 끝나 다시 그려진 뒤(`isFetching` false) 포커스가 body/없음일 때만 h2(`tabIndex=-1`)로 옮긴다. 확인창의 포커스 복귀는 재조회 응답보다 먼저 끝나 겹치지 않는다.
- `SessionList.tsx`(44 네모·KeyRound·`StatusTag`·`AdminButton` 폐기·`aria-describedby`), `LoginAuditTable.tsx`(`admin-table.ts` 클래스, 테두리·머리글 배경 없음, `StatusTag`).

**실행 결과**

- 관련 단위(5개 폴더) 435개 중 432 통과·3 실패. 전체 `pnpm --filter @jblog/frontend test`: 6034개 중 6031 통과·3 실패(아래 시험 문제 1).
- lint·format:check·typecheck·build:verify·test:scripts·contract:check 통과(`test:api-e2e`는 실행하지 않음).
- E2E prod 7파일 267개 중 262 통과·5 실패(아래 시험 문제 2·3). 풀스택·시각 회귀는 실행하지 않음.
- 375·768·1024·1440 × Light·Dark 캡처를 눈으로 확인했다(임시 스펙·캡처 삭제). 어색한 곳은 375의 세션 시각이 "로/그인"으로 끊겨 `break-keep`을 더했다.

**시험 문제(시험은 고치지 않고 보고)**

1. `PublicThemeSettings.spec` 3개: 상자(label) 클래스에 `rounded-lg`를 요구하지만 `rounded-lg`는 12px이고 E2E·규약 6은 radius 8이다. 규약대로 `rounded-admin-control`(8px)로 구현해 실패한다. 단위 시험을 `rounded-admin-control`로 고쳐야 한다.
2. `admin-settings-layout.spec.ts` 281행 "카드 안 순서…": `page.getByRole('list')`가 사이드바 목록까지 7개라 strict 위반. `main` 안으로 좁혀야 한다.
3. `admin-rule-compliance.spec.ts` 메뉴 설정 4개(1440·375 × Light·Dark): 팔레트가 현재 테마 하나뿐이라 `data-theme`으로 고정한 테마 그림(반대 테마 색)이 토큰 밖 색으로 잡힌다. 규약 6 때문에 구현으로는 피할 수 없다. `[data-theme]`으로 고정한 하위 트리를 반대 팔레트까지 허용하도록 시험(rules 도우미)을 고쳐야 한다.

**규약에 없어 스스로 정한 것**

- 공개 메뉴·Home 섹션 줄의 공통 모양은 두 feature가 서로를 import할 수 없고 공유할 자리가 쓰기 범위에 없어 각자 짧게 중복했다(약 10줄).
- 테마 그림 크기: 한 열 80×56, 세 열 폭 100%×64. 글 막대는 가로 3/4·1/2.
- 고른 상자의 2px는 `border`(1px)+`ring-inset`(1px).
- 폐기 뒤 "포커스를 잃음"은 `activeElement`가 null 또는 body인 것.
- 한 열일 때 카드 사이는 24, 카드 내부 간격은 h2~내용 16(`gap-4`), 보안 카드는 12.

**에러 수정 횟수**: 이 단계에서 0회 추가(누적 2회 그대로, 남은 1회 미사용). 검사에서 나온 실패는 모두 시험 쪽 문제라 고치지 않았다.

### 구현 확인과 시험 보완 (오케스트레이터)

- 남은 실패 3종류(8건)를 확인했고 모두 시험 쪽 원인이었다. 개발자 승인(2026-12-31)으로 자체 검사 수정 상한을 5회로 늘려 고쳤다
  - 3회: 테마 상자 모서리 기대를 `rounded-admin-control`(8px)로 고침
  - 4회: 카드 안 순서 E2E의 목록을 `main` 안으로 좁힘
  - 5회: 색 규칙 검사(`e2e/helpers/rules.ts`)가 `data-theme`으로 고정한 부분을 그 테마의 토큰으로 검사하게 함. 검사를 건너뛰지 않는다
- 화면을 375·1024·1440, Light·Dark로 확인했다. 시안의 배치와 같다
- 구현 뒤 풀스택 E2E 127건 통과

### ③ 독립 검증 (test-engineer)

**규약 대조**: 1~12 확인됨(단위·E2E 시험이 각각 있고 통과). 13은 성공·실패(버튼 남음)·취소·포커스 이동 시 빼앗지 않음이 이미 있었고, 빠져 있던 두 경우를 단위로 더했다.
- 404로 실패했지만 다시 조회하니 세션이 사라진 경우: 안내 + h2 포커스
- 폐기 성공 뒤 다시 조회가 실패한 경우: 목록 그대로, 포커스는 누른 버튼에 남음
- 규약 14: `git diff e9a0feec -- '*.spec.*'`로 지워진 줄을 모두 봤다. 지워진 것은 옛 이름("모든 기기에서 로그아웃" 버튼, `bg-toggle-track`, h1 위치, 옛 도움말 문구) 뿐이고 요청·잠금·안내·늦은 응답·401 검사는 약해지지 않았다.
- `e2e/helpers/rules.ts`: `data-theme`으로 고정한 가장 가까운 조상의 테마 팔레트로 검사하고, 그 밖은 화면 테마 팔레트 그대로다. 고정 테마 밖 색은 여전히 위반으로 잡혀 느슨해지지 않았다(검사를 건너뛰지 않음).
- 더한 E2E(`admin-settings-layout.spec.ts`): 1023(한 열)·1024(두 열) 경계, 아주 긴 GitHub 로그인·User-Agent의 가로 넘침(375·768·1440). 컨테이너 폭 420 경계는 기존 폭 5개 시험이 계산한 안쪽 폭으로 양쪽을 가른다(정확히 419·420 지점은 따로 맞추지 못했다 - 확인 못 함).

**실행 결과**
- 전체 단위: 306파일 6036개 통과(더한 2개 포함)
- `pnpm test:e2e --project=prod`: 2889개 통과(시각 회귀 제외, 더한 2개 포함), 실패 0, 간헐 실패 없음
- 풀스택 E2E: 127개 통과
- 새로 쓴 파일 prettier(변경 없음)·eslint·tsc 통과

**결함**: 발견하지 못했다. **약해진 시험**: 없음.
**에러 수정 횟수**: 0회(누적 5회 그대로).

### ④ 결함 주입과 마무리 (오케스트레이터)

- 구현에 결함 27가지를 하나씩 넣어 모두 시험이 잡았다(단위 17, E2E 10). 놓친 것 0
- 에러 수정 횟수: 자체 검사 5 (최종 검수 전 값, 상한 3회를 개발자 승인으로 5회로 늘림)
- M4-U9b로 넘기는 것: 저장 중 잠긴 라디오·스위치가 포커스를 잃는지 확인
