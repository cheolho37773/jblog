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

- [ ] 성공: 규약 1~13
- [ ] 거부·실패: 한 카드의 조회 실패가 다른 카드를 막지 않음, 저장 실패 시 원래 값, 폐기 실패 시 목록 유지와 포커스
- [ ] 회귀: 규약 14·15, `ThemeToggle` 그대로
- [ ] 접근성: axe(Light·Dark) serious·critical 0, 터치 44, 키보드(라디오 화살표, Tab 순서)
- [ ] 375·768·1024·1440·1920에서 페이지가 가로로 넘치지 않음

## 인계 대상

M4-U9b(관리자 전체 점검)

## 진행 기록
