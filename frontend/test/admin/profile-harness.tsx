// M4-08b 관리자 프로필 화면(ProfileManager) 컴포넌트 테스트 도구.
// - 상태를 가진 가짜 프로필 API(FakeProfileServer)와 미디어 API(FakeMediaApi)를 한 fetch 모의에 함께 건다.
// - 화면 요소를 찾는 이름(필드 이름·문구)을 한곳에 모았다. 문구는 지시서 규약이 정한 글자 그대로다.
// vi.mock(next/navigation)은 각 spec 파일에 둔다(호이스팅은 파일 단위). 여기서는 모의에 쓸 구현만 내보낸다.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComponentType } from 'react';
import { expect } from 'vitest';
import { errorResponse, jsonResponse, type HttpMock, type RecordedCall } from './browser-mocks';
import { FakeMediaApi, type MediaDtoT } from './post-editor-harness';

export const PROFILE_PATH = '/api/admin/profile';
export const MEDIA_PATH = '/api/admin/media';

export const TEXT = {
  loading: '프로필을 불러오고 있습니다…',
  loadFailed: '프로필을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
  notFound: '아직 프로필이 없습니다. 저장하면 공개 화면에 표시됩니다.',
  headlineHelp: '**글자**처럼 별표 두 개로 감싸면 강조됩니다. 줄바꿈도 그대로 보입니다.',
  introHelp: 'Home과 About의 Hero, Footer 소개에 보입니다.',
  bioHelp: 'About 본문과 글 하단 작성자 소개에 보입니다.',
  avatarEmpty: '이미지를 넣지 않으면 이름 첫 글자가 보입니다.',
  resumeHelp:
    '10MB 이하 PDF를 올리거나 외부 주소를 입력하세요. 비우면 공개 화면에 이력서 링크가 보이지 않습니다.',
  unchanged: '바뀐 내용이 없습니다.',
  saved: '프로필을 저장했습니다.',
  saveBadRequest: '입력한 내용을 확인해 주세요.',
  saveFailed: '저장하지 못했습니다. 잠시 후 다시 시도해 주세요.',
  pdfUploaded: 'PDF를 올렸습니다. 저장해야 공개 화면에 반영됩니다.',
  pdfType: 'PDF 파일만 올릴 수 있습니다.',
  pdfSize: '10MB 이하 PDF만 올릴 수 있습니다.',
  pdfFailed: 'PDF를 올리지 못했습니다. 다시 시도해 주세요.',
  socialLimit: '소셜 링크는 10개까지 넣을 수 있습니다.',
  name: '이름은 1~50자로 입력해 주세요.',
  title: '직함은 1~100자로 입력해 주세요.',
  headline: '헤드라인은 1~200자로 입력해 주세요.',
  intro: '소개문은 1~1000자로 입력해 주세요.',
  bio: 'Bio는 1~5000자로 입력해 주세요.',
  email: '이메일 주소를 확인해 주세요.',
  media: 'http(s) 주소나 업로드한 파일 주소를 입력해 주세요.',
  link: 'http(s) 주소를 입력해 주세요.',
} as const;

export type SocialType = 'github' | 'linkedin' | 'x' | 'youtube' | 'website';
export type AdminProfile = {
  name: string;
  title: string;
  headline: string;
  intro: string;
  bio: string;
  email: string;
  avatarUrl: string | null;
  resumeUrl: string | null;
  socialLinks: Array<{ type: SocialType; url: string }>;
  updatedAt: string;
};

export function makeProfile(extra: Partial<AdminProfile> = {}): AdminProfile {
  return {
    name: 'Example Kim',
    title: 'Backend Developer',
    headline: '**Example** headline',
    intro: '소개문입니다.',
    bio: 'Bio입니다.',
    email: 'dev@example.com',
    avatarUrl: null,
    resumeUrl: null,
    socialLinks: [],
    updatedAt: '2026-12-26T00:00:00.000Z',
    ...extra,
  };
}

export const LINKS = [
  { type: 'github', url: 'https://github.com/example' },
  { type: 'linkedin', url: 'https://linkedin.com/in/example' },
  { type: 'website', url: 'https://example.com' },
] as const satisfies ReadonlyArray<{ type: SocialType; url: string }>;

type Reply = (call: RecordedCall) => Response | Promise<Response>;

/** GET·PUT /api/admin/profile 가짜. profile이 null이면 GET은 404 PROFILE_NOT_FOUND. PUT은 받은 본문으로 바꾸고 그대로 돌려준다. */
export class FakeProfileServer {
  profile: AdminProfile | null;
  onGet: Reply | undefined;
  onPut: Reply | undefined;

  constructor(profile: AdminProfile | null) {
    this.profile = profile;
  }

  handle(call: RecordedCall): Response | Promise<Response> {
    if (call.method === 'GET') return this.onGet ? this.onGet(call) : this.get();
    if (call.method === 'PUT') return this.onPut ? this.onPut(call) : this.put(call);
    return errorResponse(405, 'METHOD_NOT_ALLOWED');
  }

  private get(): Response {
    return this.profile ? jsonResponse(200, this.profile) : errorResponse(404, 'PROFILE_NOT_FOUND');
  }

  private put(call: RecordedCall): Response {
    this.profile = {
      ...(JSON.parse(call.body ?? '{}') as Omit<AdminProfile, 'updatedAt'>),
      updatedAt: '2026-12-26T01:00:00.000Z',
    };
    return jsonResponse(200, this.profile);
  }
}

export function installProfileApis(
  http: HttpMock,
  server: FakeProfileServer,
  media: FakeMediaApi,
): void {
  http.respondWith((call) => {
    const path = call.path.split('?')[0];
    if (path === PROFILE_PATH) return server.handle(call);
    if (path === MEDIA_PATH) return media.handle(call);
    return errorResponse(500, 'UNPLANNED');
  });
}

/** 문서(PDF) 업로드 성공 응답. 가짜 미디어 API는 이미지 모양만 만들므로 이 응답을 once('POST')로 넣는다. */
export function documentResponse(name = 'resume.pdf'): Response {
  const dto: MediaDtoT = {
    id: '00000000-0000-4000-8000-0000000005a1',
    kind: 'DOCUMENT',
    mimeType: 'application/pdf',
    originalName: name,
    sizeBytes: 6,
    url: `/uploads/2026/12/${name}`,
    width: null,
    height: null,
    createdAt: '2026-12-26T00:00:00.000Z',
  } as MediaDtoT;
  return jsonResponse(201, dto);
}
export const DOCUMENT_URL = '/uploads/2026/12/resume.pdf';

export function newClient(): QueryClient {
  return new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
}

export async function renderManager(client: QueryClient) {
  const path = '../../src/features/admin-profile/components/ProfileManager';
  const loaded = (await import(/* @vite-ignore */ path)) as { ProfileManager: ComponentType };
  let view!: ReturnType<typeof render>;
  await act(async () => {
    view = render(
      <QueryClientProvider client={client}>
        <loaded.ProfileManager />
      </QueryClientProvider>,
    );
  });
  return view;
}

/** 폼이 그려질 때까지 기다리며 연다. */
export async function openManager(client: QueryClient) {
  const view = await renderManager(client);
  await screen.findByRole('textbox', { name: '이름' });
  return view;
}

// ───────────────────────── 요소 찾기 ─────────────────────────

export const field = (name: string) => screen.getByRole('textbox', { name }) as HTMLInputElement;
export const saveButton = () =>
  screen.getByRole('button', { name: /^저장( 중…)?$/ }) as HTMLButtonElement;
export const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;
export const isDisabled = (element: HTMLElement) =>
  (element as HTMLButtonElement).disabled || element.getAttribute('aria-disabled') === 'true';
export const group = (name: string) => screen.getByRole('group', { name });
export const socialRows = () =>
  screen
    .queryAllByRole('textbox', { name: /^\d+번째 링크 URL$/ })
    .map((input) => input as HTMLInputElement);
export const fileInput = () => document.querySelector<HTMLInputElement>('input[type="file"]')!;

export const type = (element: HTMLElement, value: string) =>
  fireEvent.change(element, { target: { value } });
export const click = (element: HTMLElement) => fireEvent.click(element);

export const putBody = (call: RecordedCall) =>
  JSON.parse(call.body ?? '{}') as Record<string, unknown>;

/** 입력의 aria-describedby가 가리키는 요소들의 글자. */
export function describedBy(element: HTMLElement): string[] {
  return (element.getAttribute('aria-describedby') ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent?.trim() ?? '');
}

/** 이 입력의 오류 문구(aria-invalid가 참일 때 aria-describedby로 이어진 문구들). */
export const errorTextsOf = (element: HTMLElement): string[] =>
  element.getAttribute('aria-invalid') === 'true' ? describedBy(element) : [];

export const polite = (): string =>
  [...document.querySelectorAll('[aria-live="polite"]')]
    .map((element) => element.textContent ?? '')
    .join(' | ');

export const sleep = (ms: number) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

export function deferredResponse() {
  let resolve: (response: Response) => void = () => {};
  const promise = new Promise<Response>((done) => (resolve = done));
  return { promise, resolve: (response: Response) => act(async () => resolve(response)) };
}

/** 저장 요청이 서버로 나갈 때까지 기다린다. */
export const waitForCalls = (http: HttpMock, method: string, count: number) =>
  waitFor(() => expect(http.callsTo(PROFILE_PATH, method)).toHaveLength(count));

export { within };
