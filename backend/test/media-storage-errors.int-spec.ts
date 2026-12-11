import { chmodSync } from 'node:fs';
import { Readable } from 'node:stream';
import { LocalStorageService } from '../src/modules/media/local-storage.service';
import { expectErrorShape } from './fixtures/error-body';
import { makeImage } from './fixtures/media-images';
import { createMediaHarness, fileOf, type MediaHarness, storedFiles } from './fixtures/media-app';

// MD1-04 저장소 오류: 조회 중 저장소 실패 → 503 MEDIA_STORAGE_UNAVAILABLE, 업로드의 put 실패도 같은 503 이고 DB 에 기록하지 않는다.
// 가정(구현자 확인): 앱 부팅 API 에 저장소 주입 옵션이 없어, 기본 저장소 구현(LocalStorageService)의 prototype 메서드를
// jest.spyOn 으로 실패하게 바꾼다. 그래서 put·get 은 클래스의 prototype 메서드여야 한다(화살표 함수 필드 금지).
// 실제 PostgreSQL.

const SERVICE_UNAVAILABLE = 503;
const NOT_FOUND = 404;
const CREATED = 201;
const OK = 200;
const STORAGE_DOWN = 'storage backend is down (test)';
const UNAVAILABLE_CODE = 'MEDIA_STORAGE_UNAVAILABLE';
// 새 시그니처(get, put 의 contentType)를 타입에서 빌리지 않고 느슨하게 본다: 구현 전에도 컴파일되고, 없으면 spyOn 이 실패한다.
const storagePrototype = LocalStorageService.prototype as unknown as {
  get(relativePath: string): Promise<{ stream: Readable; size: number } | null>;
  put(relativePath: string, buffer: Buffer, contentType: string): Promise<void>;
};
const IMAGE_PATH = '/uploads/2026/12/00000000-0000-4000-8000-000000000001.webp';

describe('저장소 오류 (실제 PostgreSQL)', () => {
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
  afterEach(() => {
    jest.restoreAllMocks();
  });

  async function validImage(): Promise<Buffer> {
    return makeImage('png', { width: 40, height: 30 });
  }

  it('조회 중 저장소가 실패(없음이 아닌 오류)하면 503 MEDIA_STORAGE_UNAVAILABLE 이고 원인은 응답에 없다', async () => {
    jest.spyOn(storagePrototype, 'get').mockRejectedValue(new Error(STORAGE_DOWN));

    const response = await h.anonymous().get(IMAGE_PATH);

    expect(response.status).toBe(SERVICE_UNAVAILABLE);
    expectErrorShape(response.body, {
      statusCode: SERVICE_UNAVAILABLE,
      code: UNAVAILABLE_CODE,
      path: IMAGE_PATH,
    });
    expect(JSON.stringify(response.body)).not.toContain(STORAGE_DOWN);
  });

  it('저장소가 null 을 돌려주면(없음) 503 이 아니라 404 MEDIA_NOT_FOUND 다', async () => {
    jest.spyOn(storagePrototype, 'get').mockResolvedValue(null);

    const response = await h.anonymous().get(IMAGE_PATH);

    expect(response.status).toBe(NOT_FOUND);
    expect(response.body.code).toBe('MEDIA_NOT_FOUND');
  });

  it('키 형식 밖 요청은 저장소를 부르지 않고 404 다', async () => {
    const get = jest.spyOn(storagePrototype, 'get');

    const response = await h.anonymous().get('/uploads/2026/12/../../package.json');

    expect(response.status).toBe(NOT_FOUND);
    expect(get).not.toHaveBeenCalled();
  });

  it('저장소가 스트림과 크기를 주면 그 내용이 200 으로 나간다', async () => {
    const content = Buffer.from('fake-object-bytes');
    jest
      .spyOn(storagePrototype, 'get')
      .mockResolvedValue({ stream: Readable.from([content]), size: content.length });

    const response = await h.anonymous().get(IMAGE_PATH);

    expect(response.status).toBe(OK);
    expect(response.headers['content-length']).toBe(String(content.length));
  });

  it('업로드 중 put 이 실패하면 503 MEDIA_STORAGE_UNAVAILABLE 이고 media 행이 없다', async () => {
    jest.spyOn(storagePrototype, 'put').mockRejectedValue(new Error(STORAGE_DOWN));

    const response = await h.upload({
      kind: 'image',
      file: await validImage(),
      filename: 'a.png',
      contentType: 'image/png',
    });

    expect(response.status).toBe(SERVICE_UNAVAILABLE);
    expectErrorShape(response.body, {
      statusCode: SERVICE_UNAVAILABLE,
      code: UNAVAILABLE_CODE,
      path: '/api/admin/media',
    });
    expect(JSON.stringify(response.body)).not.toContain(STORAGE_DOWN);
    expect(await h.prisma.media.count()).toBe(0);
    expect(storedFiles()).toEqual([]);
  });

  it('put 에는 키와 함께 contentType(image/webp)이 전달된다', async () => {
    const put = jest.spyOn(storagePrototype, 'put');

    const response = await h.upload({
      kind: 'image',
      file: await validImage(),
      filename: 'a.png',
      contentType: 'image/png',
    });

    expect(response.status).toBe(CREATED);
    expect(put).toHaveBeenCalledTimes(1);
    const [relativePath, buffer, contentType] = put.mock.calls[0] ?? [];
    expect(relativePath).toMatch(/^\d{4}\/\d{2}\/[0-9a-f-]{36}\.webp$/);
    expect(Buffer.isBuffer(buffer)).toBe(true);
    expect(contentType).toBe('image/webp');
  });
  // Codex r1 1: 파일이 있지만 열 수 없으면(EACCES) 전송 전에 503 으로 끝나야 한다(연결 종료 금지). root 는 권한 검사를 건너뛴다.
  const runsAsRoot = typeof process.getuid === 'function' && process.getuid() === 0;
  describe.each(['get', 'head'] as const)('읽기 권한이 없는 파일 (%s)', (method) => {
    (runsAsRoot ? it.skip : it)(
      '503 MEDIA_STORAGE_UNAVAILABLE 공통 오류 형식으로 응답한다',
      async () => {
        const uploaded = await h.upload({
          kind: 'image',
          file: await validImage(),
          filename: 'a.png',
          contentType: 'image/png',
        });
        expect(uploaded.status).toBe(CREATED);
        const url: string = uploaded.body.url;
        const stored = fileOf(url.slice('/uploads/'.length));
        chmodSync(stored, 0o000);

        try {
          const response = await h.anonymous()[method](url);

          expect(response.status).toBe(SERVICE_UNAVAILABLE);
          if (method === 'get') {
            expectErrorShape(response.body, {
              statusCode: SERVICE_UNAVAILABLE,
              code: UNAVAILABLE_CODE,
              path: url,
            });
          }
        } finally {
          chmodSync(stored, 0o600);
        }
      },
    );
  });
});
