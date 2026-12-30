import type { QueryClient } from '@tanstack/react-query';
import { screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  installFakeBroadcastChannel,
  installHttpMock,
  mockLocation,
  polyfillDialog,
  type LocationMock,
} from '../../../../test/admin/browser-mocks';
import {
  FakeMediaApi,
  installDesktopMatchMedia,
  installNodeFormData,
  setSource,
  sourceInput,
} from '../../../../test/admin/post-editor-harness';
import {
  FakeProjects,
  TEXT,
  alertTexts,
  expectFieldError,
  expectNoFieldError,
  field,
  fillRequired,
  formSnapshot,
  installProjectApis,
  newClient,
  openEditor,
  save,
  saveCalls,
  toggle,
  type,
  waitForCalls,
  type TextFieldName,
} from '../../../../test/admin/projects-harness';

/**
 * M4-10b ① 선작성: 프로젝트 편집 화면의 입력 검사 표시 (지시서 동작 규약 16·17).
 * 값별 경계는 project-form.spec.ts가 본다. 여기서는 요청하지 않음·필드 아래 오류·연결·포커스·지우기를 본다.
 */

const http = installHttpMock();

const nav = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  refresh: vi.fn(),
  prefetch: vi.fn(),
  back: vi.fn(),
  forward: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => nav,
  usePathname: () => '/admin/projects/new',
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({}),
  redirect: vi.fn(),
}));
vi.mock('@/components/markdown-editor/MarkdownSourceInput', async () => {
  const harness = await import('../../../../test/admin/post-editor-harness');
  return {
    MarkdownSourceInput: harness.MockMarkdownSourceInput,
    default: harness.MockMarkdownSourceInput,
  };
});
vi.mock('next/font/google', async () =>
  (await import('../../../../test/admin/post-editor-harness')).nextFontGoogleMock(),
);
vi.mock('@/lib/markdown-editor/render-preview', async () => {
  const { previewNodeOf } = await import('../../../../test/admin/post-editor-harness');
  return {
    renderPreview: async (markdown: string) => ({ ok: true, node: previewNodeOf(markdown) }),
    MAX_PREVIEW_CHARS: 200_000,
  };
});

vi.mock('server-only', () => ({}));
// 고른 기술 줄의 로고 조회(서버 액션). 지정하지 않은 테스트에서는 조회가 실패해 로고 자리가 빈다.
const iconLookup = vi.hoisted(() => vi.fn());
vi.mock('@/lib/tech-icons/tech-icon-actions', () => ({
  searchTechIconsAction: vi.fn(),
  lookupTechIconsAction: (keys: string[]) => iconLookup(keys),
}));

let server: FakeProjects;
let media: FakeMediaApi;
let client: QueryClient;
let location: LocationMock;
let restoreFormData: () => void;

beforeEach(async () => {
  vi.resetModules();
  iconLookup.mockReset();
  http.reset();
  Object.values(nav).forEach((mock) => mock.mockClear());
  installFakeBroadcastChannel();
  Reflect.deleteProperty(navigator, 'locks');
  polyfillDialog();
  installDesktopMatchMedia();
  location = mockLocation('/admin/projects/new');
  restoreFormData = await installNodeFormData();
  server = new FakeProjects();
  media = new FakeMediaApi();
  installProjectApis(http, server, media);
  client = newClient();
});

afterEach(() => {
  restoreFormData();
  location.restore();
  client.clear();
  vi.restoreAllMocks();
});

const TOO_LONG_BODY = '가'.repeat(200_001);

describe('검사 실패 (규약 17)', () => {
  it('빈 새 프로젝트: 요청하지 않고 제목·요약 오류를 보이며 제목에 포커스를 둔다', async () => {
    await openEditor(client, 'new');

    save();

    await waitFor(() => expectFieldError('제목', TEXT.title));
    expectFieldError('한 줄 요약', TEXT.summary);
    expect(field('제목')).toHaveFocus();
    expect(saveCalls(http)).toEqual([]);
  });

  it('모든 필드의 오류가 한꺼번에 그 필드에 이어지고 입력은 그대로다', async () => {
    await openEditor(client, 1);
    type('제목', '가'.repeat(201));
    type('한 줄 요약', '가'.repeat(61));
    type('주소', 'Bad Slug');
    type('썸네일 URL', 'ftp://example.com/a.png');
    type('종료일', '2025-02-28');
    type('역할', '가'.repeat(101));
    type('GitHub 주소', 'git.example.com');
    type('데모 주소', '/uploads/a.png');
    const before = await formSnapshot();

    save();

    const expected: Array<[TextFieldName, string]> = [
      ['제목', TEXT.title],
      ['한 줄 요약', TEXT.summary],
      ['주소', TEXT.slug],
      ['썸네일 URL', TEXT.media],
      ['종료일', TEXT.endedOnBefore],
      ['역할', TEXT.role],
      ['GitHub 주소', TEXT.link],
      ['데모 주소', TEXT.link],
    ];
    await waitFor(() => expectFieldError('제목', TEXT.title));
    for (const [name, message] of expected) expectFieldError(name, message);
    expectNoFieldError('시작일');
    expect(await formSnapshot()).toEqual(before);
    expect(saveCalls(http)).toEqual([]);
  });

  it.each<[string, Partial<Record<TextFieldName, string>>, TextFieldName]>([
    ['요약·데모', { '한 줄 요약': '', '데모 주소': 'x' }, '한 줄 요약'],
    ['주소·썸네일', { 주소: '', '썸네일 URL': 'x' }, '주소'],
    ['썸네일·역할', { '썸네일 URL': '', 역할: '가'.repeat(101) }, '썸네일 URL'],
    ['종료일·GitHub', { 종료일: '2020-01-01', 'GitHub 주소': 'x' }, '종료일'],
  ])('%s 오류면 화면 순서의 첫 필드로 포커스를 옮긴다', async (_name, values, focused) => {
    await openEditor(client, 1);
    for (const [name, value] of Object.entries(values)) type(name as TextFieldName, value);

    save();

    await waitFor(() => expect(field(focused)).toHaveFocus());
    expect(saveCalls(http)).toEqual([]);
  });

  it('본문 오류는 편집기 아래 role="alert"이고, 본문이 첫 오류면 본문에 포커스를 둔다', async () => {
    await openEditor(client, 1);
    await setSource(TOO_LONG_BODY);
    type('역할', '가'.repeat(101));

    save();

    await waitFor(() => expect(alertTexts()).toContain(TEXT.contentMd));
    expect(await sourceInput()).toHaveFocus();
    expect(saveCalls(http)).toEqual([]);
    await setSource('짧은 본문');
    expect(alertTexts()).not.toContain(TEXT.contentMd);
    expectFieldError('역할', TEXT.role);
  });
});

describe('오류 지우기 (규약 17)', () => {
  it('필드를 고치면 그 필드의 오류만 지운다', async () => {
    await openEditor(client, 'new');
    save();
    await waitFor(() => expectFieldError('제목', TEXT.title));

    type('제목', '가');

    expectNoFieldError('제목');
    expectFieldError('한 줄 요약', TEXT.summary);
  });

  it('시작일을 고치면 종료일의 오류도 지운다', async () => {
    await openEditor(client, 1);
    type('종료일', '2025-02-28');
    save();
    await waitFor(() => expectFieldError('종료일', TEXT.endedOnBefore));

    type('시작일', '2025-01-01');

    expectNoFieldError('종료일');
  });

  it('종료일을 고치면 시작일의 오류도 지운다', async () => {
    await openEditor(client, 1);
    // 브라우저 날짜 입력이 받지만 서버는 거르는 100년 미만 연도다.
    type('시작일', '0099-12-31');
    save();
    await waitFor(() => expectFieldError('시작일', TEXT.date));

    type('종료일', '2025-08-01');

    expectNoFieldError('시작일');
  });

  it('공개인데 썸네일이 없으면 썸네일 필드 오류이고, 공개를 끄면 그 오류도 지워져 저장된다', async () => {
    await openEditor(client, 'new');
    fillRequired();
    toggle('공개');
    save();
    await waitFor(() => expectFieldError('썸네일 URL', TEXT.thumbnailRequired));
    expect(field('썸네일 URL')).toHaveFocus();
    expect(saveCalls(http)).toEqual([]);

    toggle('공개');

    expectNoFieldError('썸네일 URL');
    save();
    await waitForCalls(() => saveCalls(http), 1);
  });

  it('공개를 꺼도 썸네일 모양 오류는 남는다', async () => {
    await openEditor(client, 1);
    type('썸네일 URL', 'x');
    save();
    await waitFor(() => expectFieldError('썸네일 URL', TEXT.media));

    toggle('공개');

    expectFieldError('썸네일 URL', TEXT.media);
  });
});

describe('오류를 보이는 동안', () => {
  it('고쳐서 다시 저장하면 오류 없이 저장된다', async () => {
    await openEditor(client, 'new');
    save();
    await waitFor(() => expectFieldError('제목', TEXT.title));

    fillRequired();
    save();

    await waitForCalls(() => saveCalls(http), 1);
    expect(await screen.findByText(TEXT.created)).toBeInTheDocument();
    expectNoFieldError('제목');
    expectNoFieldError('한 줄 요약');
  });
});
