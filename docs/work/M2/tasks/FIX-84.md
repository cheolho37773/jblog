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

- [ ] 원인 재현과 설명(인계 노트)
- [ ] 수정 전 실패를 재현한 조건에서 수정 후 반복 통과(로컬 부하 반복 — 횟수 기록)
- [ ] `pnpm test:e2e` 전체 통과, `pnpm verify` 통과, `pnpm test:visual` 통과(기준 이미지 변경 없음)
- [ ] CI e2e 통과(오케스트레이터 확인)

## 인계 노트
