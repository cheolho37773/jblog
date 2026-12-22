# FEAT-209 공개 전 `/robots.txt` 추가 (Issue #209)

- 마일스톤: 없음(MD1 뒤, 관리자 P6 공개 준비) · 이슈: #209 · 브랜치: `feat/FEAT-209-robots-txt` (`dev` `1e231b3`에서 생성)
- 근거: 관리자 요청 comms [A-28] 2번, jblog 답변 [jblog-24] 2·3번. 개발자 결정 2026-12-22: robots.txt를 추가해 `v0.1.6`으로 공개
- 실행 방식: 서브에이전트 조합. 새 완료 기준 시험(단위·e2e)이 필요하고, 앱 코드는 파일 하나다
- 참여 역할: test-engineer, frontend-dev
- 순서: test-engineer(실패하는 시험) → frontend-dev(구현) → test-engineer(독립 검증)
- 난도·모델: 낮음 · Sonnet
- 계약 기준: 해당 없음(API 계약 변경 없음)
- 참조: 프론트엔드 기획 §2 폴더 구조(`sitemap.ts · robots.ts`, `docs/plan/02_frontend_plan.md:71`), §9 SEO(관리자 `noindex`, `:378`), 기존 `frontend/src/app/sitemap.ts`·`sitemap.spec.ts`, `frontend/e2e/revalidate-feed-sitemap.spec.ts`
- 기획 변경 아님: 기획의 폴더 구조에 이미 있는 파일을 구현한다. 내용(전체 허용·`/admin` 제외·sitemap 주소)은 [A-28] 권장안과 같고 개발자가 승인했다

## 테스트 대상 인터페이스

| 대상 | 내용 |
|---|---|
| `frontend/src/app/robots.ts` | Next 메타데이터 라우트. `export default function robots(): MetadataRoute.Robots`(동기). `export const dynamic = 'force-dynamic'`: sitemap·feed처럼 사이트 주소를 실행 env에서 읽어 canonical과 같은 출처를 쓰게 한다 |
| 반환값 | `{ rules: { userAgent: '*', allow: '/', disallow: '/admin' }, sitemap: new URL('/sitemap.xml', SITE_URL).toString() }`. `host`는 넣지 않는다 |
| 사이트 주소 | `env.public.NEXT_PUBLIC_SITE_URL`(`@/lib/env`). 문자열을 이어 붙이지 않고 `new URL`로 만든다(`post-url.ts` 머리 주석과 같은 이유) |
| `GET /robots.txt` (빌드 산출물) | 200, `Content-Type` `text/plain`, 본문에 `User-Agent: *`, `Allow: /`, `Disallow: /admin`, `Sitemap: <사이트 주소>/sitemap.xml` 줄. 픽스처 API를 호출하지 않는다 |

## 할 일

**test-engineer (먼저)**
- 단위: `frontend/src/app/robots.spec.ts`(Vitest). `sitemap.spec.ts`처럼 `server-only`·`@/lib/env`를 모의하고 동적 import한다
  - 반환값이 위 표와 같다
  - 사이트 주소가 바뀌면 `sitemap`이 따라 바뀐다
  - `host`가 없다
  - `dynamic === 'force-dynamic'`
- e2e: prod 프로젝트(픽스처 API)에서 `GET /robots.txt`. 200, `text/plain`, 위 네 줄, 사이트 주소는 e2e 서버의 `NEXT_PUBLIC_SITE_URL` 기준. 파일은 `frontend/e2e/robots.spec.ts`
- 구현 전 실패를 확인하고 인계한다

**frontend-dev**
- 위 인터페이스대로 `robots.ts`를 구현한다. 머리 주석에 "왜"를 적는다
  - `/admin`은 이미 `X-Robots-Tag: noindex`가 붙지만, 크롤러가 아예 요청하지 않게 한다
  - sitemap 주소는 sitemap·canonical과 같은 `NEXT_PUBLIC_SITE_URL`에서 만든다
- `pnpm --filter @jblog/frontend build` 뒤 standalone 서버에서 `/robots.txt`를 확인한다

**test-engineer (독립 검증)**
- 단위·e2e 통과, 기존 `sitemap`·`feed`·`layout` e2e 회귀 없음

## 실행 명령

- `pnpm verify`
- `pnpm --filter @jblog/frontend test -- robots`
- `pnpm --filter @jblog/frontend test:e2e -- robots revalidate-feed-sitemap`
- `grep -q '^- 참여 역할:' docs/work/MD1/tasks/FEAT-209.md`

## 필수 검증

- 성공: `/robots.txt` 200·`text/plain`·네 줄, sitemap 주소가 사이트 주소 기준
- 거부: `/admin`이 `Disallow`에 있다. `/admin/**` 응답 헤더(`X-Robots-Tag`)는 바뀌지 않는다(기존 시험)
- 회귀: sitemap·feed·layout e2e, `pnpm verify`

## 비밀값

없음(`NEXT_PUBLIC_SITE_URL`은 공개 주소)

## 하지 말 것

- `next.config.ts`·`proxy.ts`·Dockerfile·`ci.yml` 변경
- 시각 회귀 로컬 실행
- 배포 태그(배포는 개발자 지시로 `v0.1.6`)

## 인계 노트

- 커밋: 시험 선작성 `4db46d9`(test-engineer), 구현 `474aae9`(frontend-dev)
- 선작성 실패 확인: 단위 6건 `Cannot find module '/src/app/robots'`, e2e 4건 `/robots.txt` 404(not-found HTML)
- 시험 추가 1건: 단위 "사이트 주소 끝에 슬래시가 있어도 // 가 생기지 않는다"(지시서의 `new URL` 규칙을 고정)
- e2e 사이트 주소 기대값은 `baseURL`에서 만든다. prod 프로젝트 `NEXT_PUBLIC_SITE_URL`·`baseURL`이 모두 `originOf(PROD_SERVER)` = `http://localhost:3200`(`frontend/playwright.config.ts:17,75`)
- 독립 검증: 변경이 파일 하나(`robots.ts`, 16줄)라 test-engineer 대신 오케스트레이터가 했다(2026-12-22, 커밋 `474aae9`)
  - 코드 대조: 인터페이스 표와 같음(`force-dynamic`, `new URL`, `host` 없음, `/admin`은 이름 있는 상수)
  - `pnpm verify` 종료 코드 0(단위 155파일 2741건 포함)
  - `playwright test --project=prod e2e/robots.spec.ts e2e/revalidate-feed-sitemap.spec.ts e2e/layout.spec.ts` 54건 통과
  - 빌드한 standalone 서버의 `/robots.txt`(frontend-dev 확인, `NEXT_PUBLIC_SITE_URL=http://localhost:3200`): 200, `content-type: text/plain`, 본문 `User-Agent: *` / `Allow: /` / `Disallow: /admin` / 빈 줄 / `Sitemap: http://localhost:3200/sitemap.xml`
  - 변경 파일(`dev` 대비): `frontend/src/app/robots.ts`, `frontend/src/app/robots.spec.ts`, `frontend/e2e/robots.spec.ts`, 이 지시서, 체크리스트. 참여 역할 범위 안
- 운영 값: 배포 이미지의 실행 env `NEXT_PUBLIC_SITE_URL=https://jblog.jsnspace.com`(comms [jblog-24] 2번 확인)이라 운영 본문의 Sitemap 줄은 `https://jblog.jsnspace.com/sitemap.xml`이 된다
- 에러 수정 횟수: 자체 검사 0 · CI 0 · Codex 0
