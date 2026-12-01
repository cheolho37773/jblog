import { expectErrorShape } from './fixtures/error-body';
import {
  createMediaHarness,
  fileExists,
  MEDIA_PATH,
  type MediaBody,
  type MediaHarness,
  pathFromUrl,
  readStored,
  storedFiles,
  storedSize,
  UPLOAD_BASE,
  withFailingMediaInserts,
} from './fixtures/media-app';
import {
  GIF_1X1,
  HTML_FILE,
  isGreen,
  isWhite,
  makeBmp,
  makeImage,
  makePdf,
  makeUndecodablePng,
  MAX_LONG_SIDE,
  MAX_UPLOAD_BYTES,
  metadataOf,
  pixelAt,
  SVG_FILE,
  TEXT_FILE,
} from './fixtures/media-images';

// M3-08 규약 3·3-a·3-b·3-c: 업로드 POST /api/admin/media. 실제 PostgreSQL + 임시 UPLOAD_DIR.
// 이미지 생성·검사에 sharp 가 필요하다(구현 단계에서 설치). 설치 전에는 sharp 를 쓰는 테스트가 import 에러로 실패한다.

const CREATED = 201;
const BAD_REQUEST = 400;
const UNAUTHORIZED = 401;
const FORBIDDEN = 403;
const PAYLOAD_TOO_LARGE = 413;
const SERVER_ERROR = 500;
const NOT_IMPLEMENTED = 501;

// 강제 실패는 500 계열이어야 한다. 501(구현 없음)을 실패로 오인하지 않는다.
const expectServerError = (status: number) => {
  expect(status).toBeGreaterThanOrEqual(SERVER_ERROR);
  expect(status).not.toBe(NOT_IMPLEMENTED);
};
const WEBP_PATH = /^\d{4}\/\d{2}\/[0-9a-f-]{36}\.webp$/;
const GIF_PATH = /^\d{4}\/\d{2}\/[0-9a-f-]{36}\.gif$/;
const PDF_PATH = /^docs\/[0-9a-f-]{36}\.pdf$/;
const DTO_KEYS = [
  'createdAt',
  'height',
  'id',
  'kind',
  'mimeType',
  'originalName',
  'sizeBytes',
  'url',
  'width',
];
const SMALL = 120;

describe('미디어 업로드 POST /api/admin/media (실제 PostgreSQL)', () => {
  let h: MediaHarness;

  beforeAll(async () => {
    h = await createMediaHarness();
  });
  afterAll(async () => {
    await h?.close();
  });
  beforeEach(async () => {
    await h.reset();
  });

  const uploadImage = (file: Buffer, contentType: string, filename = 'photo.png') =>
    h.upload({ file, filename, contentType, kind: 'image' });

  /** 응답·행·파일이 서로 맞는지 확인하고 저장된 파일의 sharp 메타데이터를 돌려준다. */
  async function expectConsistent(body: MediaBody) {
    const path = pathFromUrl(body.url);
    const row = await h.prisma.media.findUniqueOrThrow({ where: { id: body.id } });
    expect(row).toMatchObject({
      path,
      kind: body.kind,
      originalName: body.originalName,
      mimeType: body.mimeType,
      sizeBytes: body.sizeBytes,
      width: body.width,
      height: body.height,
    });
    expect(storedFiles()).toContain(path);
    expect(storedSize(path)).toBe(body.sizeBytes);
    return metadataOf(readStored(path));
  }

  async function expectRejected(
    response: { status: number; body: unknown },
    status: number,
    code: string,
  ) {
    expect(response.status).toBe(status);
    expectErrorShape(response.body as never, { statusCode: status, code, path: MEDIA_PATH });
    expect(await h.prisma.media.count()).toBe(0);
    expect(storedFiles()).toEqual([]);
  }

  describe('이미지 성공 (WebP 로 변환)', () => {
    it('JPEG(EXIF 방향·GPS 포함)를 WebP 로 바꾼다: 방향 반영, EXIF 없음, 경로·응답·행·파일이 일치', async () => {
      const original = await makeImage(
        'jpeg',
        { width: 300, height: 100 },
        { orientation: 6, gps: true },
      );
      expect((await metadataOf(original)).orientation).toBe(6);

      const response = await uploadImage(original, 'image/jpeg', 'photo.jpg');

      expect(response.status).toBe(CREATED);
      const body = response.body as MediaBody;
      expect(Object.keys(body).sort()).toEqual(DTO_KEYS);
      expect(body).toMatchObject({
        kind: 'IMAGE',
        mimeType: 'image/webp',
        originalName: 'photo.jpg',
        width: 100,
        height: 300,
      });
      expect(pathFromUrl(body.url)).toMatch(WEBP_PATH);
      expect(body.url.startsWith(`${UPLOAD_BASE}/`)).toBe(true);
      const stored = await expectConsistent(body);
      expect(stored.format).toBe('webp');
      expect({ width: stored.width, height: stored.height }).toEqual({ width: 100, height: 300 });
      expect(stored.exif).toBeUndefined();
      expect(stored.orientation).toBeUndefined();
      const file = readStored(pathFromUrl(body.url));
      // 저장 방향 6(시계 방향 90도)이 적용되면 왼쪽 위 초록 모서리가 오른쪽 위로 간다.
      expect(isGreen(await pixelAt(file, { x: 95, y: 5 }))).toBe(true);
      expect(isWhite(await pixelAt(file, { x: 5, y: 5 }))).toBe(true);
    });

    it('저장 경로의 연·월은 업로드 시각의 UTC 기준이다', async () => {
      const before = new Date();

      const response = await uploadImage(
        await makeImage('png', { width: SMALL, height: SMALL }),
        'image/png',
      );
      const after = new Date();

      const folder = pathFromUrl((response.body as MediaBody).url).slice(0, 'yyyy/mm'.length);
      const utcMonth = (date: Date) =>
        `${date.getUTCFullYear()}/${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
      expect([utcMonth(before), utcMonth(after)]).toContain(folder);
    });

    it('PNG 를 WebP 로 바꾼다', async () => {
      const response = await uploadImage(
        await makeImage('png', { width: 200, height: 150 }),
        'image/png',
      );

      expect(response.status).toBe(CREATED);
      const body = response.body as MediaBody;
      expect(body).toMatchObject({ mimeType: 'image/webp', width: 200, height: 150 });
      expect(pathFromUrl(body.url)).toMatch(WEBP_PATH);
      expect((await expectConsistent(body)).format).toBe('webp');
    });

    it('WebP 도 다시 WebP 로 저장한다', async () => {
      const response = await uploadImage(
        await makeImage('webp', { width: 200, height: 150 }),
        'image/webp',
        'photo.webp',
      );

      expect(response.status).toBe(CREATED);
      const body = response.body as MediaBody;
      expect(body).toMatchObject({ mimeType: 'image/webp', width: 200, height: 150 });
      expect((await expectConsistent(body)).format).toBe('webp');
    });

    it.each([
      {
        name: '가로가 긴 3000x1500',
        input: { width: 3000, height: 1500 },
        expected: { width: 2000, height: 1000 },
      },
      {
        name: '세로가 긴 1000x2500',
        input: { width: 1000, height: 2500 },
        expected: { width: 800, height: 2000 },
      },
      {
        name: '정확히 2000x2000',
        input: { width: 2000, height: 2000 },
        expected: { width: 2000, height: 2000 },
      },
    ])('$name 은 긴 변을 2000px 이하로 줄이고 비율을 지킨다', async ({ input, expected }) => {
      const response = await uploadImage(await makeImage('png', input), 'image/png');

      expect(response.status).toBe(CREATED);
      const body = response.body as MediaBody;
      expect({ width: body.width, height: body.height }).toEqual(expected);
      const stored = await expectConsistent(body);
      expect(Math.max(stored.width ?? 0, stored.height ?? 0)).toBeLessThanOrEqual(MAX_LONG_SIDE);
      expect({ width: stored.width, height: stored.height }).toEqual(expected);
    });

    it('작은 이미지는 확대하지 않는다', async () => {
      const response = await uploadImage(
        await makeImage('png', { width: 64, height: 48 }),
        'image/png',
      );

      const body = response.body as MediaBody;
      expect({ width: body.width, height: body.height }).toEqual({ width: 64, height: 48 });
      expect((await expectConsistent(body)).width).toBe(64);
    });

    it('같은 파일을 두 번 올리면 서로 다른 경로의 Media 두 개가 된다', async () => {
      const file = await makeImage('png', { width: SMALL, height: SMALL });

      const first = (await uploadImage(file, 'image/png')).body as MediaBody;
      const second = (await uploadImage(file, 'image/png')).body as MediaBody;

      expect(first.id).not.toBe(second.id);
      expect(first.url).not.toBe(second.url);
      expect(storedFiles()).toHaveLength(2);
    });

    it('originalName 은 업로드 이름이고 경로 구분자는 들어가지 않는다', async () => {
      const response = await uploadImage(
        await makeImage('png', { width: SMALL, height: SMALL }),
        'image/png',
        '../../evil/dir\\photo.png',
      );

      expect(response.status).toBe(CREATED);
      const { originalName, url } = response.body as MediaBody;
      expect(originalName).not.toMatch(/[/\\]/);
      expect(originalName.endsWith('photo.png')).toBe(true);
      expect(pathFromUrl(url)).toMatch(WEBP_PATH);
      expect(storedFiles()).toHaveLength(1);
    });
  });

  describe('GIF·PDF 성공 (원본 유지)', () => {
    it('GIF 는 변환하지 않고 바이트 그대로 {yyyy}/{mm}/{uuid}.gif 로 저장한다', async () => {
      const response = await uploadImage(GIF_1X1, 'image/gif', 'anim.gif');

      expect(response.status).toBe(CREATED);
      const body = response.body as MediaBody;
      expect(body).toMatchObject({
        kind: 'IMAGE',
        mimeType: 'image/gif',
        originalName: 'anim.gif',
        sizeBytes: GIF_1X1.length,
        width: 1,
        height: 1,
      });
      const path = pathFromUrl(body.url);
      expect(path).toMatch(GIF_PATH);
      expect(readStored(path).equals(GIF_1X1)).toBe(true);
      expect(await h.prisma.media.count()).toBe(1);
    });

    it('PDF 는 변환하지 않고 바이트 그대로 docs/{uuid}.pdf 로 저장한다', async () => {
      const pdf = makePdf();

      const response = await h.upload({
        file: pdf,
        filename: 'resume.pdf',
        contentType: 'application/pdf',
        kind: 'document',
      });

      expect(response.status).toBe(CREATED);
      const body = response.body as MediaBody;
      expect(Object.keys(body).sort()).toEqual(DTO_KEYS);
      expect(body).toMatchObject({
        kind: 'DOCUMENT',
        mimeType: 'application/pdf',
        originalName: 'resume.pdf',
        sizeBytes: pdf.length,
        width: null,
        height: null,
      });
      const path = pathFromUrl(body.url);
      expect(path).toMatch(PDF_PATH);
      expect(readStored(path).equals(pdf)).toBe(true);
      const row = await h.prisma.media.findUniqueOrThrow({ where: { id: body.id } });
      expect(row).toMatchObject({ path, kind: 'DOCUMENT', width: null, height: null });
    });
  });

  describe('크기 경계 (규약 3: 10MB = 10×1024×1024 바이트)', () => {
    it('정확히 10MB 인 파일은 허용한다', async () => {
      const pdf = makePdf(MAX_UPLOAD_BYTES);
      expect(pdf.length).toBe(MAX_UPLOAD_BYTES);

      const response = await h.upload({
        file: pdf,
        filename: 'limit.pdf',
        contentType: 'application/pdf',
        kind: 'document',
      });

      expect(response.status).toBe(CREATED);
      expect((response.body as MediaBody).sizeBytes).toBe(MAX_UPLOAD_BYTES);
    });

    it('10MB 보다 1바이트 크면 413 MEDIA_TOO_LARGE 이고 파일·행이 남지 않는다', async () => {
      const response = await h.upload({
        file: makePdf(MAX_UPLOAD_BYTES + 1),
        filename: 'toobig.pdf',
        contentType: 'application/pdf',
        kind: 'document',
      });

      await expectRejected(response, PAYLOAD_TOO_LARGE, 'MEDIA_TOO_LARGE');
    });

    it('큰 이미지 종류도 10MB 를 넘으면 413 이다(변환 전 크기 기준)', async () => {
      const oversized = Buffer.concat([GIF_1X1, Buffer.alloc(MAX_UPLOAD_BYTES, 0)]);

      const response = await uploadImage(oversized, 'image/gif', 'huge.gif');

      await expectRejected(response, PAYLOAD_TOO_LARGE, 'MEDIA_TOO_LARGE');
    });
  });

  describe('거부: 400 MEDIA_INVALID (파일·행이 남지 않는다)', () => {
    it('내용은 PDF 인데 이미지(image/png)로 위장하면 거부한다', async () => {
      const response = await uploadImage(makePdf(), 'image/png', 'fake.png');

      await expectRejected(response, BAD_REQUEST, 'MEDIA_INVALID');
    });

    it('내용은 일반 텍스트인데 이미지(image/jpeg)로 위장하면 거부한다', async () => {
      const response = await uploadImage(TEXT_FILE, 'image/jpeg', 'fake.jpg');

      await expectRejected(response, BAD_REQUEST, 'MEDIA_INVALID');
    });

    it('내용은 일반 텍스트인데 PDF(kind=document, application/pdf)로 위장하면 거부한다', async () => {
      const response = await h.upload({
        file: TEXT_FILE,
        filename: 'fake.pdf',
        contentType: 'application/pdf',
        kind: 'document',
      });

      await expectRejected(response, BAD_REQUEST, 'MEDIA_INVALID');
    });

    it('HTML 을 이미지로 위장하면 거부한다', async () => {
      const response = await uploadImage(HTML_FILE, 'image/png', 'x.png');

      await expectRejected(response, BAD_REQUEST, 'MEDIA_INVALID');
    });

    it('kind=image 인데 내용이 PDF 면 선언 MIME 이 application/pdf 여도 거부한다', async () => {
      const response = await h.upload({
        file: makePdf(),
        filename: 'a.pdf',
        contentType: 'application/pdf',
        kind: 'image',
      });

      await expectRejected(response, BAD_REQUEST, 'MEDIA_INVALID');
    });

    it('kind=document 인데 내용이 이미지면 거부한다', async () => {
      const response = await h.upload({
        file: await makeImage('png', { width: SMALL, height: SMALL }),
        filename: 'a.png',
        contentType: 'image/png',
        kind: 'document',
      });

      await expectRejected(response, BAD_REQUEST, 'MEDIA_INVALID');
    });

    it('선언 MIME(image/jpeg)과 내용(PNG)이 다르면 거부한다', async () => {
      const response = await uploadImage(
        await makeImage('png', { width: SMALL, height: SMALL }),
        'image/jpeg',
      );

      await expectRejected(response, BAD_REQUEST, 'MEDIA_INVALID');
    });

    it('선언 MIME 이 허용 목록 밖(application/octet-stream)이면 내용이 PNG 여도 거부한다', async () => {
      const response = await uploadImage(
        await makeImage('png', { width: SMALL, height: SMALL }),
        'application/octet-stream',
      );

      await expectRejected(response, BAD_REQUEST, 'MEDIA_INVALID');
    });

    it('허용 밖 형식 SVG 는 거부한다(image/svg+xml 선언, image/png 선언 모두)', async () => {
      const declaredSvg = await uploadImage(SVG_FILE, 'image/svg+xml', 'a.svg');
      const declaredPng = await uploadImage(SVG_FILE, 'image/png', 'a.png');

      await expectRejected(declaredSvg, BAD_REQUEST, 'MEDIA_INVALID');
      await expectRejected(declaredPng, BAD_REQUEST, 'MEDIA_INVALID');
    });

    it('허용 밖 형식 BMP 는 거부한다', async () => {
      const response = await uploadImage(makeBmp(), 'image/bmp', 'a.bmp');
      const disguised = await uploadImage(makeBmp(), 'image/png', 'a.png');

      await expectRejected(response, BAD_REQUEST, 'MEDIA_INVALID');
      await expectRejected(disguised, BAD_REQUEST, 'MEDIA_INVALID');
    });

    it('빈 파일은 거부한다', async () => {
      const response = await uploadImage(Buffer.alloc(0), 'image/png');

      await expectRejected(response, BAD_REQUEST, 'MEDIA_INVALID');
    });

    it('매직바이트는 PNG 인데 디코딩할 수 없으면 거부한다', async () => {
      const response = await uploadImage(makeUndecodablePng(), 'image/png');

      await expectRejected(response, BAD_REQUEST, 'MEDIA_INVALID');
    });

    it('픽셀 한도를 넘는 크기를 선언한 이미지는 거부한다(500 이 아니다)', async () => {
      const response = await uploadImage(makeUndecodablePng(60_000, 60_000), 'image/png');

      await expectRejected(response, BAD_REQUEST, 'MEDIA_INVALID');
    });

    it('파일 필드가 없으면 400 MEDIA_INVALID 다', async () => {
      const response = await h.upload({ kind: 'image' });

      await expectRejected(response, BAD_REQUEST, 'MEDIA_INVALID');
    });
  });

  describe('거부: kind 검증', () => {
    it.each([
      ['kind 가 없다', undefined],
      ['kind 가 허용 밖이다', 'video'],
      ['kind 를 대문자로 보냈다', 'IMAGE'],
    ])('%s → 400 VALIDATION_FAILED, 파일·행이 남지 않는다', async (_name, kind) => {
      const response = await h.upload({
        file: await makeImage('png', { width: SMALL, height: SMALL }),
        filename: 'a.png',
        contentType: 'image/png',
        kind,
      });

      await expectRejected(response, BAD_REQUEST, 'VALIDATION_FAILED');
    });
  });

  describe('가드', () => {
    // sharp 없이 만드는 PDF 로 보낸다: 가드 판정은 파일 처리보다 앞서므로 내용과 무관해야 한다.
    const pdfUpload = {
      file: makePdf(),
      filename: 'a.pdf',
      contentType: 'application/pdf',
      kind: 'document',
    };

    it('관리자 쿠키가 없으면 401 이고 저장하지 않는다', async () => {
      const response = await h.uploadWith({ cookie: false, csrf: true }, pdfUpload);

      await expectRejected(response, UNAUTHORIZED, 'UNAUTHORIZED');
    });

    it('CSRF 헤더가 없으면 403 CSRF_REQUIRED 이고 저장하지 않는다', async () => {
      const response = await h.uploadWith({ cookie: true, csrf: false }, pdfUpload);

      await expectRejected(response, FORBIDDEN, 'CSRF_REQUIRED');
    });
  });

  describe('롤백 (규약 3-c)', () => {
    it('Media 행 생성이 실패하면 저장한 파일을 지운다', async () => {
      const response = await withFailingMediaInserts(h.prisma, async () =>
        h.upload({
          file: makePdf(),
          filename: 'a.pdf',
          contentType: 'application/pdf',
          kind: 'document',
        }),
      );

      expectServerError(response.status);
      expect(await h.prisma.media.count()).toBe(0);
      expect(storedFiles()).toEqual([]);
    });

    it('실패 뒤에도 같은 앱에서 다음 업로드가 성공한다', async () => {
      await withFailingMediaInserts(h.prisma, async () =>
        h.upload({
          file: makePdf(),
          filename: 'a.pdf',
          contentType: 'application/pdf',
          kind: 'document',
        }),
      );

      const response = await h.upload({
        file: makePdf(),
        filename: 'b.pdf',
        contentType: 'application/pdf',
        kind: 'document',
      });

      expect(response.status).toBe(CREATED);
      expect(fileExists(pathFromUrl((response.body as MediaBody).url))).toBe(true);
      expect(storedFiles()).toHaveLength(1);
    });
  });
});
