import type { QueryClient } from '@tanstack/react-query';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  errorResponse,
  hasCsrfHeader,
  installFakeBroadcastChannel,
  installHttpMock,
  mockLocation,
  polyfillDialog,
  type LocationMock,
} from '../../../../test/admin/browser-mocks';
import {
  FakeMediaApi,
  imageFile,
  installNodeFormData,
  mediaItem,
} from '../../../../test/admin/post-editor-harness';
import {
  button,
  click,
  deferredResponse,
  DOCUMENT_URL,
  documentResponse,
  FakeProfileServer,
  field,
  fileInput,
  group,
  installProfileApis,
  isDisabled,
  makeProfile,
  MEDIA_PATH,
  newClient,
  openManager,
  polite,
  PROFILE_PATH,
  putBody,
  saveButton,
  TEXT,
  type,
  waitForCalls,
} from '../../../../test/admin/profile-harness';

/**
 * M4-08b ① 선작성: 관리자 프로필 화면 ProfileManager — 아바타·이력서·PDF 올리기 (지시서 동작 규약 10~12).
 * - 아바타: group "아바타", 입력 "아바타 URL", "이미지 선택"(ImagePickerDialog), "아바타 지우기", 미리보기는 규약 8을 통과한 값일 때만.
 * - 이력서: group "이력서", 입력 "이력서 URL", "PDF 올리기", "이력서 지우기", "이력서 열기" 링크.
 * - PDF 올리기: 올리기 전 형식·크기 검사(딱 10MB는 된다), 올리는 중 이력서 칸과 "저장" 잠금, 결과 안내.
 * 이력서 PDF 입력은 화면에 하나뿐인 input[type=file]이다(이미지 선택 창은 열려 있을 때만 자기 input을 그린다).
 * 파일은 Node의 File이다(jsdom File은 multipart 본문이 비어 요청 내용을 볼 수 없다).
 */

const http = installHttpMock();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/admin/profile',
  useSearchParams: () => new URLSearchParams(),
  redirect: vi.fn(),
}));

const TEN_MB = 10 * 1024 * 1024;
const AVATAR_URL = 'https://example.com/avatar.png';

let server: FakeProfileServer;
let media: FakeMediaApi;
let client: QueryClient;
let location: LocationMock;
let restoreFormData: () => void;

beforeEach(async () => {
  vi.resetModules();
  http.reset();
  installFakeBroadcastChannel();
  Reflect.deleteProperty(navigator, 'locks');
  polyfillDialog();
  location = mockLocation('/admin/profile');
  restoreFormData = await installNodeFormData();
  server = new FakeProfileServer(makeProfile());
  media = new FakeMediaApi();
  installProfileApis(http, server, media);
  client = newClient();
});

afterEach(() => {
  restoreFormData();
  location.restore();
  client.clear();
});

const putCalls = () => http.callsTo(PROFILE_PATH, 'PUT');
const uploadCalls = () => http.callsTo(MEDIA_PATH, 'POST');
// 아바타 카드의 88 원형 미리보기. Home 미리보기(profile-preview)의 그림과 섞이지 않게 group "아바타" 안에서만 찾는다.
const preview = () => within(group('아바타')).queryByRole('img', { name: '아바타 미리보기' });
const resumeLink = () => screen.queryByRole('link', { name: /^이력서 열기/ });
const pdf = (name = 'resume.pdf', size?: number) => imageFile(name, 'application/pdf', size);
const chooseFile = (file: File) => fireEvent.change(fileInput(), { target: { files: [file] } });
const redirectedToLogin = () => location.visits.some((visit) => visit.startsWith('/admin/login'));

describe('아바타 (규약 10)', () => {
  it('group "아바타" 안에 입력 "아바타 URL"과 버튼 "이미지 선택"·"아바타 지우기"가 있다', async () => {
    await openManager(client);

    const avatar = group('아바타');
    expect(within(avatar).getByRole('textbox', { name: '아바타 URL' })).toBeInTheDocument();
    expect(within(avatar).getByRole('button', { name: '이미지 선택' })).toBeInTheDocument();
    expect(within(avatar).getByRole('button', { name: '아바타 지우기' })).toBeInTheDocument();
  });

  it('값이 비면 미리보기 없이 "이미지를 넣지 않으면 이름 첫 글자가 보입니다."를 보이고 지우기는 잠겨 있다', async () => {
    await openManager(client);

    expect(preview()).toBeNull();
    expect(screen.getByText(TEXT.avatarEmpty)).toBeInTheDocument();
    expect(isDisabled(button('아바타 지우기'))).toBe(true);
  });

  it('값이 있으면 이미지 이름 "아바타 미리보기"로 그리고 안내 문구는 없다', async () => {
    server.profile = makeProfile({ avatarUrl: AVATAR_URL });

    await openManager(client);

    expect(preview()).toHaveAttribute('src', AVATAR_URL);
    expect(screen.queryByText(TEXT.avatarEmpty)).toBeNull();
    expect(isDisabled(button('아바타 지우기'))).toBe(false);
  });

  it('/uploads/ 경로도 미리보기를 그린다', async () => {
    server.profile = makeProfile({ avatarUrl: '/uploads/2026/12/me.png' });

    await openManager(client);

    expect(preview()).toHaveAttribute('src', '/uploads/2026/12/me.png');
  });

  it('입력 도중의 잘못된 값으로는 이미지를 그리지 않고 화면도 깨지지 않는다', async () => {
    await openManager(client);
    const input = field('아바타 URL');
    const typing = [
      'h',
      'ht',
      'http',
      'http:',
      'http:/',
      'http://',
      'https://',
      'https:// ',
      'javascript:alert(1)',
      'ftp://example.com/a.png',
      '/upload',
      '/uploads/',
      '/uploads/a b.png',
      'https://example.com/a b',
    ];

    for (const value of typing) {
      type(input, value);
      expect(preview(), value).toBeNull();
      expect(screen.getByRole('heading', { level: 1, name: '프로필' })).toBeInTheDocument();
    }
    type(input, AVATAR_URL);
    expect(preview()).toHaveAttribute('src', AVATAR_URL);
    type(input, 'https://');
    expect(preview()).toBeNull();
  });

  it('500자가 넘는 주소는 미리보기를 그리지 않는다', async () => {
    await openManager(client);

    type(field('아바타 URL'), `https://example.com/${'a'.repeat(481)}`);

    expect(preview()).toBeNull();
  });

  it('"아바타 지우기"는 값을 비우고 미리보기를 없애며 안내 문구를 되돌린다', async () => {
    server.profile = makeProfile({ avatarUrl: AVATAR_URL });
    await openManager(client);

    click(button('아바타 지우기'));

    expect(field('아바타 URL')).toHaveValue('');
    expect(preview()).toBeNull();
    expect(screen.getByText(TEXT.avatarEmpty)).toBeInTheDocument();
    expect(isDisabled(button('아바타 지우기'))).toBe(true);
  });

  it('"아바타 지우기" 뒤 포커스는 "이미지 선택"으로 간다 (M4-U7 규약 12)', async () => {
    server.profile = makeProfile({ avatarUrl: AVATAR_URL });
    await openManager(client);

    click(button('아바타 지우기'));

    await waitFor(() => expect(button('이미지 선택')).toHaveFocus());
  });

  it('지운 뒤 저장하면 avatarUrl이 null로 나간다', async () => {
    server.profile = makeProfile({ avatarUrl: AVATAR_URL });
    await openManager(client);

    click(button('아바타 지우기'));
    click(saveButton());

    await waitForCalls(http, 'PUT', 1);
    expect(putBody(putCalls()[0]!).avatarUrl).toBeNull();
  });

  it('"이미지 선택"은 이미지 선택 창을 연다', async () => {
    await openManager(client);

    click(button('이미지 선택'));

    expect(await screen.findByRole('dialog', { name: '이미지 선택' })).toBeInTheDocument();
  });

  it('업로드한 이미지를 고르면 URL이 채워지고 창이 닫히며 미리보기가 그려진다', async () => {
    const item = mediaItem({ originalName: 'my-face.png' });
    media.items = [item];
    await openManager(client);
    click(button('이미지 선택'));
    const dialog = await screen.findByRole('dialog', { name: '이미지 선택' });

    fireEvent.click(within(dialog).getByRole('tab', { name: '업로드한 이미지' }));
    fireEvent.click(await within(dialog).findByRole('button', { name: 'my-face.png' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(field('아바타 URL')).toHaveValue(item.url);
    expect(preview()).toHaveAttribute('src', item.url);
    click(saveButton());
    await waitForCalls(http, 'PUT', 1);
    expect(putBody(putCalls()[0]!).avatarUrl).toBe(item.url);
  });

  it('고르지 않고 닫으면 값은 그대로다', async () => {
    server.profile = makeProfile({ avatarUrl: AVATAR_URL });
    await openManager(client);
    click(button('이미지 선택'));
    const dialog = await screen.findByRole('dialog', { name: '이미지 선택' });

    fireEvent.click(within(dialog).getByRole('button', { name: '닫기' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(field('아바타 URL')).toHaveValue(AVATAR_URL);
  });
});

describe('이력서 (규약 11)', () => {
  it('group "이력서" 안에 입력·버튼·도움말이 있다', async () => {
    await openManager(client);

    const resume = group('이력서');
    expect(within(resume).getByRole('textbox', { name: '이력서 URL' })).toBeInTheDocument();
    expect(within(resume).getByRole('button', { name: 'PDF 올리기' })).toBeInTheDocument();
    expect(within(resume).getByText(TEXT.resumeHelp)).toBeInTheDocument();
  });

  it('값이 비면 파일 상자·열기 링크·"이력서 지우기"가 없다 (M4-U8b 규약 6)', async () => {
    await openManager(client);

    expect(resumeLink()).toBeNull();
    expect(screen.queryByRole('button', { name: '이력서 지우기' })).toBeNull();
    expect(screen.queryByText('올린 파일')).toBeNull();
    expect(screen.queryByText('외부 주소')).toBeNull();
  });

  it('열 수 없는 값(잘못 쓴 주소)이면 상자가 없고 입력칸에서 고친다 (규약 6)', async () => {
    await openManager(client);

    type(field('이력서 URL'), 'javascript:alert(1)');

    expect(resumeLink()).toBeNull();
    expect(screen.queryByRole('button', { name: '이력서 지우기' })).toBeNull();
    expect(screen.queryByText('외부 주소')).toBeNull();
    expect(screen.queryByText('올린 파일')).toBeNull();
  });

  it('값이 있고 규약 8을 통과하면 새 탭으로 여는 "이력서 열기" 링크가 보인다', async () => {
    server.profile = makeProfile({ resumeUrl: 'https://example.com/resume.pdf' });

    await openManager(client);

    expect(resumeLink()).toHaveAttribute('href', 'https://example.com/resume.pdf');
    expect(resumeLink()).toHaveAttribute('target', '_blank');
    expect(resumeLink()).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('외부 주소와 /uploads/ 경로를 모두 받는다', async () => {
    await openManager(client);

    type(field('이력서 URL'), '/uploads/2026/12/resume.pdf');
    expect(resumeLink()).toHaveAttribute('href', '/uploads/2026/12/resume.pdf');
    type(field('이력서 URL'), 'https://drive.example.com/resume');
    expect(resumeLink()).toHaveAttribute('href', 'https://drive.example.com/resume');
  });

  it('입력 도중의 잘못된 값(javascript: 포함)은 링크로 그리지 않는다', async () => {
    await openManager(client);

    for (const value of [
      'h',
      'https://',
      'javascript:alert(1)',
      '/uploads/',
      'ftp://example.com/a',
    ]) {
      type(field('이력서 URL'), value);
      expect(resumeLink(), value).toBeNull();
    }
  });

  it('"이력서 지우기"는 값을 비우고 링크를 없앤다', async () => {
    server.profile = makeProfile({ resumeUrl: 'https://example.com/resume.pdf' });
    await openManager(client);

    click(button('이력서 지우기'));

    expect(field('이력서 URL')).toHaveValue('');
    expect(resumeLink()).toBeNull();
    expect(screen.queryByRole('button', { name: '이력서 지우기' })).toBeNull();
  });

  it('"이력서 지우기" 뒤 포커스는 "PDF 올리기"로 간다 (규약 6)', async () => {
    server.profile = makeProfile({ resumeUrl: 'https://example.com/resume.pdf' });
    await openManager(client);

    click(button('이력서 지우기'));

    await waitFor(() => expect(button('PDF 올리기')).toHaveFocus());
  });

  it('저장 중에 "이력서 지우기"를 누르면 포커스는 꺼진 "PDF 올리기" 대신 "이력서 URL"로 간다', async () => {
    const slow = deferredResponse();
    server.onPut = () => slow.promise;
    server.profile = makeProfile({ resumeUrl: 'https://example.com/resume.pdf' });
    await openManager(client);
    type(field('이름'), 'Example Lee');
    click(saveButton());
    await waitForCalls(http, 'PUT', 1);
    expect(isDisabled(button('PDF 올리기'))).toBe(true);

    click(button('이력서 지우기'));

    await waitFor(() => expect(field('이력서 URL')).toHaveFocus());
  });

  it('지운 뒤 저장하면 resumeUrl이 null로 나간다', async () => {
    server.profile = makeProfile({ resumeUrl: 'https://example.com/resume.pdf' });
    await openManager(client);

    click(button('이력서 지우기'));
    click(saveButton());

    await waitForCalls(http, 'PUT', 1);
    expect(putBody(putCalls()[0]!).resumeUrl).toBeNull();
  });

  it('외부 주소를 입력해 저장하면 그대로 나간다', async () => {
    await openManager(client);

    type(field('이력서 URL'), 'https://drive.example.com/resume');
    click(saveButton());

    await waitForCalls(http, 'PUT', 1);
    expect(putBody(putCalls()[0]!).resumeUrl).toBe('https://drive.example.com/resume');
  });
});

describe('PDF 올리기: 올리기 전 검사 (규약 12)', () => {
  it('"PDF 올리기"는 파일 선택 input을 연다(input은 PDF만 받는다)', async () => {
    await openManager(client);

    expect(fileInput().accept).toContain('application/pdf');
    const opened = vi.spyOn(fileInput(), 'click');
    click(button('PDF 올리기'));

    expect(opened).toHaveBeenCalledTimes(1);
  });

  it('PDF가 아니면 올리지 않고 alert "PDF 파일만 올릴 수 있습니다."를 알린다', async () => {
    await openManager(client);

    chooseFile(imageFile('photo.png', 'image/png'));

    expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.pdfType);
    expect(uploadCalls()).toEqual([]);
    expect(field('이력서 URL')).toHaveValue('');
  });

  it('10MB를 넘으면 올리지 않고 alert "10MB 이하 PDF만 올릴 수 있습니다."를 알린다', async () => {
    await openManager(client);

    chooseFile(pdf('big.pdf', TEN_MB + 1));

    expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.pdfSize);
    expect(uploadCalls()).toEqual([]);
  });

  it('딱 10MB는 올린다', async () => {
    media.once('POST', () => documentResponse());
    await openManager(client);

    chooseFile(pdf('edge.pdf', TEN_MB));

    await waitFor(() => expect(uploadCalls()).toHaveLength(1));
  });

  it('거부된 파일은 이전 값을 바꾸지 않는다', async () => {
    server.profile = makeProfile({ resumeUrl: 'https://example.com/old.pdf' });
    await openManager(client);

    chooseFile(imageFile('photo.png', 'image/png'));

    await screen.findByRole('alert');
    expect(field('이력서 URL')).toHaveValue('https://example.com/old.pdf');
  });
});

describe('PDF 올리기: 올리는 중과 결과 (규약 12·18)', () => {
  it('multipart로 file·kind=document를 보내고 CSRF 헤더를 싣는다', async () => {
    media.once('POST', () => documentResponse());
    await openManager(client);

    chooseFile(pdf('resume.pdf'));

    await waitFor(() => expect(uploadCalls()).toHaveLength(1));
    const [call] = uploadCalls();
    expect(hasCsrfHeader(call!)).toBe(true);
    expect(call!.body).toContain('filename="resume.pdf"');
    expect(call!.body).toMatch(/name="kind"\r?\n\r?\ndocument\r?\n/);
  });

  it('올리는 중에는 버튼 글자가 "올리는 중…"이고 이력서 칸(입력·버튼)과 "저장"을 잠근다', async () => {
    const slow = deferredResponse();
    media.once('POST', () => slow.promise);
    server.profile = makeProfile({ resumeUrl: 'https://example.com/old.pdf' });
    await openManager(client);
    type(field('이름'), 'Example Lee');

    chooseFile(pdf());
    await waitFor(() => expect(uploadCalls()).toHaveLength(1));

    const uploading = screen.getByRole('button', { name: '올리는 중…' });
    expect(isDisabled(uploading)).toBe(true);
    expect(field('이력서 URL')).toBeDisabled();
    expect(isDisabled(button('이력서 지우기'))).toBe(true);
    expect(isDisabled(saveButton())).toBe(true);
    click(saveButton());
    expect(putCalls()).toEqual([]);

    await slow.resolve(documentResponse());
    await waitFor(() => expect(polite()).toContain(TEXT.pdfUploaded));
    expect(isDisabled(saveButton())).toBe(false);
    expect(field('이력서 URL')).not.toBeDisabled();
  });

  it('성공하면 URL을 채우고 polite로 알리며 열기 링크가 생긴다', async () => {
    media.once('POST', () => documentResponse());
    await openManager(client);

    chooseFile(pdf());

    await waitFor(() => expect(polite()).toContain(TEXT.pdfUploaded));
    expect(field('이력서 URL')).toHaveValue(DOCUMENT_URL);
    expect(resumeLink()).toHaveAttribute('href', DOCUMENT_URL);
    expect(screen.getByRole('button', { name: 'PDF 올리기' })).toBeInTheDocument();
    expect(putCalls()).toEqual([]);
  });

  it('올린 값은 저장해야 반영된다: 저장하면 resumeUrl로 나간다', async () => {
    media.once('POST', () => documentResponse());
    await openManager(client);
    chooseFile(pdf());
    await waitFor(() => expect(polite()).toContain(TEXT.pdfUploaded));

    click(saveButton());

    await waitForCalls(http, 'PUT', 1);
    expect(putBody(putCalls()[0]!).resumeUrl).toBe(DOCUMENT_URL);
  });

  it('성공하면 [admin, media] 아래 목록을 무효화한다', async () => {
    const listKey = ['admin', 'media', 'image', 1];
    client.setQueryData(listKey, { items: [] });
    media.once('POST', () => documentResponse());
    await openManager(client);

    chooseFile(pdf());

    await waitFor(() => expect(client.getQueryState(listKey)?.isInvalidated).toBe(true));
  });

  it('같은 파일을 다시 고를 수 있다', async () => {
    const file = pdf();
    media.once('POST', () => documentResponse());
    await openManager(client);
    chooseFile(file);
    await waitFor(() => expect(polite()).toContain(TEXT.pdfUploaded));

    media.once('POST', () => documentResponse());
    chooseFile(file);

    await waitFor(() => expect(uploadCalls()).toHaveLength(2));
  });

  it.each([
    [400, 'MEDIA_INVALID', TEXT.pdfType],
    [413, 'MEDIA_TOO_LARGE', TEXT.pdfSize],
    [500, 'INTERNAL_ERROR', TEXT.pdfFailed],
    [403, 'CSRF_REQUIRED', TEXT.pdfFailed],
  ])('서버 %i %s는 alert "%s"로 알리고 이전 값을 그대로 둔다', async (status, code, message) => {
    media.once('POST', () => errorResponse(status, code));
    server.profile = makeProfile({ resumeUrl: 'https://example.com/old.pdf' });
    await openManager(client);

    chooseFile(pdf());

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(field('이력서 URL')).toHaveValue('https://example.com/old.pdf');
    expect(isDisabled(saveButton())).toBe(false);
    expect(screen.getByRole('button', { name: 'PDF 올리기' })).not.toBeDisabled();
    expect(polite()).not.toContain(TEXT.pdfUploaded);
  });

  it('401이면 로그인으로 보내는 중이므로 안내하지 않는다', async () => {
    media.once('POST', () => errorResponse(401, 'UNAUTHORIZED'));
    await openManager(client);

    chooseFile(pdf());

    await waitFor(() => expect(redirectedToLogin()).toBe(true));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(polite()).not.toContain(TEXT.pdfUploaded);
  });

  it('올리기를 시작하면 이전 안내를 지운다', async () => {
    const slow = deferredResponse();
    await openManager(client);
    chooseFile(imageFile('photo.png', 'image/png'));
    await screen.findByRole('alert');

    media.once('POST', () => slow.promise);
    chooseFile(pdf());
    await waitFor(() => expect(uploadCalls()).toHaveLength(1));

    expect(screen.queryByRole('alert')).toBeNull();
    await slow.resolve(documentResponse());
  });

  it('올리는 중에는 저장 안 된 변경이 없어도 이탈 경고(beforeunload)를 건다', async () => {
    const slow = deferredResponse();
    media.once('POST', () => slow.promise);
    await openManager(client);
    expect(blocked()).toBe(false);

    chooseFile(pdf());
    await waitFor(() => expect(uploadCalls()).toHaveLength(1));

    expect(blocked()).toBe(true);
    await slow.resolve(documentResponse());
    await waitFor(() => expect(polite()).toContain(TEXT.pdfUploaded));
  });
});

function blocked(): boolean {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}
