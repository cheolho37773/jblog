import { describe, expect, it, vi } from 'vitest';

/**
 * FEAT-209 선작성: robots.ts (Next 메타데이터 라우트) 계약. 구현 전이라 sitemap.spec.ts처럼 동적 import 한다.
 */

vi.mock('server-only', () => ({}));

// 사이트 주소는 실행 env에서 읽으므로, 값이 바뀌면 sitemap 주소도 바뀌는지 보려고 모의 값을 가변으로 둔다.
const siteUrlHolder = vi.hoisted(() => ({ value: 'http://site.dummy.invalid:3000' }));
vi.mock('@/lib/env', () => ({
  env: {
    public: {
      get NEXT_PUBLIC_SITE_URL() {
        return siteUrlHolder.value;
      },
    },
  },
}));

const SITEMAP_PATH = '/sitemap.xml';
const ADMIN_PATH = '/admin';

interface RobotsResult {
  rules: { userAgent: string; allow: string; disallow: string };
  sitemap: string;
  host?: string;
}
interface RobotsModule {
  default: () => RobotsResult;
  dynamic?: string;
}

async function loadRobots(): Promise<RobotsModule> {
  const path = './robots';
  return (await import(/* @vite-ignore */ path)) as RobotsModule;
}

describe('robots: 반환값', () => {
  it('모든 크롤러에 전체를 허용하고 /admin 만 막는다', async () => {
    siteUrlHolder.value = 'http://site.dummy.invalid:3000';

    const result = (await loadRobots()).default();

    expect(result.rules).toEqual({ userAgent: '*', allow: '/', disallow: ADMIN_PATH });
  });

  it('sitemap 은 NEXT_PUBLIC_SITE_URL 기준 /sitemap.xml 절대 주소다', async () => {
    siteUrlHolder.value = 'http://site.dummy.invalid:3000';

    const result = (await loadRobots()).default();

    expect(result.sitemap).toBe(`http://site.dummy.invalid:3000${SITEMAP_PATH}`);
  });

  it('사이트 주소가 바뀌면 sitemap 주소가 따라 바뀐다', async () => {
    const robots = (await loadRobots()).default;

    siteUrlHolder.value = 'https://first.dummy.invalid';
    expect(robots().sitemap).toBe(`https://first.dummy.invalid${SITEMAP_PATH}`);

    siteUrlHolder.value = 'https://second.dummy.invalid';
    expect(robots().sitemap).toBe(`https://second.dummy.invalid${SITEMAP_PATH}`);
  });

  it('사이트 주소 끝에 슬래시가 있어도 // 가 생기지 않는다', async () => {
    siteUrlHolder.value = 'https://slash.dummy.invalid/';

    const result = (await loadRobots()).default();

    expect(result.sitemap).toBe(`https://slash.dummy.invalid${SITEMAP_PATH}`);
  });

  it('host 는 넣지 않는다', async () => {
    siteUrlHolder.value = 'http://site.dummy.invalid:3000';

    const result = (await loadRobots()).default();

    expect(result).not.toHaveProperty('host');
  });
});

describe('robots: 렌더링 방식', () => {
  it("dynamic 은 'force-dynamic' 이다 (사이트 주소를 빌드가 아닌 실행 env에서 읽는다)", async () => {
    expect((await loadRobots()).dynamic).toBe('force-dynamic');
  });
});
