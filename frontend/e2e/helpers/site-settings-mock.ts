import type { Page, Route } from '@playwright/test';

// M4-T3: 관리자 사이트 설정 API 흉내. 공개 화면 테마는 백엔드(전역)에 있으므로, 관리자 화면 E2E·axe·시각 회귀는
// 테스트마다 page.route로 이 흉내를 붙여 병렬 테스트가 서로 영향을 주지 않게 한다(helpers/site-menus-mock.ts와 같은 방식).
// 공개 화면은 서버가 조회해 page.route가 닿지 않는다(공개 화면은 픽스처 서버의 SYSTEM만 쓴다).

export type PublicThemeValue = 'LIGHT' | 'DARK' | 'SYSTEM';

/** M4-05a: Home 포트폴리오 섹션 스위치 셋. 처음에는 모두 꺼짐. */
export interface HomeSectionFlags {
  showHomeProfile: boolean;
  showHomeTechStacks: boolean;
  showHomeProjects: boolean;
}

const HOME_SECTIONS_OFF: HomeSectionFlags = {
  showHomeProfile: false,
  showHomeTechStacks: false,
  showHomeProjects: false,
};
const SETTING_KEYS = [
  'publicTheme',
  'showHomeProfile',
  'showHomeTechStacks',
  'showHomeProjects',
] as const;

export interface SiteSettingsCall {
  method: string;
  /** 쿼리를 뺀 경로(/api/admin/site-settings). */
  path: string;
  body: Record<string, unknown> | undefined;
  headers: Record<string, string>;
}

export interface SiteSettingsReply {
  status: number;
  body?: unknown;
}

/** 값을 돌려주면 그 응답을 쓰고(Promise면 기다린 뒤), undefined면 기본 흉내(값을 바꾸고 정상 응답)를 쓴다. */
export type SiteSettingsResponder = (
  call: SiteSettingsCall,
) => SiteSettingsReply | undefined | Promise<SiteSettingsReply | undefined>;

export interface SiteSettingsApiMock {
  calls: SiteSettingsCall[];
  /** 지금 서버 쪽 값. */
  current(): PublicThemeValue;
  /** M4-05b: 지금 서버 쪽 Home 섹션 값. */
  sections(): HomeSectionFlags;
  /** PATCH만 모은다. */
  changes(): SiteSettingsCall[];
}

export const SITE_SETTINGS_API = '/api/admin/site-settings';
const PATTERN = `**${SITE_SETTINGS_API}**`;

function readBody(route: Route): Record<string, unknown> | undefined {
  const raw = route.request().postData();
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : undefined;
}

export const settingsErrorBody = (status: number, code: string) => ({
  statusCode: status,
  code,
  message: code,
  path: SITE_SETTINGS_API,
  timestamp: '1970-01-01T00:00:00.000Z',
});

/** 이 페이지에서 /api/admin/site-settings** 요청을 가로채 가짜 서버로 답한다. 페이지를 열기 전에 부른다. */
export async function mockSiteSettingsApi(
  page: Page,
  initial: PublicThemeValue = 'SYSTEM',
  responder: SiteSettingsResponder = () => undefined,
): Promise<SiteSettingsApiMock> {
  return mockSiteSettingsApiWith(page, { publicTheme: initial, responder });
}

export interface SiteSettingsMockOptions {
  publicTheme?: PublicThemeValue;
  /** M4-05b: Home 섹션 처음 값. 생략하면 모두 꺼짐. */
  sections?: Partial<HomeSectionFlags>;
  responder?: SiteSettingsResponder;
}

/** mockSiteSettingsApi와 같되 Home 섹션 처음 값도 정할 수 있다. */
export async function mockSiteSettingsApiWith(
  page: Page,
  options: SiteSettingsMockOptions = {},
): Promise<SiteSettingsApiMock> {
  const { responder = () => undefined } = options;
  let publicTheme: PublicThemeValue = options.publicTheme ?? 'SYSTEM';
  let sections: HomeSectionFlags = { ...HOME_SECTIONS_OFF, ...options.sections };
  const calls: SiteSettingsCall[] = [];
  await page.route(PATTERN, async (route) => {
    const request = route.request();
    const call: SiteSettingsCall = {
      method: request.method(),
      path: new URL(request.url()).pathname,
      body: readBody(route),
      headers: request.headers(),
    };
    calls.push(call);
    const custom = await responder(call);
    if (custom) {
      await route.fulfill({
        status: custom.status,
        contentType: 'application/json',
        body: custom.body === undefined ? undefined : JSON.stringify(custom.body),
      });
      return;
    }
    // 실제 계약처럼 PATCH는 보낸 필드만 바꾸고 전체를 돌려준다.
    if (call.method === 'PATCH') {
      const sent = call.body ?? {};
      if (sent.publicTheme !== undefined) publicTheme = sent.publicTheme as PublicThemeValue;
      for (const key of SETTING_KEYS) {
        if (key !== 'publicTheme' && sent[key] !== undefined)
          sections = { ...sections, [key]: sent[key] };
      }
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ publicTheme, ...sections }),
    });
  });
  return {
    calls,
    current: () => publicTheme,
    sections: () => sections,
    changes: () => calls.filter((call) => call.method !== 'GET'),
  };
}
