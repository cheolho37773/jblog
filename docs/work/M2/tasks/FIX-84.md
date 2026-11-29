# FIX-84 규칙 준수 E2E 간헐 실패: 색 전환 도중 읽기 (Issue #84)

- 마일스톤: M2(후속 수정) · 이슈: #84 · 브랜치: `fix/rule-compliance-flake` (`dev` `4b352cf`에서 생성)
- 실행 방식: 단일 실행 · test-engineer (테스트 코드만)
- 참여 역할: test-engineer
- 난도·모델: 낮음 → Sonnet
- 배경
  - M2-11에서 추가한 `frontend/e2e/rule-compliance-pages.spec.ts` "B 규칙 준수(실제 페이지): dark › 상세(TOC 있는 긴 글)" 1440·375가 CI에서 반복 실패한다. PR #83 run `46212599320`(재실행 포함 2회), 브랜치 run `46208216514`
  - 실패 내용: 관련 글 카드(`@related-posts`의 `a.group…`, `::before`·`::after`·`::marker`, 카드 이미지)에서 토큰 밖 색 `rgb(181, 181, 186)`이 `color`·`outline-color`·`border-*-color`로 읽힌다
  - 같은 run에서 `components/rule-compliance.spec.ts` "/dev/markdown dark"도 간헐 실패(flaky)
  - 사이트는 `globals.css`에서 `prefers-reduced-motion: no-preference`일 때 `body, body *`에 색 전환 200ms를 준다. 카드는 hover 때 색·테두리가 바뀐다
- 참조: M2-11 지시서와 인계 노트, `frontend/e2e/helpers/theme.ts`(`waitForTransitions`), `frontend/e2e/helpers/rules.ts`
- 쓰기 범위: `frontend/e2e/**`(기준 이미지 제외), 이 지시서의 인계 노트
- 하지 말 것: 구현 코드(`frontend/src/**`)·CSS 변경(필요하면 멈추고 보고), 규칙 끄기·대상 페이지 빼기·허용 색 추가, 기준 이미지 변경, `.env*` 읽기

## 규칙

| # | 항목 | 규칙 |
|---|---|---|
| 1 | 원인 확인 | 먼저 원인을 재현으로 확정한다: 테마 전환 중인지, hover(포인터가 카드 위) 중인지, 늦게 나타나는 요소인지. `rgb(181, 181, 186)`이 무엇의 중간값인지 밝힌다. CPU 부하(예: `--workers` 늘리기, 다른 부하) 아래 반복으로 재현을 시도한다 |
| 2 | 수정 방향 | 색을 읽는 검사(B 규칙 준수 페이지·컴포넌트, axe, 포커스 링, design-review의 DOM 토큰 단언)가 전환 도중 값을 읽지 않게 **테스트 쪽에서** 고정한다. 우선 후보: `page.emulateMedia({ reducedMotion: 'reduce' })`(사이트 CSS가 전환을 끈다)를 공용 열기 함수에 넣고, 포인터를 화면 밖으로 둔다. 원인이 다르면 그에 맞게. 왜 필요한지 주석 |
| 3 | 범위 | 같은 원인을 가진 다른 spec(색·대비를 읽는 것)도 함께 고친다. 시각 회귀(`helpers/visual.ts`)는 이미 애니메이션을 고정하므로 기준 이미지가 바뀌면 안 된다 |
| 4 | 검출력 유지 | 규칙 준수의 대조 테스트(토큰 밖 색을 넣으면 잡는다)가 그대로 통과해야 한다 |

## 필수 검증

- [x] 원인 재현과 설명(인계 노트)
- [x] 수정 전 실패를 재현한 조건에서 수정 후 반복 통과(로컬 부하 반복 — 횟수 기록)
- [x] `pnpm test:e2e` 전체 통과, `pnpm verify` 통과, `pnpm test:visual` 통과(기준 이미지 변경 없음)
- [ ] CI e2e 통과(오케스트레이터 확인)

## 인계 노트

### 원인 (재현으로 확정)

- 값 `rgb(181, 181, 186)`·`rgb(129, 131, 139)`는 카드 `a`의 글자색이 **light 글자색 `#181a2a`(24,26,42)와 dark 글자색 `#ffffff` 사이를 이동하는 중간값**이다(진행률 약 0.68·0.46이 R·G·B 세 채널에서 같게 나온다). hover가 아니다(Playwright 포인터는 화면 밖, 카드 hover 스타일에 색 변화 없음). 늦게 나타나는 요소 자체의 문제도 아니고, 테마 색 전환(200ms)이 읽는 시점까지 끝나지 않은 것이다.
- 왜 `waitForTransitions`가 못 막았나: 관련 글 카드는 스트리밍으로 늦게 붙는다. 붙은 시점에 부모 `body`가 색 전환 중이면 카드의 상속 색(`color: inherit`)이 프레임마다 바뀌고, `body *`의 `transition`이 그때마다 카드의 전환을 취소(`transitioncancel`)하고 새로 시작(`transitionrun`)한다. `waitForTransitions`는 `animation.finished`가 취소로 거부돼도 `catch`로 끝난 것으로 처리하므로, 취소된 전환을 기다리고 일찍 돌아와 새로 시작된 전환 도중에 색을 읽는다.
- 재현: `Emulation.setCPUThrottlingRate`(CDP) 10배 + workers 6에서 `open` 직후 카드 색을 읽으면 30회 중 6회가 중간값(예 `rgb(219, 219, 222)`, `rgb(136, 137, 145)`, 남은 애니메이션 2~25개)이었다. 같은 조건에서 `transitionrun`/`transitioncancel`이 프레임마다 번갈아 찍히는 것을 확인했다. CPU 부하 없이(workers 16만)는 138회 모두 통과해 재현되지 않았다. 느린 CI(2 workers, 느린 CPU)에서만 드러나는 경합이다.

### 수정

- `frontend/e2e/helpers/theme.ts`에 `freezeColorTransitions(page)` 추가: `emulateMedia({ reducedMotion: 'reduce' })`로 사이트 CSS의 색 전환을 끈다(전환이 없으면 기다릴 것도 없다). 이유 주석 포함. `colorScheme`은 유지된다.
- `pinTheme`에 넣지 않고 따로 둔 이유: `pinTheme`을 쓰는 hover·모션 검사(post-cards 등)는 움직임 줄이기가 켜지면 검증 대상이 사라진다.
- 색·대비를 읽는 검사의 열기 경로에서 호출: `rule-compliance-pages`, `components/rule-compliance`, `axe`, `axe-pages`, `components/axe-dev`, `blog-post-guards`(axe 구간), `components/protection-dev`(테마 지정 시, axe), `components/markdown-preview`(색 단언), `design-review/content`·`navbar-footer`(DOM 토큰). `components/token-contrast`는 `emulateMedia`에 `reducedMotion`을 같이 지정.
- 규칙·대상 페이지·허용 색·기준 이미지는 바꾸지 않았다. `frontend/src/**`·CSS 변경 없음.

### 검증 결과

- 재현 조건(CPU 10배, workers 6, 카드 색이 `rgb(255, 255, 255)`인지 확인하는 임시 프로브, 저장소에 넣지 않음): 수정 전 경로 30회 중 6회 실패, `freezeColorTransitions` 적용 경로 30회 중 0회 실패.
- 실제 spec 반복: `rule-compliance-pages`·`components/rule-compliance`·`axe-pages`를 `--repeat-each=5 --workers=10`로 실행 74건 통과(CPU 부하 상태). 별도로 dark `rule-compliance-pages` 수정 전 코드로 `--repeat-each=6 --workers=16` 138건 통과(부하 없는 재현 시도, 실패 재현은 안 됨).
- `pnpm test:e2e` 825건 통과, `pnpm verify` 통과, `pnpm test:visual` 통과(기준 이미지 변경 없음: `git status`에 `frontend/e2e/visual/__screenshots__` 변경 없음). 대조 테스트(토큰 밖 색 검출)는 그대로 통과.
- 개발자 서버: 4000·3001 포트에 개발자 프로세스가 떠 있었고 건드리지 않았다(e2e는 3100·3101·3200·3201·4100 사용).

### 오케스트레이터 확인

- 깨끗한 클론 `16475e9`(Node 24): `pnpm verify` 0 · `pnpm test:e2e` 0(825건 통과) · 백엔드 없는 `docker build -f frontend/Dockerfile .` 0
- `pnpm test:visual`: 1회차 74건 통과, 2회차 60건 실패(14건 통과) — 모든 페이지 기준 이미지가 같은 크기(Light 43·Dark 51픽셀, 컴포넌트 79·89)로 달랐다. 같은 클론에서 다시 4회 연속 74건 통과로 재현되지 않았고, 실패 산출물은 남기지 못했다(검사 뒤 클론을 지움). 서버 로그에 오류 없음. M2-11 ①에서 본 `/blog` 43픽셀 간헐 실패와 같은 종류로 보이며, 이번 수정(색을 읽는 E2E)과는 다른 문제다. CI 시각 회귀는 지금까지 통과해 왔다. 후속: 다음에 재현되면 `test-results`를 보존해 원인을 확인한다(오케스트레이터 검증 절차에 실패 시 산출물 보존 추가)
