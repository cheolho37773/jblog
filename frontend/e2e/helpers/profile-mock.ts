import type { Page, Route } from '@playwright/test';

// M4-08b: 관리자 프로필 API 흉내. 기술스택 흉내(tech-stacks-mock.ts)와 같은 방식이다.
// 프로필 화면 E2E·axe·시각 회귀는 테스트마다 page.route로 이 흉내를 붙여 병렬 테스트가 서로 영향을 주지 않게 한다.
// 상태(프로필)는 호출 한 번(mockProfileApi)마다 따로 가지며 다른 페이지·테스트와 공유하지 않는다.
// 이미지·PDF 올리기(POST /api/admin/media)는 가로채지 않는다. 픽스처 서버가 받는다(파일 이름에 `too-large`면 413, `invalid`면 400).

export type MockSocialType = 'github' | 'linkedin' | 'x' | 'youtube' | 'website';

export interface MockProfile {
  name: string;
  title: string;
  headline: string;
  intro: string;
  bio: string;
  email: string;
  avatarUrl: string | null;
  resumeUrl: string | null;
  socialLinks: Array<{ type: MockSocialType; url: string }>;
  updatedAt: string;
}

export interface ProfileCall {
  method: string;
  path: string;
  body: Record<string, unknown> | undefined;
  headers: Record<string, string>;
}

export interface MockReply {
  status: number;
  body?: unknown;
  /** 응답을 이만큼(ms) 늦춘다. 요청 중 상태를 볼 때 쓴다. */
  delayMs?: number;
}

/** 값을 돌려주면 그 응답을 쓰고, undefined면 기본 흉내(저장하고 정상 응답)를 쓴다. */
export type ProfileResponder = (call: ProfileCall) => MockReply | undefined;

export interface ProfileApiMock {
  calls: ProfileCall[];
  /** 지금 서버 쪽 프로필(복사본). 없으면 null. */
  profile(): MockProfile | null;
  /** 서버 쪽 프로필을 바로 바꾼다(다른 창에서 바뀐 것처럼). */
  replaceProfile(next: MockProfile | null): void;
  /** 변경 요청(PUT)만 모은다. */
  saves(): ProfileCall[];
}

export const PROFILE_API = '/api/admin/profile';
const PATTERN = `**${PROFILE_API}**`;
const PROFILE_NOT_FOUND = 'PROFILE_NOT_FOUND';
const SAVED_AT = '2026-12-26T09:00:00.000Z';

/** 새 프로필 값(예시 도메인·가짜 이름만 쓴다). */
export const makeProfile = (extra: Partial<MockProfile> = {}): MockProfile => ({
  name: 'Example Kim',
  title: 'Backend Developer',
  headline: '안녕하세요, **Example Kim**입니다.\n백엔드를 만듭니다.',
  intro: 'Home과 About에 보이는 소개문입니다.',
  bio: 'About 본문에 보이는 Bio입니다.\n두 번째 줄입니다.',
  email: 'dev@example.com',
  avatarUrl: null,
  resumeUrl: null,
  socialLinks: [],
  updatedAt: SAVED_AT,
  ...extra,
});

// 아바타는 외부로 요청하지 않는 고정 이미지(1x1 PNG data URL이 아니라 같은 출처 이미지)를 쓴다. 픽스처 서버가 서빙하는 커버 이미지.
export const FIXED_AVATAR_URL = '/uploads/fixtures/cover-indigo.png';

/**
 * 시각 회귀·axe·가로 넘침용 고정 프로필: 아바타 있음, 이력서 있음, 소셜 링크 3개, 여러 줄 헤드라인.
 * 아바타 이미지는 다 그려진 뒤에 찍는다(화면 열기 도구가 기다린다).
 */
export const FIXED_PROFILE: Readonly<MockProfile> = makeProfile({
  avatarUrl: FIXED_AVATAR_URL,
  resumeUrl: 'https://example.com/resume.pdf',
  headline: '안녕하세요,\n**고정된 값**으로 만든\n프로필 화면입니다.',
  socialLinks: [
    { type: 'github', url: 'https://github.com/example' },
    { type: 'linkedin', url: 'https://www.linkedin.com/in/example' },
    { type: 'website', url: 'https://example.com' },
  ],
});

function readBody(route: Route): Record<string, unknown> | undefined {
  const raw = route.request().postData();
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : undefined;
}

function applyDefault(
  profile: MockProfile | null,
  call: ProfileCall,
): { next: MockProfile | null; reply: MockReply } {
  if (call.method === 'GET') {
    return profile
      ? { next: profile, reply: { status: 200, body: profile } }
      : { next: profile, reply: { status: 404, body: errorBody(404, PROFILE_NOT_FOUND) } };
  }
  const saved = { ...(call.body as Omit<MockProfile, 'updatedAt'>), updatedAt: SAVED_AT };
  return { next: saved, reply: { status: 200, body: saved } };
}

/** 이 페이지에서 /api/admin/profile 요청을 가로채 가짜 서버로 답한다. 페이지를 열기 전에 부른다. */
export async function mockProfileApi(
  page: Page,
  initial: Readonly<MockProfile> | null,
  responder: ProfileResponder = () => undefined,
): Promise<ProfileApiMock> {
  let profile: MockProfile | null = initial ? { ...initial } : null;
  const calls: ProfileCall[] = [];
  await page.route(PATTERN, async (route) => {
    const request = route.request();
    const call: ProfileCall = {
      method: request.method(),
      path: new URL(request.url()).pathname,
      body: readBody(route),
      headers: request.headers(),
    };
    calls.push(call);
    const custom = responder(call);
    const { next, reply } = custom ? { next: profile, reply: custom } : applyDefault(profile, call);
    profile = next;
    if (reply.delayMs) await new Promise((resolve) => setTimeout(resolve, reply.delayMs));
    await route.fulfill({
      status: reply.status,
      contentType: 'application/json',
      body: reply.body === undefined ? undefined : JSON.stringify(reply.body),
    });
  });
  return {
    calls,
    profile: () => (profile ? { ...profile, socialLinks: [...profile.socialLinks] } : null),
    replaceProfile: (next) => {
      profile = next ? { ...next } : null;
    },
    saves: () => calls.filter((call) => call.method === 'PUT'),
  };
}

export const errorBody = (status: number, code: string) => ({
  statusCode: status,
  code,
  message: code,
  path: PROFILE_API,
  timestamp: '1970-01-01T00:00:00.000Z',
});
