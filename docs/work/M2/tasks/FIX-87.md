# FIX-87 시각 회귀 간헐 실패: 굵은 글자 LCD 안티에일리어싱 차이 (Issue #87)

- 마일스톤: M2(후속 수정, M3 착수 전) · 이슈: #87 · 브랜치: docs/collab-m2-feedback
- 개발자 지시(2026-11-29): 별도 PR 없이 M2 보정 문서 브랜치 `docs/collab-m2-feedback`(#90)에서 함께 해결한다
- 실행 방식: 서브에이전트 조합 — devops-engineer(Playwright 시각 회귀 브라우저 인자) → test-engineer(기준 이미지 재생성·반복 검증·검출력)
- 참여 역할: devops-engineer, test-engineer
- 난도·모델: 보통 → Sonnet
- 배경
  - CI에서 시각 회귀가 실행 단위로 한꺼번에 실패한다(2026-11-29 하루 3회: run `46218836638` Footer 칸 제목 43·51픽셀, run `46234320812` 카드 제목·날짜 수천 픽셀 42장). 재실행하면 통과한다
  - 1차 조사(같은 날, 이 지시서의 이전 판 — 내용은 #87 코멘트): CPU가 모자란 실행에서 **굵은 글자 가장자리의 LCD 서브픽셀 안티에일리어싱 채널 값**만 달라진다. 글자 모양·잉크 총량·위치는 같다. 폰트 로딩 시점·색 전환·소수 픽셀 배치는 원인에서 배제했다. 로컬 컨테이너에서 CPU 부하로 재현했다
- 결정(개발자, G2 2026-11-29): 시각 회귀 브라우저에서만 LCD 서브픽셀 글자를 끄고(`--disable-lcd-text`, 흑백 안티에일리어싱) 기준 이미지 74장을 다시 만든다. 실제 사이트 화면은 바뀌지 않는다. UI §11-6에 기록한다(이 PR, 오케스트레이터)
- 참조: `frontend/playwright.config.ts`(`VISUAL_CHROMIUM_ARGS`), `scripts/visual/run.sh`, `frontend/e2e/helpers/visual.ts`, UI §11-6, 협업 §4.3-a
- 쓰기 범위: devops-engineer `frontend/playwright.config.ts` / test-engineer `frontend/e2e/**`(기준 이미지 포함)·이 지시서 인계 노트
- 하지 말 것: 허용 오차(`maxDiffPixels`·`threshold`) 변경, 마스크 추가, 대상 빼기, 구현(`frontend/src/**`)·CI 설정 변경, `.env*` 읽기, Docker 볼륨 삭제 명령, `pkill` 패턴

## 규칙

| # | 항목 | 규칙 |
|---|---|---|
| 1 | 인자 | `VISUAL_CHROMIUM_ARGS`에 `--disable-lcd-text`를 추가하고 왜 필요한지 주석(실행마다 서브픽셀 채널 값이 달라지는 문제, #87). 다른 프로젝트(prod·components·design-review)에는 넣지 않는다 |
| 2 | 효과 확인 먼저 | 기준 이미지를 바꾸기 전에, 인자를 넣은 상태로 **CPU 부하 반복**(1차 조사의 재현 조건: 컨테이너 안 busy loop + `--cpus` 제한)에서 같은 실행 안 캡처 2회가 서로 같은지(또는 임시 기준 이미지로 반복 비교)를 확인한다. 효과가 없으면 멈추고 보고한다 |
| 3 | 재생성 | 효과가 확인되면 `pnpm test:visual:update`(컨테이너)로 74장을 다시 만든다. 장수·이름은 그대로다 |
| 4 | 검증 | 부하 없는 반복 3회 + CPU 부하 반복 최소 10회 실패 0. 검출력: 토큰 색 1개·간격 4px 시험 변경이 여전히 검출된다(시험 변경은 커밋하지 않는다). 실패가 나면 `test-results`를 먼저 보존 |

## 필수 검증

- [ ] 인자 적용 전후 부하 반복 결과(재현율 → 실패 0)
- [ ] 기준 이미지 74장 재생성, 부하 없는 3회·부하 10회 통과
- [ ] 검출력(색·간격 시험 변경) 유지
- [ ] `pnpm verify` 통과
- [ ] CI e2e(시각 회귀 포함) 통과(오케스트레이터 확인)

## 인계 노트

### ① devops-engineer

- 바꾼 것: `frontend/playwright.config.ts`의 `VISUAL_CHROMIUM_ARGS`(visual 프로젝트 전용)에 `--disable-lcd-text` 추가, 이유 주석(#87, UI §11-6) 추가. prod·components·design-review에는 넣지 않았다. 허용 오차·다른 설정은 그대로다
- 검사: `pnpm --filter @jblog/frontend typecheck`, `pnpm lint`, `pnpm format:check` 통과
- 하지 않은 것: 기준 이미지 재생성·부하 반복 검증(test-engineer 단계)
