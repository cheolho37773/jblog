import type { QueryClient } from '@tanstack/react-query';
import { screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  errorResponse,
  installFakeBroadcastChannel,
  installHttpMock,
  mockLocation,
  polyfillDialog,
  type LocationMock,
} from '../../../../test/admin/browser-mocks';
import { FakeMediaApi } from '../../../../test/admin/post-editor-harness';
import {
  click,
  FakeProfileServer,
  field,
  group,
  installProfileApis,
  LINKS,
  makeProfile,
  newClient,
  openManager,
  polite,
  PROFILE_PATH,
  saveButton,
  TEXT,
  type,
  waitForCalls,
} from '../../../../test/admin/profile-harness';

/**
 * M4-U8b ① 선작성: 프로필 화면의 Home 소개 영역 미리보기·이력서 상자·소셜 링크 줄 (지시서 규약 4~6·8~11).
 * - 미리보기는 입력할 때마다 바뀌고 요청을 보내지 않는다. 저장이 실패해도 입력값 그대로, 성공하면 폼 값과 같다.
 * - 이력서 상자: 열 수 있는 주소일 때만. 파일 이름은 주소 경로의 마지막 부분(인코딩을 풀고, 풀 수 없으면 그대로, 경로가 없으면 호스트).
 * - 소셜 링크 줄: 보이는 라벨 "종류"·"주소", 이름은 "N번째 링크 주소". 삭제는 아이콘 버튼(이름 "N번째 링크 삭제").
 * 위치·크기·색은 E2E(admin-profile-layout.spec.ts)가 본다.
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

const picture = () => screen.getByTestId('profile-preview');
const headlineLines = () =>
  [...picture().querySelector('.text-admin-title')!.children].map((line) => line.textContent);
const emphasis = () =>
  [...picture().querySelectorAll('.text-gradient-primary')].map((span) => span.textContent);
const resume = () => group('이력서');

describe('미리보기: 입력하는 대로 바뀐다 (규약 10)', () => {
  it('불러온 값으로 처음부터 그려진다', async () => {
    server.profile = makeProfile({ headline: '**첫** 줄\n둘째 줄', intro: '소개 A\n소개 B' });

    await openManager(client);

    expect(headlineLines()).toEqual(['첫 줄', '둘째 줄']);
    expect(emphasis()).toEqual(['첫']);
    expect(picture()).toHaveTextContent('소개 A');
    expect(picture()).toHaveTextContent('소개 B');
  });

  it('헤드라인·소개문·이름·아바타·이력서를 입력하면 바로 미리보기가 바뀐다', async () => {
    await openManager(client);

    type(field('Hero 헤드라인'), '새 **강조** 헤드라인');
    expect(headlineLines()).toEqual(['새 강조 헤드라인']);
    expect(emphasis()).toEqual(['강조']);
    type(field('소개문'), '새 소개문');
    expect(picture()).toHaveTextContent('새 소개문');
    type(field('이름'), '박민준');
    expect(within(picture()).getByText('박')).toBeInTheDocument();
    type(field('아바타 URL'), 'https://example.com/new.png');
    expect(picture().querySelector('img')?.getAttribute('src')).toContain('example.com/new.png');
    expect(picture()).not.toHaveTextContent('이력서 다운로드');
    type(field('이력서 URL'), 'https://example.com/r.pdf');
    expect(picture()).toHaveTextContent('이력서 다운로드');
    type(field('이력서 URL'), 'javascript:alert(1)');
    expect(picture()).not.toHaveTextContent('이력서 다운로드');
  });

  it('입력만으로는 요청을 하나도 보내지 않는다(저장 전)', async () => {
    await openManager(client);
    const before = http.calls.length;

    type(field('Hero 헤드라인'), '**바뀐** 헤드라인');
    type(field('소개문'), '바뀐 소개문');
    type(field('이름'), '바뀐 이름');
    type(field('아바타 URL'), 'https://example.com/a.png');
    type(field('이력서 URL'), 'https://example.com/r.pdf');
    await new Promise((resolve) => setTimeout(resolve, 30));

    expect(http.calls).toHaveLength(before);
    expect(http.callsTo(PROFILE_PATH, 'PUT')).toEqual([]);
  });

  it('비운 헤드라인·소개문은 안내로 바뀌고 다시 채우면 돌아온다', async () => {
    await openManager(client);

    type(field('Hero 헤드라인'), '');
    type(field('소개문'), '   ');
    expect(picture()).toHaveTextContent('헤드라인을 입력하면 여기에 보입니다.');
    expect(picture()).toHaveTextContent('소개문을 입력하면 여기에 보입니다.');
    type(field('Hero 헤드라인'), '다시 헤드라인');

    expect(picture()).not.toHaveTextContent('헤드라인을 입력하면 여기에 보입니다.');
    expect(headlineLines()).toEqual(['다시 헤드라인']);
  });

  it('앞뒤 공백은 빼고 그린다(저장되는 값과 같게)', async () => {
    await openManager(client);

    type(field('Hero 헤드라인'), '   공백 헤드라인   ');

    expect(headlineLines()).toEqual(['공백 헤드라인']);
  });

  it('저장이 실패해도 미리보기는 입력값 그대로다', async () => {
    server.onPut = () => errorResponse(500, 'INTERNAL_ERROR');
    await openManager(client);
    type(field('Hero 헤드라인'), '**실패해도** 유지');

    click(saveButton());

    await screen.findByRole('alert');
    expect(headlineLines()).toEqual(['실패해도 유지']);
    expect(field('Hero 헤드라인')).toHaveValue('**실패해도** 유지');
  });

  it('저장에 성공하면 폼 값과 같다', async () => {
    await openManager(client);
    type(field('Hero 헤드라인'), '**저장한** 헤드라인\n둘째');
    type(field('소개문'), '저장한 소개문');

    click(saveButton());

    await waitFor(() => expect(polite()).toContain(TEXT.saved));
    expect(headlineLines()).toEqual(['저장한 헤드라인', '둘째']);
    expect(emphasis()).toEqual(['저장한']);
    expect(picture()).toHaveTextContent('저장한 소개문');
    expect(field('Hero 헤드라인')).toHaveValue('**저장한** 헤드라인\n둘째');
  });

  it('저장은 미리보기와 상관없이 전체 PUT 한 번이다(회귀)', async () => {
    await openManager(client);
    type(field('이름'), 'Example Lee');

    click(saveButton());

    await waitForCalls(http, 'PUT', 1);
    expect(http.callsTo(PROFILE_PATH, 'PUT')).toHaveLength(1);
  });
});

describe('미리보기는 동작하지 않는다 (규약 11)', () => {
  it('화면 어디에도 미리보기 안에 포커스를 받을 요소가 없고 inert다', async () => {
    server.profile = makeProfile({
      avatarUrl: 'https://example.com/a.png',
      resumeUrl: 'https://example.com/r.pdf',
    });

    await openManager(client);

    expect(picture()).toHaveAttribute('inert');
    expect(
      picture().querySelectorAll(
        'a, button, input, select, textarea, [tabindex], h1, h2, h3, h4, h5, h6',
      ),
    ).toHaveLength(0);
  });

  it('미리보기의 "프로젝트 보기"·"기술 글 읽기"·"연락하기"는 링크·버튼 이름으로 잡히지 않는다', async () => {
    await openManager(client);

    for (const name of ['프로젝트 보기', '기술 글 읽기', '연락하기', /이력서 다운로드/]) {
      expect(screen.queryByRole('link', { name }), String(name)).toBeNull();
      expect(screen.queryByRole('button', { name }), String(name)).toBeNull();
    }
  });

  it('제목 h1은 "프로필" 하나뿐이다(미리보기 헤드라인은 제목이 아니다)', async () => {
    await openManager(client);

    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  });
});

describe('이력서 상자 (규약 6)', () => {
  it('열 수 있는 외부 주소면 문서 상자에 파일 이름·"외부 주소"·열기·지우기가 있다', async () => {
    server.profile = makeProfile({ resumeUrl: 'https://example.com/files/resume.pdf' });

    await openManager(client);

    expect(within(resume()).getByText('resume.pdf')).toBeInTheDocument();
    expect(within(resume()).getByText('외부 주소')).toBeInTheDocument();
    expect(within(resume()).queryByText('올린 파일')).toBeNull();
    const open = within(resume()).getByRole('link', { name: /^이력서 열기/ });
    expect(open).toHaveAttribute('href', 'https://example.com/files/resume.pdf');
    expect(open).toHaveAttribute('target', '_blank');
    expect(open).toHaveAttribute('rel', 'noopener noreferrer');
    expect(within(resume()).getByRole('button', { name: '이력서 지우기' })).toBeInTheDocument();
  });

  it('/uploads/ 주소면 둘째 줄이 "올린 파일"이다', async () => {
    server.profile = makeProfile({ resumeUrl: '/uploads/2026/12/resume.pdf' });

    await openManager(client);

    expect(within(resume()).getByText('resume.pdf')).toBeInTheDocument();
    expect(within(resume()).getByText('올린 파일')).toBeInTheDocument();
    expect(within(resume()).queryByText('외부 주소')).toBeNull();
  });

  it('외부 주소의 경로 중간에 /uploads/가 있어도 "외부 주소"다', async () => {
    server.profile = makeProfile({ resumeUrl: 'https://example.com/uploads/resume.pdf' });

    await openManager(client);

    expect(within(resume()).getByText('외부 주소')).toBeInTheDocument();
    expect(within(resume()).queryByText('올린 파일')).toBeNull();
  });

  it.each([
    ['인코딩을 푼다(공백)', 'https://example.com/files/My%20Resume.pdf', 'My Resume.pdf'],
    ['인코딩을 푼다(한글)', 'https://example.com/%EC%9D%B4%EB%A0%A5%EC%84%9C.pdf', '이력서.pdf'],
    ['풀 수 없으면 그대로 둔다', 'https://example.com/files/%E0%A4%A.pdf', '%E0%A4%A.pdf'],
    [
      '쿼리·해시는 파일 이름이 아니다',
      'https://example.com/r/final.pdf?download=1#top',
      'final.pdf',
    ],
    ['경로가 없으면 호스트', 'https://drive.example.com', 'drive.example.com'],
    ['경로가 "/"뿐이어도 호스트', 'https://drive.example.com/', 'drive.example.com'],
    ['/uploads/ 경로에서도 마지막 부분', '/uploads/2026/12/%ED%8C%8C%EC%9D%BC.pdf', '파일.pdf'],
  ])('파일 이름: %s', async (_name, resumeUrl, expected) => {
    server.profile = makeProfile({ resumeUrl });

    await openManager(client);

    expect(within(resume()).getByText(expected)).toBeInTheDocument();
  });

  it('입력하면 상자가 바로 바뀌고, 열 수 없는 값이면 상자가 없다(입력칸에서 고친다)', async () => {
    await openManager(client);
    expect(within(resume()).queryByText('외부 주소')).toBeNull();

    type(field('이력서 URL'), 'https://example.com/a/b.pdf');
    expect(within(resume()).getByText('b.pdf')).toBeInTheDocument();
    type(field('이력서 URL'), '  https://example.com/a/c.pdf  ');
    expect(within(resume()).getByText('c.pdf')).toBeInTheDocument();
    type(field('이력서 URL'), 'ftp://example.com/c.pdf');

    expect(within(resume()).queryByText('c.pdf')).toBeNull();
    expect(within(resume()).queryByText('외부 주소')).toBeNull();
    expect(within(resume()).queryByRole('link', { name: /^이력서 열기/ })).toBeNull();
    expect(field('이력서 URL')).toHaveValue('ftp://example.com/c.pdf');
  });

  it('상자의 "이력서 지우기"는 값과 상자를 지우고 포커스를 "PDF 올리기"로 보낸다', async () => {
    server.profile = makeProfile({ resumeUrl: 'https://example.com/files/resume.pdf' });
    await openManager(client);

    click(within(resume()).getByRole('button', { name: '이력서 지우기' }));

    expect(field('이력서 URL')).toHaveValue('');
    expect(within(resume()).queryByText('resume.pdf')).toBeNull();
    await waitFor(() =>
      expect(within(resume()).getByRole('button', { name: 'PDF 올리기' })).toHaveFocus(),
    );
  });

  it('"PDF 올리기" → "이력서 URL" → 안내 순서로 상자 아래에 있다', async () => {
    server.profile = makeProfile({ resumeUrl: 'https://example.com/files/resume.pdf' });
    await openManager(client);

    const upload = within(resume()).getByRole('button', { name: 'PDF 올리기' });
    const input = within(resume()).getByRole('textbox', { name: '이력서 URL' });
    const filename = within(resume()).getByText('resume.pdf');
    expect(
      filename.compareDocumentPosition(upload) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(upload.compareDocumentPosition(input) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(resume()).getByText(TEXT.resumeHelp)).toBeInTheDocument();
  });
});

describe('아바타 카드 (규약 4)', () => {
  it('값이 없으면 점선 원과 안내가, 그릴 수 있는 값이면 그림만 있다', async () => {
    await openManager(client);
    const avatar = group('아바타');
    expect(avatar.querySelector('[class*="border-dashed"]')).not.toBeNull();
    expect(within(avatar).getByText(TEXT.avatarEmpty)).toBeInTheDocument();

    type(field('아바타 URL'), 'https://example.com/a.png');

    expect(avatar.querySelector('[class*="border-dashed"]')).toBeNull();
    expect(within(avatar).getByRole('img', { name: '아바타 미리보기' })).toBeInTheDocument();
    expect(within(avatar).queryByText(TEXT.avatarEmpty)).toBeNull();
  });

  it('그릴 수 없는 주소에서는 그림이 없다(미리보기 영역에서도 이름 첫 글자)', async () => {
    await openManager(client);

    type(field('아바타 URL'), 'javascript:alert(1)');

    expect(within(group('아바타')).queryByRole('img', { name: '아바타 미리보기' })).toBeNull();
    expect(picture().querySelector('img')).toBeNull();
    expect(within(picture()).getByText('E')).toBeInTheDocument();
  });
});

describe('소셜 링크 줄 (규약 5)', () => {
  it('줄마다 보이는 라벨 "종류"·"주소"가 있고 입력 이름은 "N번째 링크 주소"다', async () => {
    server.profile = makeProfile({ socialLinks: [LINKS[0], LINKS[1]] });

    await openManager(client);

    const links = group('소셜 링크');
    for (const label of ['종류', '주소']) {
      const visible = within(links).getAllByText(label);
      expect(visible, label).toHaveLength(2);
      for (const element of visible) expect(element.closest('.sr-only'), label).toBeNull();
    }
    expect(within(links).getByRole('textbox', { name: '1번째 링크 주소' })).toHaveValue(
      LINKS[0].url,
    );
    expect(within(links).getByRole('textbox', { name: '2번째 링크 주소' })).toHaveValue(
      LINKS[1].url,
    );
    expect(within(links).queryByRole('textbox', { name: /링크 URL/ })).toBeNull();
    expect(within(links).getByRole('combobox', { name: '1번째 링크 종류' })).toBeInTheDocument();
  });

  it('삭제는 아이콘 버튼이고 이름은 "N번째 링크 삭제"다', async () => {
    server.profile = makeProfile({ socialLinks: [LINKS[0]] });

    await openManager(client);

    const remove = within(group('소셜 링크')).getByRole('button', { name: '1번째 링크 삭제' });
    expect(remove.querySelector('svg')).not.toBeNull();
    expect(remove.textContent?.trim()).toBe('');
  });

  it('읽는 순서는 종류 → 주소 → 삭제 그대로다', async () => {
    server.profile = makeProfile({ socialLinks: [LINKS[0]] });

    await openManager(client);

    const links = group('소셜 링크');
    const kind = within(links).getByRole('combobox', { name: '1번째 링크 종류' });
    const url = within(links).getByRole('textbox', { name: '1번째 링크 주소' });
    const remove = within(links).getByRole('button', { name: '1번째 링크 삭제' });
    const follows = (a: Element, b: Element) =>
      Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(follows(kind, url)).toBe(true);
    expect(follows(url, remove)).toBe(true);
  });
});
