# CHORE-198 에이전트 연결: 플랫폼 값 표·변경 제한 문구·settings 자기 편집 deny (Issue #198)

- 마일스톤: 없음(MD1 뒤, 관리자 P4 마지막 단계) · 이슈: #198 · 브랜치: `chore/CHORE-198-agent-link` (`dev` `90fa696`에서 생성)
- 근거: 관리자 요청 comms [A-13](2026-12-16, 인프라 `docs/06-2` §12, 배포 가이드 방식 2). 개발자 승인 2026-12-16("4번까지 넣어서 진행")
- 실행 방식: 단일 실행 — 규칙 문서·설정만 바꾸고 코드는 바꾸지 않는다
- 참여 역할: orchestrator
- 난도·모델: 낮음 · Opus
- 계약 기준: 해당 없음
- 참조: 관리자 배포 가이드(`1_infra/agent/DEPLOY-GUIDE.md`) 머리말·§4 "방식 2 차이"·§8, 관리자 템플릿 `1_infra/agent/CLAUDE.service.md` "플랫폼 값", MD1 plan 결정 4(`docs/work/MD1/plan.md:60`)

## 할 일

1. `CLAUDE.md` "배포·플랫폼" 절에 **플랫폼 값 표** 추가. 항목은 관리자 템플릿과 같고 값은 [A-13] 그대로 옮긴다(관리자가 정함)
2. 같은 절에 문구 3개 추가
   - 배포 태그는 하나씩, 이전 실행이 끝난 뒤 단다(가이드 §4 "방식 2 차이")
   - **관리자 요청 없이 하지 않는 변경**: 이 절·플랫폼 값 표의 삭제·완화, `.claude/settings.json`의 deny·hooks, 소유권 훅 구현·규칙을 금지 규칙을 우회·약화하는 방향으로 바꾸는 것, `ci.yml`의 deploy job(호출부 SHA·`needs`·입력). 이 파일이 바뀌는 PR은 개발자에게 명시하고 플랫폼 관련이면 comms로 알린다
   - 운영 DB 읽기는 `jblog_read`(가이드 §8). 실데이터 반입 후 조회 결과를 comms·이슈·로그에 옮기지 않는다
3. `.claude/settings.json` deny에 `Edit(./.claude/settings.json)`, `Edit(./.claude/settings.local.json)` 추가. 다른 deny·allow·hooks는 바꾸지 않는다
   - MD1 plan 결정 4(`Edit(./.claude/**)`·`Edit(./CLAUDE.md)`는 넣지 않음)와 어긋나지 않는다. 실행 중 에이전트가 자기 deny를 풀 수 있는 두 파일만 막고, `.claude/.current-role`·`agents/`·`skills/`·`CLAUDE.md` 편집과 `~/.claude` 메모리 쓰기는 그대로 허용한다. 이후 settings 변경은 개발자가 직접 한다
4. `AGENTS.md` 검수 관점에 9번 "플랫폼 보호 파일" 추가(2번 목록의 파일이 바뀌었는지 확인)

## 필수 검증

- `.claude/settings.json`이 올바른 JSON이고, `dev` 대비 diff가 deny 2줄 추가(와 앞 줄 쉼표)뿐이다
- 플랫폼 값 표 9항목이 [A-13] 값과 글자 그대로 같다
- `pnpm verify` 통과(문서·설정 변경이라 영향 없음 확인)
- Merge 뒤 새 세션에서 연결 확인(조회만, [A-13] 5번): `auth whoami`, `get pods -n svc-jblog`, 가이드 §8 로그 조회 1회, Edit 도구로 `.claude/settings.json` 수정 시도 거부(파일 불변). 결과는 comms에 남긴다. 권한 우회 시험은 하지 않는다

## 하지 말 것

- 다른 deny·hooks·소유권 규칙 변경, 배포 태그, 클러스터 변경, 1_infra에서 comms 파일 외 수정

## 인계 노트

- 이 작업은 위 "관리자 요청 없이 하지 않는 변경"에 해당하는 파일(`CLAUDE.md` 해당 절, `.claude/settings.json` deny)을 바꾼다. 근거는 관리자 요청 [A-13]이며, 금지 규칙을 강화하는 방향이다
- deny 추가는 편집 직후 이 세션에도 적용됐다. 이 브랜치에서 settings를 더 고쳐야 하면 개발자가 직접 한다
- 필수 검증 결과 (2026-12-16, 커밋 전 작업 트리)
  - `python3 -c "import json;json.load(open('.claude/settings.json'))"` 성공, `git diff dev -- .claude/settings.json`은 deny 2줄 추가와 앞 줄 쉼표뿐
  - 플랫폼 값 표 9항목을 [A-13] 표와 대조해 같음을 확인
  - `pnpm verify` 종료 코드 0
  - Merge 뒤 연결 확인은 새 세션에서 하고 comms에 남긴다
- 함께 체크: 체크리스트 "관리자 온보딩(P4) 뒤 첫 배포 `v0.1.0`, 운영 시험 확인"은 comms [A-11]·[A-12]로 완료가 확인돼 이 PR에서 체크했다
- 에러 수정 횟수: 자체 검사 0 · CI 0 · Codex 0
