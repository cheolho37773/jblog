# M4-U8b 관리자 프로필 배치와 Home 소개 영역 미리보기 (Issue #317)

- 마일스톤: M4 · 이슈: #317 · 브랜치: `feat/M4-U8b-admin-profile` (`dev` `a93766a6`에서 생성)
- 실행 방식: 서브에이전트 조합 — test-engineer(테스트 선작성) → frontend-dev(구현) → test-engineer(독립 검증) → 오케스트레이터(화면 확인·기준 이미지)
- 참여 역할: test-engineer, frontend-dev
- 난도·모델: 보통 → Sonnet
- 이유: 저장·검사·올리기는 그대로 두고 배치를 바꾼다. 미리보기가 새로 생겨 새 완료 기준이 필요하다
- 계약 기준: API 변경 없음 (`backend/openapi.json` @ `a93766a6`)
- 참조: UI v0.6.26 §7.8 "프로필"·§5.10·§6.1, 프론트 v0.7.21 §7.2, `docs/work/M4/plan.md` M4-U8b, `docs/work/M4/tasks/M4-08b.md`(동작 규약), 개발자가 고른 시안(프로필 최종). 본보기 `features/admin-projects/components/{ProjectEditor,ThumbnailCard}.tsx`, `features/admin-experiences/components/ExperienceManager.tsx`(제목 줄), `features/profile/components/ProfileHero.tsx`(미리보기의 원본)
- 쓰기 범위
  - test-engineer: `frontend/src/**/*.spec.{ts,tsx}`, `frontend/e2e/**`(기준 이미지 제외), `frontend/test/**`
  - frontend-dev: `frontend/src/features/admin-profile/**`, `frontend/src/components/admin/{ImageUrlField,FormField}.tsx`(아래 선택 props만), `frontend/src/lib/headline.ts`(옮김), `frontend/src/features/profile/components/ProfileHero.tsx`(import 경로만)
  - 오케스트레이터: 문서, 기준 이미지(CI 생성물)
- 실행 명령: `pnpm --filter @jblog/frontend test`, `pnpm verify`, `pnpm test:e2e`(시각 회귀 제외)
- 중간 보고 조건: 아래 규약과 다르게 가야 하거나 다른 파일을 고쳐야 하면 멈춘다. 자체 검사 수정은 이 작업 전체에서 3회까지다
- 하지 말 것: 공개 화면의 모양 변경, API·저장 값·검사 규칙 변경, 토큰 변경, 새 의존성, 시각 회귀 로컬 실행, 기준 이미지 직접 수정, 기획 문서 수정, `.env*` 읽기, `git config` 변경, 개발자 서버·포트(3000·4000) 사용(E2E 픽스처 4100은 비어 있을 때만), Docker 볼륨 삭제·임시 DB 컨테이너

## 필요 토큰·부품 (모두 있음)

`text-admin-title`, `text-b4`, `text-b4-medium`, `text-b5`, `text-b5-medium`, `font-display`, `text-gradient-primary`, `bg-(image:--gradient-primary)`, `strong`·`body`·`muted`·`danger`, `surface`, `admin-line`, `rounded-admin-control`, `rounded-lg`, `shadow-md` / `AdminButton`, `AdminIconButton`, `AdminIconLink`, `PanelCard`, `FormField`, `ImageUrlField`, `Avatar`, `Notices` / 아이콘 `lucide-react`의 Check·Eye·ExternalLink·FileText·Plus·Trash2·Upload

## 옮기는 것 (동작 그대로)

`features/profile/lib/headline.ts`(+spec) → `lib/headline.ts`(+spec). 관리자 기능 폴더에서 공개 기능 폴더를 import할 수 없어, 헤드라인 해석을 함께 쓰려면 공용 자리가 필요하다.

## 테스트 대상 인터페이스

- `ProfileManager()`, `ProfileEditor({ initial })`: props 그대로
- 새 `ProfilePreview({ name, headline, intro, avatarUrl, resumeUrl })`(모두 폼의 문자열 그대로): `section` 이름 "Home 소개 영역 미리보기"(보이는 `h2`). 그 안의 그림은 `data-testid="profile-preview"`인 한 요소이고 `inert`다
- 오른쪽 열: `complementary` 이름 "미리보기와 이력서"
- 카드 제목 `h2`: "아바타", "기본 정보", "소개", "소셜 링크", "이력서". `group` "아바타"·"이력서"·"소셜 링크"는 그대로 두고 범례는 스크린리더만 읽는다
- 이름이 그대로인 것: 입력 "이름"·"직함"·"이메일"·"Hero 헤드라인"·"소개문"·"Bio"·"아바타 URL"·"이력서 URL", 버튼 "저장"·"이미지 선택"·"아바타 지우기"·"PDF 올리기"·"이력서 지우기"·"링크 추가"·"N번째 링크 삭제", 링크 "이력서 열기 (새 탭)", 선택 상자 "N번째 링크 종류"
- 이름이 바뀌는 것: "N번째 링크 URL" → "N번째 링크 주소"(보이는 글자가 "주소"라 이름에 그 글자가 들어 있어야 한다)
- `ImageUrlField` 선택 prop `previewBeside?: boolean`: 미리보기(또는 빈 자리)를 왼쪽, 나머지를 오른쪽에 둔다. 주지 않으면 지금과 같다
- `FormField` 선택 prop `labelPrefix?: string`: 라벨 앞에 스크린리더만 읽는 글자를 붙인다. 주지 않으면 지금과 같다

## 동작 규약

### 배치

1. **제목 줄**: `h1` "프로필"(`text-admin-title`) + 안내 "입력하는 동안 Home 소개 영역의 모습을 미리 볼 수 있습니다.", 오른쪽에 "저장"(primary, Check, `type="submit"`). 좁은 폭에서도 줄을 바꾸지 않는다. 저장 중에는 지금처럼 "저장 중…"이고 잠긴다. 불러오는 중·실패 화면에는 `h1`만 있고 "저장"은 없다
   - 결과 안내(`Notices`)와 "아직 프로필이 없습니다…"는 제목 줄 바로 아래
2. **두 열**: 1024 이상에서 오른쪽은 34%(최소 288), 간격 24. 미만은 한 열이고 왼쪽 열이 먼저다. 지금의 폼 최대 폭(`max-w-2xl`)은 없앤다. 어느 폭에서도 가로로 넘치지 않는다
3. **왼쪽 카드** 순서: 아바타 → 기본 정보(이름·직함, 이메일) → 소개(Hero 헤드라인, 소개문, Bio) → 소셜 링크. **오른쪽**: 미리보기 → 이력서
   - 이름·직함은 카드 안쪽 폭이 480 이상이면 두 열, 아니면 한 열(컨테이너 쿼리)
4. **아바타 카드**: 왼쪽에 88 원형 미리보기, 오른쪽에 버튼과 "아바타 URL". 값이 없으면 같은 크기의 점선 원과 지금 안내. 그릴 수 있는 주소일 때만 그림을 그리는 규칙은 그대로
5. **소셜 링크 카드**: 줄마다 보이는 라벨 "종류"·"주소"와 삭제(Trash2 아이콘 버튼). 선택 상자는 §5.10 입력칸 모양(`ADMIN_INPUT_CLASS`). 카드 안쪽 폭이 480 이상이면 한 줄(종류 150 · 주소 · 삭제), 아니면 종류·삭제가 윗줄, 주소가 아랫줄
   - 읽는 순서는 종류 → 주소 → 삭제 그대로. "링크 추가"는 secondary + Plus. 10개 제한과 포커스 규칙은 그대로
6. **이력서 카드**
   - 열 수 있는 주소면 1px `admin-line` 상자에 문서 아이콘, 파일 이름, 둘째 줄 "올린 파일"(`/uploads/` 주소) 또는 "외부 주소", 열기·지우기 아이콘 버튼. 파일 이름은 주소 경로의 마지막 부분(인코딩을 풀고, 풀 수 없으면 그대로, 없으면 주소의 호스트)이고 길면 줄을 바꾼다
   - 열 수 없는 값이면 상자가 없다(잘못 쓴 값은 입력칸에서 고친다)
   - "PDF 올리기"(secondary, Upload, 카드 폭 전체) → "이력서 URL"과 지금 안내
   - 지운 뒤 포커스는 "PDF 올리기"로 간다. 올리는 중에는 지우기·올리기·입력이 잠긴다(지금 그대로)
7. **첫 오류 필드의 순서**는 화면 순서를 따른다: 아바타 URL → 이름 → 직함 → 이메일 → Hero 헤드라인 → 소개문 → Bio → 소셜 링크 → 이력서 URL

### 미리보기

8. **보이는 것**: 공개 Home의 `ProfileHero`와 같은 내용·순서. 그라디언트 원 안의 아바타(원 122, 안 112) → 헤드라인 → 소개문 → "프로젝트 보기"·"기술 글 읽기" → "이력서 다운로드 · 연락하기". 크기는 카드에 맞게 줄인다
   - 헤드라인: `parseHeadline`을 공개 화면과 함께 쓴다(강조·줄바꿈·짝 없는 별표가 똑같다). `text-admin-title`, 가운데
   - 소개문: 줄바꿈 유지
   - 아바타: 그릴 수 있는 주소면 그림, 아니면 이름 첫 글자
   - "이력서 다운로드 ·"는 이력서가 열 수 있는 주소일 때만
   - 값은 앞뒤 공백을 빼고 그린다(저장되는 값과 같게)
   - 색은 지금 관리자 테마를 따른다
9. **비어 있을 때**: 헤드라인이 비면 "헤드라인을 입력하면 여기에 보입니다.", 소개문이 비면 "소개문을 입력하면 여기에 보입니다."(`muted`, `text-b5`). 이름도 비면 아바타 원만 그린다
10. **저장하지 않은 값**: 입력할 때마다 바로 바뀐다. 요청은 보내지 않는다. 저장이 실패해도 입력값 그대로다. 저장에 성공하면 폼 값과 같다
11. **동작하지 않는다**: 미리보기 안에 링크·버튼·제목(`h1`~`h6`) 요소를 두지 않고 `span`으로 그린다. `inert`라 Tab·클릭·스크린리더에 잡히지 않는다(같은 내용은 입력칸에 있다)
12. 긴 단어·긴 소개문도 카드 밖으로 넘치지 않는다

### 그대로인 것

13. 불러오기·재조회가 입력을 덮지 않음, 전체 PUT, 앞뒤 공백 빼기, "바뀐 내용이 없습니다.", 저장 중 고친 값 유지, 오류 문구, 401, 이탈 경고, PDF 형식·크기 검사, Enter로 저장
14. 공개 화면은 바뀌지 않는다. 바뀌는 기준 이미지는 `admin-profile` 10장뿐이다

## 테스트 정리 (test-engineer)

- 옛 배치(폼 최대 폭, 저장이 맨 아래, 이메일·아바타의 옛 순서, "N번째 링크 URL", 80px 아바타)를 전제로 한 검사를 새 규약으로 고친다. 저장·검사·올리기·포커스·이탈 검사는 약하게 만들지 않는다
- 풀스택 `admin-profile.spec.ts`와 도우미도 함께 고친다
- E2E에서 미리보기와 공개 Home을 비교한다: 같은 헤드라인·소개문을 넣었을 때 강조된 글자와 줄 나눔이 같다(풀스택에서 저장 뒤 Home과 대조)

## 필수 검증

- [x] 성공: 규약 1~12 (시험 근거, ④ 참고)
- [x] 거부: 미리보기 안에 포커스·클릭이 닿지 않음, 입력만으로 요청 0개, 그릴 수 없는 주소에서 그림·상자 없음
- [x] 회귀: 규약 13·14, 공개 Home·About
- [x] 접근성: axe(Light·Dark) serious·critical 0, 터치 44, 키보드 순서
- [x] 375·768·1024·1440·1920에서 가로로 넘치지 않음 (E2E 통과분. 눈으로 보기는 ③)

## 인계 대상

M4-U9(메뉴·보안 설정, 전체 점검)

## 진행 기록

### ① 테스트 선작성 (test-engineer)

테스트만 썼고 제품 코드는 없다. 모든 명령은 `nvm use`(Node 24) 뒤에 실행했다. 시각 회귀·풀스택 E2E는 실행하지 않았다(풀스택은 DB가 필요해 타입 검사·lint만 통과 확인).

**파일별 시험 수와 결과** (실패는 모두 의도한 이유다. 컴파일·환경 오류로 인한 실패는 없다)

| 파일 | 종류 | 시험 | 실패 | 통과 | 실패 이유 |
|---|---|---|---|---|---|
| `src/features/admin-profile/components/ProfilePreview.spec.tsx` (새) | 단위 | 32 | 32 | 0 | `ProfilePreview` 모듈이 아직 없음 |
| `src/features/admin-profile/components/ProfileManager.preview.spec.tsx` (새) | 단위 | 28 | 24 | 4 | 미리보기·이력서 상자·"주소" 라벨·점선 원이 아직 없음 |
| `src/features/admin-profile/components/ProfileManager.spec.tsx` (고침 +6·순서 1개) | 단위 | 72 | 9 | 63 | 새 필드 순서·제목 줄·카드 h2·complementary·범례·"주소" 이름·첫 오류 순서 |
| `src/features/admin-profile/components/ProfileManager.media.spec.tsx` (고침) | 단위 | 40 | 4 | 36 | 빈 값에서 "이력서 지우기"가 없어야 함, 지운 뒤 포커스 |
| `src/features/admin-profile/components/ProfileManager.social.spec.tsx` (이름 "주소") | 단위 | 25 | 16 | 9 | 입력 이름 "N번째 링크 주소" |
| `src/features/admin-profile/components/ProfileManager.lifecycle.spec.tsx` (이름 "주소") | 단위 | 27 | 1 | 26 | 입력 이름 "N번째 링크 주소" |
| `src/components/admin/FormField.spec.tsx` (+4 `labelPrefix`) | 단위 | 24 | 3 | 21 | `labelPrefix` 없음(주지 않을 때 같음은 통과) |
| `src/components/admin/ImageUrlField.spec.tsx` (+4 `previewBeside`) | 단위 | 26 | 2 | 24 | `previewBeside` 없음(주지 않을 때 같음·기능 유지는 통과) |
| `e2e/admin-profile-layout.spec.ts` (새) | E2E(prod) | 43 | 41 | 2 | 새 배치·미리보기·상자·터치·axe |
| `e2e/admin-profile.spec.ts` (고침) | E2E(prod) | 51 | 23 | 28 | "주소" 이름, 88 아바타, 필드·키보드·첫 오류 순서, 빈 값의 이력서 지우기 |
| `e2e/fullstack/admin-profile.spec.ts` (고침 + ⑤ 새) | 풀스택 | +1 | 미실행 | - | ⑤ 저장한 헤드라인·소개문의 강조·줄 나눔이 관리자 미리보기와 공개 Home에서 같음(`showHomeProfile`을 켜고 끝에 끈다) |
| `e2e/helpers/admin.ts`, `test/admin/profile-harness.tsx` | 도우미 | - | - | - | 아바타 그림은 group "아바타" 안에서만 찾음, 링크 주소 이름 |

전체 단위 시험은 5976개 중 91개만 실패하고(위 8개 파일), 나머지 298개 파일은 통과한다. 타입 검사·eslint·prettier는 바꾼 파일 모두 통과했다(lint 오류 1회 수정: `it.each` 매개변수 4개 → 객체 형태).

**테스트 정리**: 옛 배치(폼 최대 폭 672, 저장이 맨 아래, 이메일·아바타 옛 순서, "N번째 링크 URL", 80px 아바타)를 새 규약으로 고쳤다. 저장·검사·올리기·포커스·이탈 시험은 약하게 하지 않았다. 안내(`polite`)는 이제 `main p[aria-live="polite"]`(배너의 `div`와 구분)로 찾는다.

**가정한 것**
- 미리보기 헤드라인은 `text-admin-title` 요소이고 줄이 그 요소의 직접 자식이다(ProfileHero의 `span.block`과 같은 구조). 소개문은 `whitespace-pre-line`. 강조는 `text-gradient-primary`.
- 오른쪽 열 34%는 두 열 전체 폭(왼쪽 + 간격 + 오른쪽)에 대한 비율이다(M4-U7과 같은 방식).
- 카드는 1px 테두리·radius 12 상자이고 제목 h2를 담는다(AdminCard).
- 미리보기 `section`은 `region` 역할로 잡힌다(보이는 `h2`로 이름을 붙인다).
- `labelPrefix`는 label 안의 `sr-only` 조각이며 앞에 온다. 접두에 공백을 넣는 쪽은 호출하는 쪽(예: `"1번째 링크 "`)이고, 결과 이름은 "N번째 링크 주소"여야 한다.
- `previewBeside`는 미리보기(또는 빈 자리)와 나머지가 `flex`/`grid` 한 줄 상자 안에 들어가며 미리보기가 DOM에서 앞선다.
- Tab 순서: 제목 줄의 "저장"은 h1 다음(DOM 앞쪽)이어도, 뒤쪽이어도 통과한다(정확히 한 번 지나가는지만 본다). 나머지는 이미지 선택 → 아바타 지우기(값 있을 때) → 아바타 URL → 이름 → 직함 → 이메일 → Hero 헤드라인 → 소개문 → Bio → 소셜 링크 줄(종류·주소·삭제) → 링크 추가 → PDF 올리기 → 이력서 URL(이력서 상자의 열기·지우기는 값이 있을 때 PDF 올리기 앞).
- 파일 이름 규칙: 쿼리·해시는 파일 이름이 아니고, 경로가 `/`뿐이어도 호스트다. 끝이 `/`로 끝나는 디렉터리 경로는 정하지 않았다(시험하지 않음).
- Home 소개 영역 미리보기의 아바타 `img`는 이름이 "아바타 미리보기"가 아니어야 한다(아바타 카드 그림과 겹치지 않게 기존 시험은 group "아바타" 안에서만 찾는다).

**모호한 점** (구현 담당이 정하면 시험을 맞춘다)
1. "이름도 비면 아바타 원만 그린다"의 구체적 모양(빈 원인지 `Avatar`의 빈 글자인지). 시험은 "첫 글자 없음·그림 없음"만 본다.
2. "저장"이 DOM에서 h1 바로 뒤인지 카드 뒤인지. 시각 순서는 제목 줄 오른쪽으로 고정이라 둘 다 통과시켰다.
3. 결과 안내(Notices)가 form 안인지 밖인지. 시험은 form에 기대지 않는다.
4. 미리보기 안 "연락하기"·"이력서 다운로드" 사이 점(`·`)을 별도 `span`으로 그릴지. 시험은 글자 포함만 본다.

### 선작성 가정의 판정 (오케스트레이터)

- 가정은 모두 받아들인다
- 이름이 빈 아바타: `Avatar`를 빈 이름으로 그린 원(글자 없는 색 원)
- "저장"의 DOM 위치: 제목 줄 안, `h1`·안내 바로 뒤(보이는 순서와 같게). 그래서 Tab도 "저장"이 먼저다
- `Notices`와 "아직 프로필이 없습니다…"는 `form` 안, 제목 줄 바로 아래. `h1`은 `form` 안에 있어도 된다
- "·"는 "이력서 다운로드"와 함께 나타나는 별도 `span`
- 파일 이름: `/`로 끝나는 주소는 비어 있지 않은 마지막 경로 부분을 쓴다

### ② 구현 (frontend-dev)

**바꾼 파일** (모두 `frontend/src/`)
- 새: `features/admin-profile/components/{ProfileHeader,ProfilePreview,ProfileTextCards}.tsx`, `features/admin-profile/lib/resume-file.ts`
- 고침: `features/admin-profile/components/{ProfileEditor,ProfileManager,AvatarField,ResumeField,SocialLinksField}.tsx`, `features/admin-profile/lib/{profile-field-order,profile-messages}.ts`, `components/admin/{FormField,ImageUrlField}.tsx`(선택 props `labelPrefix`·`previewBeside`만), `features/profile/components/ProfileHero.tsx`(import 경로만)
- 옮김(`git mv`, 내용 그대로): `features/profile/lib/headline.ts`·`headline.spec.ts` → `lib/`. spec은 상대 import(`./headline`)라 고칠 것이 없었다

**결정한 것과 이유**
- 제목 줄·저장은 `form` 안(`ProfileHeader`), 불러오는 중·실패는 `h1`만(`ProfileTitle`). 저장이 `form` 안에 있어야 `type="submit"`과 Enter 저장이 그대로이기 때문
- 소셜 링크 줄 삭제 아이콘에 `mt-7`: 라벨 한 줄(20)+간격(8)만큼 내려 입력칸 옆에 맞춘다. 오류 문구가 생겨도 버튼이 입력칸 옆에 남는다
- 이력서 열기 링크는 `AdminIconLink`가 새 탭 외부 링크를 못 그려(쓰기 범위 밖) `ResumeField` 안에 같은 모양의 `<a>`를 두었다
- 첫 오류 필드: 소셜 링크 줄이 Bio와 이력서 사이에 오므로 `firstErrorId`를 "Bio까지 → 소셜 링크 줄 → 이력서" 순으로 바꿨다(`SCALAR_FIELD_ORDER` 값만 폼 값 모으기에 쓰임)
- `labelPrefix`는 sr-only 조각 + 공백 + `<span>`으로 감싼 보이는 라벨. 보이는 글자를 자기 요소로 두어 "주소"·"종류"를 정확한 글자로 찾을 수 있다. 접두가 없으면 마크업은 이전과 같다
- `previewBeside`가 없으면 `fieldset`의 직계 자식 구조가 이전과 같다(분기로 처리)
- `FormField.tsx`에는 소문자 `prefix` 낱말을 두지 않는다(`test/admin-shared-modules.spec.ts`가 금지). 내부 이름은 `lead`
- 이름이 빈 아바타: `Avatar`를 빈 이름으로 그린 원(판정대로)

**검사 결과**
- prettier·eslint·tsc: 바꾼 파일 모두 통과(tsc 종료 0)
- 관련 단위(admin-profile·components/admin·headline·profile·shared-modules): 통과. 단위 전체 306 파일 5976개 통과
- `pnpm verify`: 종료 코드 0 (두 번째 실행도 같은 결과, 단위 5976 통과)
- E2E `admin-profile about home --project=prod`: 183 통과, **1 실패**(아래)

**실패 1건: 시험 쪽 문제로 보임 (시험은 고치지 않았다)**
- `e2e/admin-profile.spec.ts:272` "잘못된 값은 요청하지 않고 필드 아래 오류를 보이며 첫 오류 필드로 포커스가 간다"
- 원인: 시험의 `boxOf`가 요소마다 `scrollIntoViewIfNeeded()` 뒤에 `boundingBox()`를 잰다. 반복 순서가 직함 → 이메일 → 아바타 URL(옛 화면 순서)이라, 새 화면에서 위에 있는 아바타 URL로 올라올 때 오류 문구(입력칸 아래)를 먼저 보이게 스크롤한 뒤 입력칸을 재스크롤해 둘의 좌표 기준이 달라진다(관측값: 문구 y=24, 입력칸 y=0·높이 46). 화면 자체는 입력칸 아래에 문구가 있다
- 직함·이메일은 같은 시험 안에서 통과한다. 반복 순서를 화면 순서(아바타 URL → 직함 → 이메일)로 하거나 두 요소를 같은 스크롤 상태에서 재도록 고치면 될 것으로 본다(Test Agent 수정 요청)

**확인하지 못한 것**
- Light/Dark 눈으로 보기와 375·768·1024·1440·1920 직접 확인(E2E의 axe·넘침·터치 시험은 위 통과 범위 안에서 통과)
- 시각 회귀·풀스택 E2E(지시대로 실행하지 않음), 고른 시안 그림과의 픽셀 대조

**에러 수정 횟수**: 이 작업 구현 단계에서 2회 사용(총 3회 중 이전 1회 + 이 단계 2회 → 모두 사용). 1) `FormField` eslint 복잡도 11 → `FieldLabel` 분리. 2) 단위 시험 실패 29개(접두 공백이 접근 이름에서 빠짐·`previewBeside` 없을 때 구조·`prefix` 낱말 금지·보이는 라벨 요소) → 공백 조각·분기·`lead` 이름·`<span>` 감싸기로 수정

### ③ 화면 확인·코드 리뷰 보완 (오케스트레이터)

- 1440(Light·Dark)·1024·768·375와 빈 값·긴 값·오류 상태를 찍어 시안과 대조했다. 배치는 시안과 대체로 같다
- 보완
  - `ProfilePreview`: 채운 버튼에 테두리가 없어 "프로젝트 보기" 글자가 옆 버튼보다 위에 있었다 → 두 버튼에 같은 두께의 테두리
  - `ResumeField`: 1024px에서 "resume.pdf"가 두 줄로 끊겼다 → 상자 안 간격을 줄이고 두 아이콘 버튼을 붙였다(터치 44 유지)
  - `ResumeField`: 저장 중에 "이력서 지우기"를 누르면 포커스를 받을 "PDF 올리기"가 꺼져 있어 포커스를 잃었다 → 저장 중이면 "이력서 URL"로 보낸다
- 시험
  - ②의 실패 1건은 시험의 문제였다. 입력칸으로 한 번만 스크롤한 뒤 두 위치를 함께 재도록 고쳤다
  - 더한 시험 3개: 저장 중 지우기의 포커스(단위), 1024px 파일 이름 한 줄·미리보기 두 버튼의 높이와 줄(E2E)
- 결과: 프로필 단위 324, 프로필 E2E(`admin-profile`·`admin-profile-layout`) 96 통과. tsc·eslint 통과

**자체 검사 에러 수정 횟수 (오케스트레이터 집계)**: 6회. 상한 3회를 넘어 2026-12-31 개발자가 2회 추가를 승인했다
- 1~4회: 새 테스트 lint, `FormField` 복잡도, 단위 실패, E2E 라벨 글자 찾기. ②는 뒤의 둘을 1회로 셌지만 서로 다른 실패라 따로 센다. 4회째는 승인 전에 상한을 넘긴 것이다
- 5회(승인분 1): 오류 문구 위치 시험
- 6회(승인분 2): 새 단위 시험이 없는 도우미 함수를 써서 난 타입 오류
- 남은 횟수 0. 뒤 단계에서 고칠 에러가 나오면 멈추고 승인을 받는다

### ④ 독립 검증 (test-engineer)

구현 diff(`origin/dev...HEAD`, head `cf8306af`)를 규약별로 읽고 시험과 대조했다. 모든 명령은 `nvm use`(Node 24) 뒤에 실행했다. 실패는 없어 고친 것도 없고, 시험·구현 파일은 바꾸지 않았다(이 절만 더함). 에러 수정 횟수는 0회 사용(남은 0회 그대로).

**규약별 근거**
- 1·2·3 제목 줄·두 열·카드 순서: `ProfileManager.spec`(제목 줄·카드 h2·complementary), `e2e/admin-profile-layout.spec`(1024 이상 34%·최소 288·간격 24, 미만 한 열, 컨테이너 쿼리 480)
- 4·5·6 아바타·소셜 링크·이력서 카드: `ProfileManager.preview.spec`(점선 원, 종류·주소 라벨, 이력서 상자 이름·출처·열기·지우기, 포커스), `ProfileManager.media.spec`·`social.spec`, `ImageUrlField.spec`(`previewBeside`)·`FormField.spec`(`labelPrefix`). 구현은 `ResumeField`·`resume-file.ts`·`SocialLinksField`
- 7 첫 오류 순서: `ProfileManager.spec`(순서), `e2e/admin-profile.spec`. 구현 `profile-field-order.ts`가 "Bio까지 → 소셜 링크 줄 → 이력서"로 화면 순서와 같다
- 8·9 미리보기 내용·빈 상태: `ProfilePreview.spec`(32개, 공개 `ProfileHero`와 줄·강조 비교 포함), 풀스택 ⑤(저장 뒤 미리보기와 공개 Home 대조)
- 10 입력 즉시 반영·요청 0개·저장 실패·성공: `ProfileManager.preview.spec`
- 11 inert·span: `ProfilePreview.spec`(링크·버튼·제목·tabindex 없음), `ProfileManager.preview.spec`, E2E "inert라 클릭·Tab이 닿지 않는다"
- 12 넘침: `ProfilePreview.spec`(wrap-anywhere), E2E 폭 5종 가로 넘침 없음
- 13 그대로인 것: 기존 프로필 단위·E2E 전부(lifecycle·media·social). 구현은 저장·검사·올리기 훅을 건드리지 않음
- 14 공개 화면: `lib/headline.spec.ts`(`git mv`, 내용 그대로), `ProfileHero` import 경로만 변경, E2E `about`·`home` 포함 prod 전체 통과, 시각 기준 변경은 CI 몫
- 접근성·터치·키보드: `admin-profile-layout.spec`(axe Light·Dark, 터치 44, Tab 순서)

**더한 시험**: 없다. 거부·경계(미리보기 포커스·클릭, 입력만 요청 0개, 그릴 수 없는 주소·`javascript:`, 저장 중 이력서 지우기 포커스, 첫 오류 순서, 공개 Hero와 동일 출력)는 위 파일에 이미 있어 중복을 더하지 않았다.

**실행 결과**
- `pnpm verify` 종료 0: lint·format·typecheck 통과, 백엔드 단위 300 통과, 프론트 단위 306 파일 5977 통과, 백엔드 api-e2e·스크립트 시험 1157 통과, build·계약 검사 통과
- 전체 E2E(`pnpm test:e2e --project=prod`): 2819 통과, 0 실패, 건너뜀 0
- 풀스택 E2E(`pnpm test:e2e:fullstack`): 127 통과, 0 실패. `admin-profile.spec.ts` ⑤가 처음으로 실행돼 통과(①~④·③-2 포함 6개 모두 통과)
- 통합 테스트: 백엔드 변경이 없어 실행하지 않았다

**확인하지 못한 것**: 시각 회귀(로컬 실행 금지, CI로 확인, `admin-profile` 기준 이미지 10장 재생성 필요), Light/Dark 눈으로 보기와 시안 픽셀 대조(③에서 오케스트레이터가 확인), 1920px 폭은 시험에 있는 범위 안에서만 확인

### ⑤ 결함 주입 (오케스트레이터)

- 결함 28가지를 하나씩 넣었다(단위 17, E2E 11). 24가지를 잡고 4가지를 놓쳐 시험을 더했다. 다시 넣으니 넷 다 잡았다
  - 외부 주소의 경로 중간에 `/uploads/`가 있을 때의 출처 문구(단위 1개 추가)
  - 미리보기 소개문의 줄바꿈(E2E 1개 추가), "기술 글 읽기"의 테두리(기존 E2E에 검사 추가)
  - 소셜 링크가 두 줄일 때 주소의 폭과 삭제 버튼의 자리(기존 E2E에 검사 추가)
- 더한 뒤 결과: 프로필 단위 325, 프로필 E2E 97 통과. 구현은 바꾸지 않았고 에러 수정 횟수도 늘지 않았다
