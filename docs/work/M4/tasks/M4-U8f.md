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
  - [ ] 다섯 종류의 이름·종류 표시·이동 주소
  - [ ] 문서 상세 창, 이전·다음, 다운로드·주소 복사
  - [ ] 삭제 거부 안내의 사용처
  - [ ] 사용처를 눌러 이동하고 뒤로 가면 조건 유지
- 거부·회귀
  - [ ] 사용처 없음, 없어진 대상, 실패·다시 시도·404·401
  - [ ] 파일을 옮길 때 늦은 응답, 열 때마다 새로 조회
  - [ ] 화살표 키와 포커스, 다시 시도 뒤 포커스
  - [ ] 긴 이름·많은 사용처(30개)·작은 화면에서 배치(1440·1024·768·375·320)
  - [ ] 크게 보기·올리기·검색·삭제의 기존 동작
  - [ ] 가로 넘침 없음, axe 위반 없음, 터치 영역 44
  - [ ] `pnpm verify`, E2E, 풀스택 E2E

## 인계 노트
