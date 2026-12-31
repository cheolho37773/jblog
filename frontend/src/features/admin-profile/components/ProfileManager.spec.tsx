import type { QueryClient } from '@tanstack/react-query';
import { screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  errorResponse,
  hasCsrfHeader,
  installFakeBroadcastChannel,
  installHttpMock,
  jsonResponse,
  mockLocation,
  pendingForever,
  polyfillDialog,
  type LocationMock,
} from '../../../../test/admin/browser-mocks';
import { FakeMediaApi } from '../../../../test/admin/post-editor-harness';
import {
  button,
  click,
  deferredResponse,
  describedBy,
  errorTextsOf,
  field,
  FakeProfileServer,
  installProfileApis,
  isDisabled,
  LINKS,
  makeProfile,
  newClient,
  openManager,
  polite,
  PROFILE_PATH,
  putBody,
  renderManager,
  saveButton,
  TEXT,
  type,
  waitForCalls,
} from '../../../../test/admin/profile-harness';

/**
 * M4-08b ① 선작성: 관리자 프로필 화면 ProfileManager — 불러오기·폼 구조·검사·저장 (지시서 동작 규약 1~9·15·16).
 * - GET·PUT /api/admin/profile. 로딩·실패 때는 폼을 그리지 않는다(빈 폼 저장으로 덮어쓰기 방지).
 * - 404 PROFILE_NOT_FOUND는 오류가 아니라 빈 폼 + 안내다.
 * - 저장은 항상 전체 PUT. 검사 실패는 요청하지 않고 오류·첫 오류 필드 포커스. 바뀐 것이 없으면 요청하지 않는다.
 * 클릭·입력은 fireEvent로 한다. 아바타·이력서·소셜 링크·수명 주기는 같은 폴더의 ProfileManager.*.spec.tsx가 본다.
 */

const http = installHttpMock();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/admin/profile',
  useSearchParams: () => new URLSearchParams(),
  redirect: vi.fn(),
}));

let server: FakeProfileServer;
let client: QueryClient;
let location: LocationMock;

beforeEach(() => {
  vi.resetModules();
  http.reset();
  installFakeBroadcastChannel();
  Reflect.deleteProperty(navigator, 'locks');
  polyfillDialog();
  location = mockLocation('/admin/profile');
  server = new FakeProfileServer(makeProfile());
  installProfileApis(http, server, new FakeMediaApi());
  client = newClient();
});

afterEach(() => {
  location.restore();
  client.clear();
});

const putCalls = () => http.callsTo(PROFILE_PATH, 'PUT');
const redirectedToLogin = () => location.visits.some((visit) => visit.startsWith('/admin/login'));
const formIsAbsent = () => {
  expect(screen.queryByRole('textbox', { name: '이름' })).toBeNull();
  expect(screen.queryByRole('textbox', { name: 'Bio' })).toBeNull();
  expect(screen.queryByRole('button', { name: /^저장/ })).toBeNull();
};

describe('화면 구조 (규약 1·5)', () => {
  it('h1 "프로필"과 한 페이지 폼이 있고 대화상자가 아니다', async () => {
    await openManager(client);

    expect(screen.getByRole('heading', { level: 1, name: '프로필' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getAllByRole('button', { name: '저장' })).toHaveLength(1);
  });

  it('GET /api/admin/profile을 쿠키와 함께 한 번 부른다', async () => {
    await openManager(client);

    const calls = http.callsTo(PROFILE_PATH, 'GET');
    expect(calls).toHaveLength(1);
    expect(calls[0]!.credentials).toBe('include');
  });

  it('필드 순서(M4-U8b 규약 3): 아바타 URL·이름·직함·이메일·Hero 헤드라인·소개문·Bio·이력서 URL', async () => {
    await openManager(client);

    expect(screen.getAllByRole('textbox')).toEqual(
      ['아바타 URL', '이름', '직함', '이메일', 'Hero 헤드라인', '소개문', 'Bio', '이력서 URL'].map(
        (name) => field(name),
      ),
    );
  });

  it('제목 줄(규약 1): h1 "프로필"과 안내 문구, 같은 줄의 "저장"은 type=submit이다', async () => {
    await openManager(client);

    expect(screen.getByRole('heading', { level: 1, name: '프로필' })).toBeInTheDocument();
    expect(
      screen.getByText('입력하는 동안 Home 소개 영역의 모습을 미리 볼 수 있습니다.'),
    ).toBeInTheDocument();
    expect(saveButton()).toHaveAttribute('type', 'submit');
    expect(saveButton().closest('form')).not.toBeNull();
  });

  it('카드 제목 h2(규약 3): 아바타·기본 정보·소개·소셜 링크·이력서, 그리고 미리보기 영역 이름', async () => {
    await openManager(client);

    for (const name of ['아바타', '기본 정보', '소개', '소셜 링크', '이력서']) {
      expect(screen.getByRole('heading', { level: 2, name }), name).toBeInTheDocument();
    }
    expect(
      screen.getByRole('heading', { level: 2, name: 'Home 소개 영역 미리보기' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Home 소개 영역 미리보기' })).toBeInTheDocument();
    expect(screen.getByRole('complementary', { name: '미리보기와 이력서' })).toBeInTheDocument();
  });

  it('오른쪽 열(complementary)에는 미리보기와 이력서 카드가 있고 왼쪽 카드는 없다', async () => {
    await openManager(client);

    const aside = screen.getByRole('complementary', { name: '미리보기와 이력서' });
    expect(within(aside).getByTestId('profile-preview')).toBeInTheDocument();
    expect(within(aside).getByRole('group', { name: '이력서' })).toBeInTheDocument();
    expect(within(aside).queryByRole('group', { name: '아바타' })).toBeNull();
    expect(within(aside).queryByRole('group', { name: '소셜 링크' })).toBeNull();
    expect(within(aside).queryByRole('textbox', { name: '이름' })).toBeNull();
  });

  it('범례는 스크린리더만 읽는다(카드 제목이 같은 이름): group 이름은 그대로다', async () => {
    await openManager(client);

    for (const name of ['아바타', '이력서', '소셜 링크']) {
      const legend = within(screen.getByRole('group', { name })).getByText(name, {
        selector: 'legend',
      });
      expect(legend, name).toHaveClass('sr-only');
    }
  });

  it('불러오는 중·실패 화면에는 h1만 있고 "저장"은 없다(규약 1)', async () => {
    server.onGet = () => errorResponse(500, 'INTERNAL_ERROR');

    await renderManager(client);

    await screen.findByRole('alert');
    expect(screen.getByRole('heading', { level: 1, name: '프로필' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^저장/ })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Home 소개 영역 미리보기' })).toBeNull();
  });

  it('헤드라인·소개문·Bio는 textarea, 이름·직함·이메일은 input이다', async () => {
    await openManager(client);

    expect(field('Hero 헤드라인').tagName).toBe('TEXTAREA');
    expect(field('소개문').tagName).toBe('TEXTAREA');
    expect(field('Bio').tagName).toBe('TEXTAREA');
    expect(field('이름').tagName).toBe('INPUT');
    expect(field('직함').tagName).toBe('INPUT');
    expect(field('이메일').tagName).toBe('INPUT');
  });

  it('불러온 값으로 모든 필드를 채운다', async () => {
    server.profile = makeProfile({
      avatarUrl: 'https://example.com/avatar.png',
      resumeUrl: '/uploads/2026/12/resume.pdf',
      socialLinks: [...LINKS],
    });

    await openManager(client);

    expect(field('이름')).toHaveValue('Example Kim');
    expect(field('직함')).toHaveValue('Backend Developer');
    expect(field('Hero 헤드라인')).toHaveValue('**Example** headline');
    expect(field('소개문')).toHaveValue('소개문입니다.');
    expect(field('Bio')).toHaveValue('Bio입니다.');
    expect(field('이메일')).toHaveValue('dev@example.com');
    expect(field('아바타 URL')).toHaveValue('https://example.com/avatar.png');
    expect(field('이력서 URL')).toHaveValue('/uploads/2026/12/resume.pdf');
    expect(screen.getByRole('textbox', { name: '3번째 링크 주소' })).toHaveValue(
      'https://example.com',
    );
  });

  it('프로필이 있으면 "아직 프로필이 없습니다" 안내가 없다', async () => {
    await openManager(client);

    expect(screen.queryByText(TEXT.notFound)).toBeNull();
  });
});

describe('도움말 (규약 6)', () => {
  it.each([
    ['Hero 헤드라인', TEXT.headlineHelp],
    ['소개문', TEXT.introHelp],
    ['Bio', TEXT.bioHelp],
  ])('"%s"의 도움말이 글자 그대로 보이고 aria-describedby로 이어진다', async (name, help) => {
    await openManager(client);

    expect(screen.getByText(help)).toBeInTheDocument();
    expect(describedBy(field(name))).toContain(help);
  });

  it('헤드라인 도움말의 별표는 화면에 글자로 보인다', async () => {
    await openManager(client);

    expect(screen.getByText(TEXT.headlineHelp).textContent).toContain('**글자**');
  });
});

describe('불러오기 상태 (규약 2·3)', () => {
  it('불러오는 동안 role="status"로 안내하고 폼과 저장 버튼을 그리지 않는다', async () => {
    server.onGet = () => pendingForever();

    await renderManager(client);

    expect(await screen.findByRole('status')).toHaveTextContent(TEXT.loading);
    formIsAbsent();
    // M4-U8b 규약 1: 불러오는 중에도 h1만 있고 "저장"·미리보기는 없다.
    expect(screen.getByRole('heading', { level: 1, name: '프로필' })).toBeInTheDocument();
    expect(screen.queryByTestId('profile-preview')).toBeNull();
  });

  it('불러오기가 실패하면 role="alert"로 알리고 폼을 그리지 않아 빈 폼 저장으로 덮어쓸 수 없다', async () => {
    server.onGet = () => errorResponse(500, 'INTERNAL_ERROR');

    await renderManager(client);

    expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.loadFailed);
    formIsAbsent();
    expect(putCalls()).toEqual([]);
  });

  it('다른 404(PROFILE_NOT_FOUND가 아님)도 실패다: 폼 없이 알린다', async () => {
    server.onGet = () => errorResponse(404, 'NOT_FOUND');

    await renderManager(client);

    expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.loadFailed);
    formIsAbsent();
  });

  it('401이면 로그인으로 보내는 중이므로 실패를 안내하지 않고 폼도 없다', async () => {
    server.onGet = () => errorResponse(401, 'UNAUTHORIZED');

    await renderManager(client);

    await waitFor(() => expect(redirectedToLogin()).toBe(true));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText(TEXT.loadFailed)).toBeNull();
    formIsAbsent();
  });

  it('404 PROFILE_NOT_FOUND는 오류가 아니다: 재시도 없이 빈 폼과 안내를 보인다', async () => {
    server.profile = null;

    await openManager(client);

    expect(screen.getByText(TEXT.notFound)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    for (const name of [
      '이름',
      '직함',
      'Hero 헤드라인',
      '소개문',
      'Bio',
      '이메일',
      '아바타 URL',
      '이력서 URL',
    ]) {
      expect(field(name), name).toHaveValue('');
    }
    expect(screen.getByRole('button', { name: '저장' })).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(http.callsTo(PROFILE_PATH, 'GET')).toHaveLength(1);
  });

  it('처음 입력: 빈 폼을 채워 저장하면 PUT이 나가고 안내가 사라진다', async () => {
    server.profile = null;
    await openManager(client);

    type(field('이름'), 'Example Park');
    type(field('직함'), 'Platform Engineer');
    type(field('Hero 헤드라인'), '**안녕**하세요\n반갑습니다');
    type(field('소개문'), '소개문 새 값');
    type(field('Bio'), 'Bio 새 값');
    type(field('이메일'), 'new@example.com');
    click(saveButton());

    await waitForCalls(http, 'PUT', 1);
    expect(putBody(putCalls()[0]!)).toEqual({
      name: 'Example Park',
      title: 'Platform Engineer',
      headline: '**안녕**하세요\n반갑습니다',
      intro: '소개문 새 값',
      bio: 'Bio 새 값',
      email: 'new@example.com',
      avatarUrl: null,
      resumeUrl: null,
      socialLinks: [],
    });
    await waitFor(() => expect(polite()).toContain(TEXT.saved));
    expect(screen.queryByText(TEXT.notFound)).toBeNull();
  });
});

describe('글자 검사 (규약 7·9)', () => {
  const FIELD_CASES = [
    ['이름', 50, TEXT.name],
    ['직함', 100, TEXT.title],
    ['Hero 헤드라인', 200, TEXT.headline],
    ['소개문', 1000, TEXT.intro],
    ['Bio', 5000, TEXT.bio],
  ] as const;

  it.each(FIELD_CASES)(
    '"%s"를 비우면 요청하지 않고 필드 아래 오류와 aria-invalid로 알린다',
    async (name, _max, message) => {
      await openManager(client);

      type(field(name), '   ');
      click(saveButton());

      await waitFor(() => expect(field(name)).toHaveAttribute('aria-invalid', 'true'));
      expect(screen.getByText(message)).toBeInTheDocument();
      expect(errorTextsOf(field(name))).toContain(message);
      expect(putCalls()).toEqual([]);
    },
  );

  it.each(FIELD_CASES)(
    '"%s"는 최대 길이까지 통과하고 한 자 넘으면 오류다',
    async (name, max, message) => {
      await openManager(client);

      // 긴 글은 한 번에 넣는다(한 글자씩 타이핑하지 않는다).
      type(field(name), '가'.repeat(max + 1));
      click(saveButton());
      await waitFor(() => expect(field(name)).toHaveAttribute('aria-invalid', 'true'));
      expect(screen.getByText(message)).toBeInTheDocument();
      expect(putCalls()).toEqual([]);

      type(field(name), '가'.repeat(max));
      click(saveButton());
      await waitForCalls(http, 'PUT', 1);
      expect(putBody(putCalls()[0]!)[fieldKey(name)]).toBe('가'.repeat(max));
    },
  );

  it('서로게이트 쌍(이모지)은 1자로 센다: 이름에 이모지 50개는 통과한다', async () => {
    await openManager(client);

    type(field('이름'), '😀'.repeat(50));
    click(saveButton());

    await waitForCalls(http, 'PUT', 1);
    expect(putBody(putCalls()[0]!).name).toBe('😀'.repeat(50));
  });

  it('앞뒤 공백을 뺀 값으로 전송한다', async () => {
    await openManager(client);

    type(field('이름'), '  Example Lee  ');
    type(field('Bio'), '\n 앞뒤 공백 Bio \n');
    click(saveButton());

    await waitForCalls(http, 'PUT', 1);
    expect(putBody(putCalls()[0]!)).toMatchObject({ name: 'Example Lee', bio: '앞뒤 공백 Bio' });
  });

  it.each(['plain', 'a@b', 'a b@example.com', '@example.com', ''])(
    '이메일 "%s"는 오류다',
    async (email) => {
      await openManager(client);

      type(field('이메일'), email);
      click(saveButton());

      await waitFor(() => expect(field('이메일')).toHaveAttribute('aria-invalid', 'true'));
      expect(screen.getByText(TEXT.email)).toBeInTheDocument();
      expect(errorTextsOf(field('이메일'))).toContain(TEXT.email);
      expect(putCalls()).toEqual([]);
    },
  );

  it('검사에 실패하면 첫 오류 필드(화면 순서)로 포커스를 옮긴다', async () => {
    await openManager(client);

    type(field('이메일'), 'x');
    type(field('직함'), '');
    type(field('Bio'), '');
    click(saveButton());

    await waitFor(() => expect(field('직함')).toHaveFocus());
    expect(field('이메일')).toHaveAttribute('aria-invalid', 'true');
    expect(field('Bio')).toHaveAttribute('aria-invalid', 'true');
  });

  it('첫 오류 필드 순서(규약 7): 아바타 URL → 이름 → 직함 → 이메일 → 헤드라인 → 소개문 → Bio → 소셜 링크 → 이력서 URL', async () => {
    server.profile = makeProfile({ socialLinks: [LINKS[0]] });
    await openManager(client);
    type(field('이력서 URL'), 'ftp://resume');
    type(screen.getByRole('textbox', { name: '1번째 링크 주소' }), '');
    type(field('Bio'), '');
    type(field('소개문'), '');
    type(field('Hero 헤드라인'), '');
    type(field('이메일'), 'x');
    type(field('직함'), '');
    type(field('이름'), '');
    type(field('아바타 URL'), 'ftp://avatar');

    const expected: Array<() => HTMLElement> = [
      () => field('아바타 URL'),
      () => field('이름'),
      () => field('직함'),
      () => field('이메일'),
      () => field('Hero 헤드라인'),
      () => field('소개문'),
      () => field('Bio'),
      () => screen.getByRole('textbox', { name: '1번째 링크 주소' }),
      () => field('이력서 URL'),
    ];
    const fixes: Array<() => void> = [
      () => type(field('아바타 URL'), ''),
      () => type(field('이름'), 'Example Kim'),
      () => type(field('직함'), 'Dev'),
      () => type(field('이메일'), 'dev@example.com'),
      () => type(field('Hero 헤드라인'), '헤드라인'),
      () => type(field('소개문'), '소개'),
      () => type(field('Bio'), 'Bio'),
      () => type(screen.getByRole('textbox', { name: '1번째 링크 주소' }), 'https://example.com'),
      () => undefined,
    ];
    for (const [index, target] of expected.entries()) {
      click(saveButton());
      await waitFor(() => expect(target()).toHaveFocus());
      fixes[index]!();
    }
    expect(putCalls()).toEqual([]);
  });

  it('오류가 없는 필드에는 aria-invalid가 없다', async () => {
    await openManager(client);

    type(field('이름'), '');
    click(saveButton());

    await waitFor(() => expect(field('이름')).toHaveAttribute('aria-invalid', 'true'));
    expect(field('직함')).not.toHaveAttribute('aria-invalid', 'true');
    expect(field('이메일')).not.toHaveAttribute('aria-invalid', 'true');
  });

  it('필드를 고치면 그 필드의 오류만 지운다', async () => {
    await openManager(client);
    type(field('이름'), '');
    type(field('직함'), '');
    click(saveButton());
    await waitFor(() => expect(field('이름')).toHaveAttribute('aria-invalid', 'true'));

    type(field('이름'), '고친 이름');

    expect(field('이름')).not.toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByText(TEXT.name)).toBeNull();
    expect(field('직함')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText(TEXT.title)).toBeInTheDocument();
  });

  it('오류를 고친 뒤 다시 저장하면 요청이 나간다', async () => {
    await openManager(client);
    type(field('이름'), '');
    click(saveButton());
    await waitFor(() => expect(field('이름')).toHaveAttribute('aria-invalid', 'true'));

    type(field('이름'), 'Example Choi');
    click(saveButton());

    await waitForCalls(http, 'PUT', 1);
  });
});

function fieldKey(label: string): string {
  const keys: Record<string, string> = {
    이름: 'name',
    직함: 'title',
    'Hero 헤드라인': 'headline',
    소개문: 'intro',
    Bio: 'bio',
  };
  return keys[label]!;
}

describe('주소 검사 (규약 8·9)', () => {
  it.each([
    ['아바타 URL', 'avatarUrl'],
    ['이력서 URL', 'resumeUrl'],
  ])('"%s"는 비우면 null, http(s)·/uploads/ 경로는 통과한다', async (name, key) => {
    await openManager(client);

    type(field(name), '');
    type(field('이름'), 'Example Kim 2');
    click(saveButton());
    await waitForCalls(http, 'PUT', 1);
    expect(putBody(putCalls()[0]!)[key]).toBeNull();
    // 요청 중에는 저장 버튼이 잠기므로 응답이 끝난 뒤에 다시 누른다.
    await screen.findByRole('button', { name: '저장' });

    for (const [index, value] of ['https://example.com/a', '/uploads/2026/12/a.bin'].entries()) {
      type(field(name), value);
      click(saveButton());
      await waitForCalls(http, 'PUT', index + 2);
      expect(putBody(putCalls()[index + 1]!)[key]).toBe(value);
      await screen.findByRole('button', { name: '저장' });
    }
  });

  it.each([
    ['아바타 URL', 'ftp://example.com/a.png'],
    ['아바타 URL', 'javascript:alert(1)'],
    ['아바타 URL', '/uploads/a b.png'],
    ['이력서 URL', 'example.com/resume.pdf'],
    ['이력서 URL', '/other/resume.pdf'],
    ['이력서 URL', `https://example.com/${'a'.repeat(481)}`],
  ])('"%s"에 잘못된 값(%s)이 있으면 요청하지 않고 오류와 포커스를 보인다', async (name, value) => {
    await openManager(client);

    type(field(name), value);
    click(saveButton());

    await waitFor(() => expect(field(name)).toHaveAttribute('aria-invalid', 'true'));
    expect(screen.getByText(TEXT.media)).toBeInTheDocument();
    expect(errorTextsOf(field(name))).toContain(TEXT.media);
    expect(field(name)).toHaveFocus();
    expect(putCalls()).toEqual([]);
  });

  it('아바타·이력서 오류도 고치면 그 필드의 오류만 지운다', async () => {
    await openManager(client);
    type(field('아바타 URL'), 'ftp://x');
    type(field('이력서 URL'), 'ftp://y');
    click(saveButton());
    await waitFor(() => expect(field('이력서 URL')).toHaveAttribute('aria-invalid', 'true'));

    type(field('아바타 URL'), 'https://example.com/a.png');

    expect(field('아바타 URL')).not.toHaveAttribute('aria-invalid', 'true');
    expect(field('이력서 URL')).toHaveAttribute('aria-invalid', 'true');
  });
});

describe('저장 (규약 15)', () => {
  it('바뀐 필드가 하나여도 전체를 PUT하고 CSRF 헤더·쿠키를 싣는다', async () => {
    server.profile = makeProfile({
      avatarUrl: 'https://example.com/avatar.png',
      resumeUrl: 'https://example.com/resume.pdf',
      socialLinks: [...LINKS],
    });
    await openManager(client);

    type(field('직함'), 'Principal Engineer');
    click(saveButton());

    await waitForCalls(http, 'PUT', 1);
    const [call] = putCalls();
    expect(hasCsrfHeader(call!)).toBe(true);
    expect(call!.credentials).toBe('include');
    expect(putBody(call!)).toEqual({
      name: 'Example Kim',
      title: 'Principal Engineer',
      headline: '**Example** headline',
      intro: '소개문입니다.',
      bio: 'Bio입니다.',
      email: 'dev@example.com',
      avatarUrl: 'https://example.com/avatar.png',
      resumeUrl: 'https://example.com/resume.pdf',
      socialLinks: [...LINKS],
    });
  });

  it('바뀐 것이 없으면 요청 없이 polite "바뀐 내용이 없습니다."를 알린다', async () => {
    await openManager(client);

    click(saveButton());

    await waitFor(() => expect(polite()).toContain(TEXT.unchanged));
    expect(putCalls()).toEqual([]);
  });

  it('앞뒤 공백만 바꿨다면 바뀐 것이 없다', async () => {
    await openManager(client);

    type(field('이름'), ' Example Kim ');
    click(saveButton());

    await waitFor(() => expect(polite()).toContain(TEXT.unchanged));
    expect(putCalls()).toEqual([]);
  });

  it('바꿨다가 원래대로 돌려도 바뀐 것이 없다', async () => {
    await openManager(client);

    type(field('이름'), '임시');
    type(field('이름'), 'Example Kim');
    click(saveButton());

    await waitFor(() => expect(polite()).toContain(TEXT.unchanged));
    expect(putCalls()).toEqual([]);
  });

  it('검사에 실패하면 "바뀐 내용이 없습니다."를 알리지 않는다', async () => {
    await openManager(client);

    type(field('이름'), '');
    click(saveButton());

    await waitFor(() => expect(field('이름')).toHaveAttribute('aria-invalid', 'true'));
    expect(polite()).not.toContain(TEXT.unchanged);
  });

  it('요청 중에는 "저장 중…"으로 잠그고 두 번 눌러도 요청은 1개다, 다른 입력은 막지 않는다', async () => {
    const slow = deferredResponse();
    server.onPut = () => slow.promise;
    await openManager(client);
    type(field('이름'), 'Example Lee');

    click(saveButton());
    await waitForCalls(http, 'PUT', 1);
    click(screen.getByRole('button', { name: '저장 중…' }));
    click(screen.getByRole('button', { name: '저장 중…' }));

    const pending = screen.getByRole('button', { name: '저장 중…' });
    expect(isDisabled(pending)).toBe(true);
    expect(isDisabled(button('PDF 올리기'))).toBe(true);
    expect(field('직함')).not.toBeDisabled();
    expect(field('이름')).not.toBeDisabled();
    expect(putCalls()).toHaveLength(1);

    await slow.resolve(jsonResponse(200, makeProfile({ name: 'Example Lee' })));
    await waitFor(() => expect(screen.getByRole('button', { name: '저장' })).toBeInTheDocument());
    expect(putCalls()).toHaveLength(1);
  });

  it('저장을 시작하면 이전 안내를 지운다', async () => {
    const slow = deferredResponse();
    await openManager(client);
    click(saveButton());
    await waitFor(() => expect(polite()).toContain(TEXT.unchanged));
    server.onPut = () => slow.promise;
    type(field('이름'), 'Example Lee');

    click(saveButton());
    await waitForCalls(http, 'PUT', 1);

    expect(polite()).not.toContain(TEXT.unchanged);
    await slow.resolve(jsonResponse(200, makeProfile({ name: 'Example Lee' })));
  });
});

describe('저장 결과 (규약 16)', () => {
  it('성공하면 polite "프로필을 저장했습니다."를 알리고 응답을 쿼리 캐시에 넣지 않는다', async () => {
    await openManager(client);
    type(field('직함'), 'Staff Engineer');

    click(saveButton());

    await waitFor(() => expect(polite()).toContain(TEXT.saved));
    // 저장 응답은 이 화면의 저장 기준일 뿐 쿼리 캐시에 넣지 않는다(다음에 연 화면이 옛 응답을 첫 조회로 오인하지 않게).
    const cached = client.getQueryCache().findAll({ queryKey: ['admin', 'profile'] });
    expect(cached.map((query) => query.state.data)).not.toContainEqual(
      expect.objectContaining({ title: 'Staff Engineer' }),
    );
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('응답을 저장 기준으로 삼는다: 응답 값이 필드에 보이고, 곧바로 다시 저장하면 바뀐 것이 없다', async () => {
    server.onPut = () =>
      jsonResponse(
        200,
        makeProfile({
          name: 'Example Kim',
          title: '서버가 다듬은 직함',
          updatedAt: '2026-12-26T02:00:00.000Z',
        }),
      );
    await openManager(client);
    type(field('직함'), '내가 쓴 직함');

    click(saveButton());
    await waitFor(() => expect(polite()).toContain(TEXT.saved));

    expect(field('직함')).toHaveValue('서버가 다듬은 직함');
    click(saveButton());
    await waitFor(() => expect(polite()).toContain(TEXT.unchanged));
    expect(putCalls()).toHaveLength(1);
  });

  it('저장하는 동안 고친 필드는 그대로 남고, 고치지 않은 필드만 응답 값으로 맞춘다', async () => {
    const slow = deferredResponse();
    server.onPut = () => slow.promise;
    await openManager(client);
    type(field('이름'), 'Example Lee');
    type(field('직함'), '저장 시작 때 직함');
    click(saveButton());
    await waitForCalls(http, 'PUT', 1);

    type(field('직함'), '저장 중에 고친 직함');
    await slow.resolve(
      jsonResponse(200, makeProfile({ name: '서버 이름', title: '저장 시작 때 직함' })),
    );

    await waitFor(() => expect(polite()).toContain(TEXT.saved));
    expect(field('직함')).toHaveValue('저장 중에 고친 직함');
    expect(field('이름')).toHaveValue('서버 이름');
    // 고친 필드는 저장 기준(응답)과 다르므로 다시 저장하면 그 값이 나간다.
    click(saveButton());
    await waitForCalls(http, 'PUT', 2);
    expect(putBody(putCalls()[1]!)).toMatchObject({
      title: '저장 중에 고친 직함',
      name: '서버 이름',
    });
  });

  it('저장하는 동안 소셜 링크를 고치면 목록 전체가 그대로 남는다', async () => {
    const slow = deferredResponse();
    server.profile = makeProfile({ socialLinks: [LINKS[0]] });
    await openManager(client);
    type(field('이름'), 'Example Lee');
    server.onPut = () => slow.promise;
    click(saveButton());
    await waitForCalls(http, 'PUT', 1);

    click(button('링크 추가'));
    type(screen.getByRole('textbox', { name: '2번째 링크 주소' }), 'https://example.com/new');
    await slow.resolve(
      jsonResponse(200, makeProfile({ name: 'Example Lee', socialLinks: [LINKS[0]] })),
    );

    await waitFor(() => expect(polite()).toContain(TEXT.saved));
    expect(screen.getByRole('textbox', { name: '2번째 링크 주소' })).toHaveValue(
      'https://example.com/new',
    );
    expect(screen.getByRole('textbox', { name: '1번째 링크 주소' })).toHaveValue(LINKS[0].url);
  });

  it('저장하는 동안 소셜 링크를 고치지 않았다면 응답의 목록으로 맞춘다', async () => {
    const slow = deferredResponse();
    server.profile = makeProfile({ socialLinks: [LINKS[0], LINKS[1]] });
    await openManager(client);
    type(field('이름'), 'Example Lee');
    server.onPut = () => slow.promise;
    click(saveButton());
    await waitForCalls(http, 'PUT', 1);

    await slow.resolve(
      jsonResponse(
        200,
        makeProfile({
          name: 'Example Lee',
          socialLinks: [{ type: 'github', url: 'https://github.com/normalized' }],
        }),
      ),
    );

    await waitFor(() => expect(polite()).toContain(TEXT.saved));
    expect(screen.getAllByRole('textbox', { name: /^\d+번째 링크 주소$/ })).toHaveLength(1);
    expect(screen.getByRole('textbox', { name: '1번째 링크 주소' })).toHaveValue(
      'https://github.com/normalized',
    );
  });

  it('400이면 alert "입력한 내용을 확인해 주세요."를 알리고 입력을 유지한다', async () => {
    server.onPut = () => errorResponse(400, 'VALIDATION_FAILED');
    await openManager(client);
    type(field('직함'), '유지될 직함');

    click(saveButton());

    expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.saveBadRequest);
    expect(field('직함')).toHaveValue('유지될 직함');
    expect(screen.getByRole('button', { name: '저장' })).not.toBeDisabled();
  });

  it.each([500, 403, 502])(
    '%i이면 alert "저장하지 못했습니다. 잠시 후 다시 시도해 주세요."를 알리고 입력을 유지한다',
    async (status) => {
      server.onPut = () => errorResponse(status, 'INTERNAL_ERROR');
      await openManager(client);
      type(field('직함'), '유지될 직함');

      click(saveButton());

      expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.saveFailed);
      expect(field('직함')).toHaveValue('유지될 직함');
    },
  );

  it('실패 뒤 다시 저장하면 같은 입력으로 다시 요청한다', async () => {
    server.onPut = () => errorResponse(500, 'INTERNAL_ERROR');
    await openManager(client);
    type(field('직함'), '다시 시도할 직함');
    click(saveButton());
    await screen.findByRole('alert');

    server.onPut = undefined;
    click(saveButton());

    await waitForCalls(http, 'PUT', 2);
    expect(putBody(putCalls()[1]!)).toEqual(putBody(putCalls()[0]!));
    await waitFor(() => expect(polite()).toContain(TEXT.saved));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('401이면 로그인으로 보내는 중이므로 안내하지 않고 입력을 유지한다', async () => {
    server.onPut = () => errorResponse(401, 'UNAUTHORIZED');
    await openManager(client);
    type(field('직함'), '유지될 직함');

    click(saveButton());

    await waitFor(() => expect(redirectedToLogin()).toBe(true));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(polite()).not.toContain(TEXT.saved);
    expect(field('직함')).toHaveValue('유지될 직함');
  });

  it('다음 저장을 시작하면 이전 실패 안내를 지운다', async () => {
    const slow = deferredResponse();
    server.onPut = () => errorResponse(500, 'INTERNAL_ERROR');
    await openManager(client);
    type(field('직함'), '새 직함');
    click(saveButton());
    await screen.findByRole('alert');

    server.onPut = () => slow.promise;
    click(saveButton());
    await waitForCalls(http, 'PUT', 2);

    expect(screen.queryByRole('alert')).toBeNull();
    await slow.resolve(jsonResponse(200, makeProfile({ title: '새 직함' })));
  });

  it('성공 안내가 보인 뒤 실패하면 성공 안내는 사라진다', async () => {
    await openManager(client);
    type(field('직함'), '첫 저장');
    click(saveButton());
    await waitFor(() => expect(polite()).toContain(TEXT.saved));

    server.onPut = () => errorResponse(500, 'INTERNAL_ERROR');
    type(field('직함'), '두 번째 저장');
    click(saveButton());

    await screen.findByRole('alert');
    expect(polite()).not.toContain(TEXT.saved);
  });
});
