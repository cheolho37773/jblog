import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  errorResponse,
  hasCsrfHeader,
  installFakeBroadcastChannel,
  installHttpMock,
  jsonResponse,
  mockLocation,
  type LocationMock,
} from '../../../test/admin/browser-mocks';
import { imageFile, installNodeFormData } from '../../../test/admin/post-editor-harness';

/**
 * M4-08b ① 선작성: 미디어 문서(PDF) 업로드 (지시서 규약 12, "테스트 대상 인터페이스" media-api.ts).
 * - DOCUMENT_UPLOAD_MIME_TYPE = application/pdf, DOCUMENT_UPLOAD_MAX_BYTES = 10MB(딱 10MB는 된다).
 * - checkDocumentFile: 형식을 먼저 보고 크기를 본다. uploadDocument: multipart file + kind=document, 실패는 MediaApiError.
 * - 이미지 함수(checkImageFile·uploadImage)의 동작은 그대로다(회귀).
 * 파일은 Node의 File이다(imageFile 도구는 이름과 달리 형식을 인자로 받는다).
 */

const http = installHttpMock();

const MEDIA_PATH = '/api/admin/media';
const TEN_MB = 10 * 1024 * 1024;

interface MediaApiModule {
  DOCUMENT_UPLOAD_MAX_BYTES: number;
  DOCUMENT_UPLOAD_MIME_TYPE: string;
  MediaApiError: new (status: number, code?: string) => Error;
  checkDocumentFile(file: File): 'ok' | 'type' | 'size';
  checkImageFile(file: File): 'ok' | 'type' | 'size';
  uploadDocument(file: File): Promise<Record<string, unknown>>;
  uploadImage(file: File): Promise<Record<string, unknown>>;
}

async function loadApi(): Promise<MediaApiModule> {
  const path = './media-api';
  return (await import(/* @vite-ignore */ path)) as MediaApiModule;
}

const pdf = (name = 'resume.pdf', size?: number) => imageFile(name, 'application/pdf', size);

const documentDto = {
  id: '00000000-0000-4000-8000-000000000501',
  kind: 'DOCUMENT',
  mimeType: 'application/pdf',
  originalName: 'resume.pdf',
  sizeBytes: 6,
  url: '/uploads/2026/12/resume.pdf',
  createdAt: '2026-12-26T00:00:00.000Z',
};

let location: LocationMock;
let restoreFormData: () => void;

beforeEach(async () => {
  vi.resetModules();
  http.reset();
  installFakeBroadcastChannel();
  Reflect.deleteProperty(navigator, 'locks');
  location = mockLocation('/admin/profile');
  restoreFormData = await installNodeFormData();
});

afterEach(() => {
  restoreFormData();
  location.restore();
});

describe('상수', () => {
  it('문서 형식은 application/pdf, 용량은 10MB다', async () => {
    const api = await loadApi();

    expect(api.DOCUMENT_UPLOAD_MIME_TYPE).toBe('application/pdf');
    expect(api.DOCUMENT_UPLOAD_MAX_BYTES).toBe(TEN_MB);
  });
});

describe('checkDocumentFile: 올리기 전 검사 (규약 12)', () => {
  it('PDF이고 10MB 이하면 ok', async () => {
    const { checkDocumentFile } = await loadApi();

    expect(checkDocumentFile(pdf())).toBe('ok');
  });

  it('정확히 10MB는 ok, 1바이트라도 넘으면 size', async () => {
    const { checkDocumentFile } = await loadApi();

    expect(checkDocumentFile(pdf('edge.pdf', TEN_MB))).toBe('ok');
    expect(checkDocumentFile(pdf('big.pdf', TEN_MB + 1))).toBe('size');
  });

  it.each(['image/png', 'image/jpeg', 'text/plain', 'application/msword', 'application/zip', ''])(
    'PDF가 아닌 형식(%j)은 type',
    async (type) => {
      const { checkDocumentFile } = await loadApi();

      expect(checkDocumentFile(imageFile('x', type))).toBe('type');
    },
  );

  it('PDF가 아니면서 10MB를 넘으면 형식을 먼저 알린다(type)', async () => {
    const { checkDocumentFile } = await loadApi();

    expect(checkDocumentFile(imageFile('x.png', 'image/png', TEN_MB + 1))).toBe('type');
  });

  it('확장자가 .pdf여도 형식이 PDF가 아니면 type이다(형식으로 판단한다)', async () => {
    const { checkDocumentFile } = await loadApi();

    expect(checkDocumentFile(imageFile('fake.pdf', 'text/plain'))).toBe('type');
  });

  it('이미지 검사는 그대로다: PNG는 ok, PDF는 type', async () => {
    const { checkImageFile } = await loadApi();

    expect(checkImageFile(imageFile('a.png', 'image/png'))).toBe('ok');
    expect(checkImageFile(pdf())).toBe('type');
  });
});

describe('uploadDocument: POST /api/admin/media (kind=document)', () => {
  it('multipart로 file·kind=document를 한 번 보내고 CSRF 헤더·쿠키를 싣고 MediaDto를 돌려준다', async () => {
    http.respondWith(() => jsonResponse(201, documentDto));
    const { uploadDocument } = await loadApi();

    const result = await uploadDocument(pdf('resume.pdf'));

    expect(http.calls).toHaveLength(1);
    const [call] = http.calls;
    expect(call!.method).toBe('POST');
    expect(call!.path).toBe(MEDIA_PATH);
    expect(hasCsrfHeader(call!)).toBe(true);
    expect(call!.credentials).toBe('include');
    expect(call!.headers.get('content-type') ?? '').toMatch(/^multipart\/form-data; ?boundary=/);
    expect(call!.body).toContain('name="file"');
    expect(call!.body).toContain('filename="resume.pdf"');
    expect(call!.body).toMatch(/name="kind"\r?\n\r?\ndocument\r?\n/);
    expect(result).toEqual(documentDto);
  });

  it('uploadImage는 여전히 kind=image로 보낸다(회귀)', async () => {
    http.respondWith(() => jsonResponse(201, { ...documentDto, kind: 'IMAGE' }));
    const { uploadImage } = await loadApi();

    await uploadImage(imageFile('p.png'));

    expect(http.calls[0]!.body).toMatch(/name="kind"\r?\n\r?\nimage\r?\n/);
  });

  it.each([
    [400, 'MEDIA_INVALID'],
    [413, 'MEDIA_TOO_LARGE'],
    [500, 'INTERNAL_ERROR'],
  ])('%i %s 응답은 MediaApiError(status, code)로 던진다', async (status, code) => {
    http.respondWith(() => errorResponse(status, code));
    const { uploadDocument, MediaApiError } = await loadApi();

    const failure = await uploadDocument(pdf()).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(MediaApiError);
    expect(failure).toMatchObject({ status, code, isSignedOut: false });
  });

  it('401 → refresh 실패면 로그인으로 이동하고 isSignedOut인 오류를 던진다', async () => {
    http.respondWith(() => errorResponse(401, 'UNAUTHORIZED'));
    const { uploadDocument } = await loadApi();

    const failure = await uploadDocument(pdf()).catch((error: unknown) => error);

    expect(failure).toMatchObject({ status: 401, isSignedOut: true });
    expect(location.visits.some((visit) => visit.startsWith('/admin/login'))).toBe(true);
  });
});
