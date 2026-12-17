# DOCS-195 저장소 메인 README 개편 (Issue #195)

- 마일스톤: 없음(MD1 뒤 문서 작업) · 이슈: #195 · 브랜치: `docs/DOCS-195-readme` (`dev` `4731f82`에서 생성)
- 실행 방식: 단일 실행 — 문서와 이미지 1장만 바꾸고 코드는 바꾸지 않는다
- 참여 역할: orchestrator
- 난도·모델: 낮음 · Opus
- 계약 기준: 해당 없음
- 참조: 개요 §1·§2.1·§3·§7, 협업 §3·§5.2·§6·§7, M2·M3·MD1 report, 체크리스트 진행 현황

## 할 일

개발자가 정한 구성(2026-12-15)으로 `README.md`를 다시 쓴다.

1. 소개와 Home 화면 캡처 1장(`docs/assets/readme-home.png`)
2. jblog 소개, 구현된 기능(`dev` 기준, 구현된 것만)
3. 기술 스택: 아이콘 한 줄(skillicons.dev) + 버전 표
4. 구조(Mermaid), 하네스 구성, 에이전트·스킬
5. 숫자로 본 개발 기록, 겪은 문제, 진행 현황, 로컬 실행, 문서 목록, 브랜치

작성 기준
- 위키백과 "Signs of AI writing"의 특징을 피한다: 과장된 의미 부여, "A가 아니라 B" 구문, 내용 없는 세 개 나열, 굵은 글씨·이모지 남발, 둥근 따옴표, 막연한 출처
- 디자인: 위키백과에 해당 문서가 없어 "AI slop"의 획일성·장식성 지적만 참고한다. 배지 나열·제목 이모지·장식 이미지를 쓰지 않고 실제 화면 캡처를 쓴다
- 숫자와 사실은 기록(report, 체크리스트, `package.json`, `gh`)에서 가져온다

## 화면 캡처 방법

- 로컬 DB 컨테이너 안의 테스트 전용 DB(`scripts/test-db`)에 `db:seed`(합성 데이터) → 풀스택 E2E 서버(전용 포트 4200·3300·3400, `NODE_ENV=test`)로 운영 빌드 실행
- 임시 Playwright 파일(커밋하지 않음)로 시드 → 테스트 관리자 세션 → `POST /api/admin/revalidate/all`·작업 실행 → `/`를 1440×900, 배율 2, Light로 전체 페이지 캡처. 첫 시도는 빌드 때 만들어진 빈 Home이 찍혀 캐시 갱신을 더했다
- 임시 파일과 `.fullstack-frontend/`는 실행 뒤 지웠다

## 필수 검증

- README 안 상대 링크가 모두 있는 파일을 가리킨다
- 아이콘 ID가 모두 이미지로 응답한다(`playwright`·`turborepo`는 빈 응답이라 뺐다)
- `pnpm verify` 통과(문서 변경이라 영향 없음 확인)

## 개발자 수정 요청 (2026-12-15, push 뒤)

1. 보안 검토: 공격자에게 도움이 될 운영 세부를 README에서 뺀다
   - 운영 경로 구성(CDN·프록시 제품명), 클러스터·배포 도구 이름, 운영 DB 메이저 버전, 컨테이너 UID, 운영 환경 변수 이름·값, 에이전트의 클러스터 접근 방식, 서버 관리자 소통 방식
   - 그대로 둔다: 인증 설계 개요(코드가 공개라 숨길 이득이 없고, 방어 수단 설명이다), 로컬 실행 명령, 합성 데이터 캡처(PNG에 텍스트·EXIF 메타데이터 청크 없음)
2. "jblog는 어떤 사이트인가" → "소개", 내용은 "개인 기술 블로그 사이트"만
3. "어떻게 만들었나: 하네스 구성" → "하네스 구성"
4. 작업 흐름도에 에이전트를 넣는다: 실행 방식 분기(공유 계약·기능/버그·작은 수정) → test-engineer 선작성 → 구현 에이전트 → test-engineer 독립 검증 → docs-writer → 자체 검사 → Codex(지적·G3) → CI → 개발자 Merge. 근거는 협업 §4.0·§4.2·§4.3

## 하지 말 것

- 코드·기획 문서 변경, 실데이터·개인정보·비밀값 기재, 배포 주소를 링크로 넣기(공개 전)

## 인계 노트

- 숫자 출처: Merge된 작업 PR 93개(`gh pr list --state merged`, base `dev`), 지시서 84개, Codex 결과 216개(`docs/reviews/*/r*.codex.md`), 테스트 수는 M3 report §4-2(M3-20 기준)
- 필수 검증 결과 (2026-12-15, 대상 `bcf4820` — 이 줄을 더한 커밋은 이 지시서만 바뀐다)
  - 깨끗한 클론(scratchpad, `git clone --branch docs/DOCS-195-readme`) → `pnpm install --frozen-lockfile` → `pnpm verify` 종료 코드 0. 클론은 확인 뒤 지웠다
  - 아이콘: README의 14개 ID를 `curl -s -o /dev/null -w '%{http_code}/%{size_download}' "https://skillicons.dev/icons?i=<ID>"`로 하나씩 요청, 모두 200·950~13121바이트. 뺀 `playwright`·`turborepo`는 200이지만 256바이트(빈 이미지)
  - 상대 링크: README의 `](경로)` 11개 모두 파일 있음(셸 `[ -e ]` 검사)
- 에러 수정 횟수: 자체 검사 0 · CI 0 · Codex 2 (r1 React Hook Form 표기 → `bcf4820`, r2 필수 검증 기록 누락 → 이 기록)
