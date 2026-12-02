// M3-09: 캐시 갱신 수신 경로(/internal/revalidate) E2E가 쓰는 상수. 픽스처 서버(prod 프로젝트)용이다.
// playwright.config.ts의 envOf가 픽스처 프론트 서버에 REVALIDATE_SECRET으로 넣는 값은 아래 REVALIDATE_DUMMY_FIXTURE와
// 같아야 하고, 직접 주소는 PROD_SERVER.port(프록시를 거치지 않는 Next 서버)와 같아야 한다 (devops 인계 노트 참고).
// 비밀이 아니다: 명백한 더미 값이며 32자 이상 규칙만 맞춘다.

/** 프록시(3200)를 거치지 않는 prod 프론트 서버 주소. 프록시는 /internal/*을 막으므로 직접 부른다. */
export const PROD_WEB_DIRECT_URL = 'http://127.0.0.1:3100';

/** prod 픽스처 프론트 서버의 REVALIDATE_SECRET 값(더미). */
export const REVALIDATE_DUMMY_FIXTURE = 'e2e-dummy-revalidate-0123456789abcdef';

export const REVALIDATE_PATH = '/internal/revalidate';
export const REVALIDATE_HEADER = 'x-revalidate-secret';
