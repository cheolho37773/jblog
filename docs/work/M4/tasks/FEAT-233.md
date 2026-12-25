# FEAT-233 로고 마크(C 코드 커서)·브라우저 탭 아이콘 (Issue #233)

- 마일스톤: M4(계획 밖 추가, 개발자 요청) · 이슈: #233 · 브랜치: `feat/FEAT-233-logo-mark` (`dev` `c700ff3`에서 생성)
- 실행 방식: 서브에이전트 조합 — 테스트 먼저(test-engineer) → 구현(frontend-dev) → 독립 검증(test-engineer). 기획 개정은 오케스트레이터
- 참여 역할: test-engineer, frontend-dev
- 난도·모델: 낮음 · Sonnet
- 결정(G2, 개발자 2026-12-25): 시안 C "코드 커서"를 jblog 마크로 쓴다(시안 캔버스 5종 중 선택). 지금 글자 로고는 마크 + 글자로 바꾸고, 브라우저 탭에 마크가 보이게 한다
- 참조: UI §5.1 Logo 행·§5.9 카피라이트·§9, 프론트 메타 절(`title` 템플릿), `frontend/src/components/layout/Logo.tsx`

## 마크 모양 (viewBox `0 0 32 32`)

- 둥근 사각형 `rx=8` 32×32
- 글자 j: `<path d="M18 12.5V21a4.5 4.5 0 0 1-4.5 4.5H12" stroke-width="3.4" stroke-linecap="round" fill="none"/>` + 점 `<circle cx="18" cy="7.6" r="2.1"/>`
- 커서: `<rect x="21" y="23.3" width="6.5" height="2.6" rx="1.3"/>`
- 색 (필요 토큰 — 모두 기존 토큰, 새 토큰 없음)

  | 부분 | Light | Dark | 토큰 |
  |---|---|---|---|
  | 사각형 채움 | `#181A2A` | `#242535` | Light `--color-text-strong`, Dark `--color-surface-2` → 컴포넌트 안 CSS 변수로 분기(아래) |
  | 사각형 테두리 | 없음 | `#3B3C4A` 1.5px | Dark `--color-border-strong` |
  | j·점 | `#FFFFFF` | `#FFFFFF` | `--color-on-primary`(양 테마 `#FFFFFF`) |
  | 커서 | `#4361EE` | `#7B93FF` | `--color-primary-text` |

  - 사각형 채움은 테마마다 다른 토큰을 쓴다. `globals.css`에 새 토큰을 만들지 않고, 마크 컴포넌트의 클래스로 `[data-theme='dark']` 일 때 채움·테두리를 바꾼다(Tailwind `dark:` 변형이 이미 `data-theme`를 따르면 그것으로)

## 할 일

1. `LogoMark` 컴포넌트(`frontend/src/components/layout/LogoMark.tsx`): 위 SVG, `size` prop(px), 장식이라 `aria-hidden="true"`(이름은 Logo 링크의 `aria-label`)
2. `Logo`: 마크 + 글자 "jblog", gap 8. 마크 크기 Navbar 28px, Footer 20px(Footer는 `className`처럼 prop으로). 링크 이름 "jblog 홈"과 높이 44px 터치 타겟 유지
3. 탭 아이콘 — Next 파일 규칙(`frontend/src/app/`)
   - `icon.svg`: 마크. `<style>`의 `@media (prefers-color-scheme: dark)`로 Dark 색(브라우저 탭 막대는 브라우저·OS 테마를 따르므로 사이트 테마 설정이 아니라 이것을 따른다)
   - `favicon.ico`(16·32, Light 색), `apple-icon.png`(180×180, Light 색, 여백 없이 둥근 모서리는 기기가 처리하므로 사각형 채움 끝까지)
   - PNG·ICO는 `icon.svg`에서 만든다(만든 명령을 인계 노트에). `<head>`에 `rel="icon"`·`apple-touch-icon`이 공개·관리자 페이지 모두 나오는지
4. `/favicon.ico`·`/icon.svg`·`/apple-icon.png` 요청이 200이고 프록시(`/admin` 전용 matcher)·`robots`와 충돌하지 않는지

## 테스트 대상 인터페이스

- `frontend/src/components/layout/LogoMark.tsx`: `export function LogoMark({ size, className }: { size: number; className?: string })` → `<svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" data-testid="logo-mark">` (사각형 `rect`·j `path`·점 `circle`·커서 `rect`)
- `Logo`: 기존 이름·href 그대로 + 링크 안에 `logo-mark` 1개 + 글자 "jblog". `markSize?: number`(기본 28)
- 아이콘 파일: `frontend/src/app/icon.svg`, `favicon.ico`, `apple-icon.png`
- E2E(스모크): 공개 `/`와 관리자 로그인 페이지의 `<head>`에 `link[rel~="icon"]`가 있고, 그 `href` 응답이 200

## 필수 검증

- 성공: Logo 단위 테스트(마크 1개, 이름 "jblog 홈", 글자), 아이콘 링크 E2E, Light·Dark에서 마크 색(계산된 `fill`이 위 표와 같음)
- 회귀: Navbar·Footer 기존 테스트, axe 0(마크는 장식), 시각 회귀는 **로컬 실행 금지** — CI에서 확인하고 기준 이미지는 CI 수동 작업(`visual-baseline.yml`)으로 다시 만든 뒤 픽셀 비교로 변화가 로고 자리뿐인지 확인(오케스트레이터)
- `pnpm verify`

## 실행 명령

```bash
source ~/.nvm/nvm.sh && nvm use
pnpm --filter frontend test -- Logo
pnpm verify
```

## 하지 말 것

- 관리자 머리글 "jblog 관리자" 변경(관리자 기준 이미지 40장 재생성을 피한다), 새 디자인 토큰, 외부 아이콘 서비스
- 시각 회귀 로컬 실행, 기준 이미지 직접 수정
- 기획 문서 수정(오케스트레이터)

## 인계 노트

- 에러 수정 횟수: 자체 검사 1 · CI 0 · Codex 0 (최종 검수 전 값)
- 아이콘 생성: ImageMagick 자체 SVG 변환기(MSVG)는 j의 원호(`a`) 획을 그리지 못해 처음 만든 `favicon.ico`·`apple-icon.png`에 j 세로 획이 빠졌다(자체 검사 1). Playwright Chromium으로 마크 SVG(Light 색, favicon rx 8 · apple rx 0)를 16·32·180px로 렌더링한 PNG에서 `magick f16.png f32.png favicon.ico`, `magick apple.png -strip -define png:bit-depth=8 apple-icon.png`로 다시 만들었다
