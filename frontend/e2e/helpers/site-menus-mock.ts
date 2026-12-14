import type { Page, Route } from '@playwright/test';

// M3-20: 관리자 메뉴 설정 API 흉내. 공개·관리자 메뉴 상태는 백엔드(전역)에 있으므로, 화면 E2E·axe·시각 회귀는
// 테스트마다 page.route로 이 흉내를 붙여 병렬 테스트가 서로 영향을 주지 않게 한다.
// 상태(목록)는 mockSiteMenuApi 호출 한 번마다 따로 가지며, 다른 페이지·테스트와 공유하지 않는다.

export type SiteMenuKey = 'HOME' | 'BLOG' | 'PROJECTS' | 'ABOUT' | 'CONTACT';

export interface MockSiteMenu {
  key: SiteMenuKey;
  isActive: boolean;
}

export interface SiteMenuCall {
  method: string;
  /** 쿼리를 뺀 경로(예: /api/admin/site-menus/BLOG). */
  path: string;
  body: Record<string, unknown> | undefined;
  headers: Record<string, string>;
}

export interface MockReply {
  status: number;
  body?: unknown;
}

/** 값을 돌려주면 그 응답을 쓰고, undefined면 기본 흉내(값을 바꾸고 정상 응답)를 쓴다. */
export type SiteMenuResponder = (call: SiteMenuCall) => MockReply | undefined;

export interface SiteMenuApiMock {
  calls: SiteMenuCall[];
  /** 지금 서버 쪽 목록(복사본). */
  items(): MockSiteMenu[];
  /** PATCH만 모은다. */
  changes(): SiteMenuCall[];
}

export const SITE_MENUS_API = '/api/admin/site-menus';
const PATTERN = `**${SITE_MENUS_API}**`;

/** 시각 회귀·axe·가로 넘침용 고정 목록: Home·Blog·About 켜짐, Projects·Contact 꺼짐. */
export const FIXED_SITE_MENUS: readonly MockSiteMenu[] = [
  { key: 'HOME', isActive: true },
  { key: 'BLOG', isActive: true },
  { key: 'PROJECTS', isActive: false },
  { key: 'ABOUT', isActive: true },
  { key: 'CONTACT', isActive: false },
];

export const ALL_ON_SITE_MENUS: readonly MockSiteMenu[] = FIXED_SITE_MENUS.map((item) => ({
  ...item,
  isActive: true,
}));

function readBody(route: Route): Record<string, unknown> | undefined {
  const raw = route.request().postData();
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : undefined;
}

export const errorBody = (status: number, code: string) => ({
  statusCode: status,
  code,
  message: code,
  path: SITE_MENUS_API,
  timestamp: '1970-01-01T00:00:00.000Z',
});

/** 이 페이지에서 /api/admin/site-menus** 요청을 가로채 가짜 서버로 답한다. 페이지를 열기 전에 부른다. */
export async function mockSiteMenuApi(
  page: Page,
  initial: readonly MockSiteMenu[],
  responder: SiteMenuResponder = () => undefined,
): Promise<SiteMenuApiMock> {
  let items = initial.map((item) => ({ ...item }));
  const calls: SiteMenuCall[] = [];
  await page.route(PATTERN, async (route) => {
    const request = route.request();
    const call: SiteMenuCall = {
      method: request.method(),
      path: new URL(request.url()).pathname,
      body: readBody(route),
      headers: request.headers(),
    };
    calls.push(call);
    const custom = responder(call);
    if (custom) {
      await route.fulfill({
        status: custom.status,
        contentType: 'application/json',
        body: custom.body === undefined ? undefined : JSON.stringify(custom.body),
      });
      return;
    }
    if (call.method === 'GET') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(items),
      });
      return;
    }
    const key = call.path.split('/').at(-1);
    items = items.map((item) =>
      item.key === key ? { ...item, isActive: call.body?.isActive === true } : item,
    );
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(items.find((item) => item.key === key)),
    });
  });
  return {
    calls,
    items: () => items.map((item) => ({ ...item })),
    changes: () => calls.filter((call) => call.method !== 'GET'),
  };
}
