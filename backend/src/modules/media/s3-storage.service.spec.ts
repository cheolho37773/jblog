import { Readable } from 'node:stream';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { type AwsClientStub, mockClient } from 'aws-sdk-client-mock';
import { S3StorageService } from './s3-storage.service';

// MD1-05: S3StorageService (SDK 모의 객체, 실제 S3 없음).
// 구현자 가정(보고서 참고):
//  - `S3StorageService` 는 이 파일 경로에서 이름으로 내보낸다.
//  - 생성자는 아래 StorageOptions 모양의 객체 하나를 받는다(클라이언트는 서비스가 만든다. 주입하지 않는다).
//  - 모의는 클래스 단위(mockClient(S3Client))이고, RW·RO 구분은 호출의 thisValue(클라이언트).config 로 확인한다.
//  - 클라이언트 두 개는 서로 다른 S3Client 인스턴스다.
// 테스트 자격 정보는 명백한 더미다.

const RW_ACCESS_ID = 'test-rw-access-id';
const RW_CREDENTIAL_VALUE = 'test-rw-credential-value';
const RO_ACCESS_ID = 'test-ro-access-id';
const RO_CREDENTIAL_VALUE = 'test-ro-credential-value';
const ENDPOINT = 'http://s3.test.invalid:9000';
const REGION = 'test-region-1';
const BUCKET = 'jblog-test-bucket';
const PUBLIC_BASE = '/uploads';
const KEY = '2026/12/00000000-0000-4000-8000-000000000001.webp';
const NOT_FOUND = 404;
const FORBIDDEN = 403;
const SERVER_ERROR = 500;

function createStorage(): S3StorageService {
  return new S3StorageService({
    endpoint: ENDPOINT,
    region: REGION,
    bucket: BUCKET,
    publicBaseUrl: PUBLIC_BASE,
    readWriteCredentials: { accessKeyId: RW_ACCESS_ID, secretAccessKey: RW_CREDENTIAL_VALUE },
    readOnlyCredentials: { accessKeyId: RO_ACCESS_ID, secretAccessKey: RO_CREDENTIAL_VALUE },
  });
}

function sdkError(name: string, httpStatusCode: number): Error {
  return Object.assign(new Error(name), { name, $metadata: { httpStatusCode } });
}

async function readAll(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks);
}

interface CallWithClient {
  thisValue: {
    config: {
      endpoint?: () => Promise<{ hostname: string; port?: number }>;
      forcePathStyle?: boolean | (() => Promise<boolean>);
      region: () => Promise<string>;
      credentials: () => Promise<{ accessKeyId: string; secretAccessKey: string }>;
    };
  };
}

describe('S3StorageService (SDK 모의 객체)', () => {
  let s3Mock: AwsClientStub<S3Client>;
  let storage: S3StorageService;

  beforeEach(() => {
    s3Mock = mockClient(S3Client);
    storage = createStorage();
  });
  afterEach(() => {
    s3Mock.restore();
  });

  const bytes = Buffer.from('이미지 바이트');
  const clientOf = (call: unknown): CallWithClient['thisValue'] =>
    (call as CallWithClient).thisValue;

  describe('put', () => {
    it('RW 클라이언트로 PutObject 를 보내고 Bucket·Key·Body·ContentType 을 그대로 담는다', async () => {
      s3Mock.on(PutObjectCommand).resolves({});

      await storage.put(KEY, bytes, 'image/webp');

      const calls = s3Mock.commandCalls(PutObjectCommand);
      expect(calls).toHaveLength(1);
      expect(calls[0]?.args[0].input).toEqual({
        Bucket: BUCKET,
        Key: KEY,
        Body: bytes,
        ContentType: 'image/webp',
      });
      const credentials = await clientOf(calls[0]).config.credentials();
      expect(credentials.accessKeyId).toBe(RW_ACCESS_ID);
      expect(credentials.secretAccessKey).toBe(RW_CREDENTIAL_VALUE);
    });

    it('S3 가 실패하면 예외를 던진다(업로드 503 의 근거)', async () => {
      s3Mock.on(PutObjectCommand).rejects(sdkError('InternalError', SERVER_ERROR));

      await expect(storage.put(KEY, bytes, 'image/webp')).rejects.toBeDefined();
    });
  });

  describe('get', () => {
    it('RO 클라이언트로 GetObject 를 보내고 스트림과 ContentLength 를 돌려준다', async () => {
      s3Mock.on(GetObjectCommand).resolves({
        Body: Readable.from([bytes]) as never,
        ContentLength: bytes.length,
      });

      const stored = await storage.get(KEY);

      expect(stored).not.toBeNull();
      expect(stored?.size).toBe(bytes.length);
      expect((await readAll(stored!.stream)).equals(bytes)).toBe(true);
      const calls = s3Mock.commandCalls(GetObjectCommand);
      expect(calls[0]?.args[0].input).toEqual({ Bucket: BUCKET, Key: KEY });
      const credentials = await clientOf(calls[0]).config.credentials();
      expect(credentials.accessKeyId).toBe(RO_ACCESS_ID);
      expect(credentials.secretAccessKey).toBe(RO_CREDENTIAL_VALUE);
    });

    it('본문을 메모리에 모으지 않는다: get 이 끝나도 본문 스트림은 아직 읽히지 않았다', async () => {
      let pulledChunks = 0;
      async function* chunks(): AsyncGenerator<Buffer> {
        pulledChunks += 1;
        yield bytes;
      }
      s3Mock.on(GetObjectCommand).resolves({
        Body: Readable.from(chunks()) as never,
        ContentLength: bytes.length,
      });

      const stored = await storage.get(KEY);

      expect(pulledChunks).toBe(0);
      expect((await readAll(stored!.stream)).equals(bytes)).toBe(true);
    });

    it('NoSuchKey 는 null(없음)이다', async () => {
      s3Mock.on(GetObjectCommand).rejects(sdkError('NoSuchKey', NOT_FOUND));

      await expect(storage.get(KEY)).resolves.toBeNull();
    });

    it('HTTP 404(NotFound)도 null 이다', async () => {
      s3Mock.on(GetObjectCommand).rejects(sdkError('NotFound', NOT_FOUND));

      await expect(storage.get(KEY)).resolves.toBeNull();
    });

    it.each([
      ['AccessDenied', FORBIDDEN],
      ['InternalError', SERVER_ERROR],
      ['TimeoutError', 0],
    ])('없음이 아닌 실패(%s)는 null 이 아니라 예외다', async (name, status) => {
      s3Mock.on(GetObjectCommand).rejects(sdkError(name, status));

      await expect(storage.get(KEY)).rejects.toBeDefined();
    });
  });

  describe('delete', () => {
    it('RW 클라이언트로 DeleteObject 를 보낸다', async () => {
      s3Mock.on(DeleteObjectCommand).resolves({});

      await storage.delete(KEY);

      const calls = s3Mock.commandCalls(DeleteObjectCommand);
      expect(calls).toHaveLength(1);
      expect(calls[0]?.args[0].input).toEqual({ Bucket: BUCKET, Key: KEY });
      const credentials = await clientOf(calls[0]).config.credentials();
      expect(credentials.accessKeyId).toBe(RW_ACCESS_ID);
      expect(credentials.secretAccessKey).toBe(RW_CREDENTIAL_VALUE);
    });

    it('없는 객체(NoSuchKey)는 성공으로 본다', async () => {
      s3Mock.on(DeleteObjectCommand).rejects(sdkError('NoSuchKey', NOT_FOUND));

      await expect(storage.delete(KEY)).resolves.toBeUndefined();
    });

    it('없음이 아닌 실패는 예외로 던진다(호출 쪽이 고아 객체로 기록한다)', async () => {
      s3Mock.on(DeleteObjectCommand).rejects(sdkError('AccessDenied', FORBIDDEN));

      await expect(storage.delete(KEY)).rejects.toBeDefined();
    });
  });

  describe('RW·RO 자격 정보 분리와 연결 설정', () => {
    it('쓰기·삭제는 RW, 읽기는 RO 키로 나가고 두 클라이언트는 서로 다른 인스턴스다', async () => {
      s3Mock.on(PutObjectCommand).resolves({});
      s3Mock.on(DeleteObjectCommand).resolves({});
      s3Mock
        .on(GetObjectCommand)
        .resolves({ Body: Readable.from([bytes]) as never, ContentLength: 1 });

      await storage.put(KEY, bytes, 'image/webp');
      await storage.get(KEY);
      await storage.delete(KEY);

      const put = clientOf(s3Mock.commandCalls(PutObjectCommand)[0]);
      const get = clientOf(s3Mock.commandCalls(GetObjectCommand)[0]);
      const del = clientOf(s3Mock.commandCalls(DeleteObjectCommand)[0]);
      expect(put).toBe(del);
      expect(get).not.toBe(put);
      expect((await get.config.credentials()).accessKeyId).toBe(RO_ACCESS_ID);
      expect((await put.config.credentials()).accessKeyId).toBe(RW_ACCESS_ID);
      expect((await get.config.credentials()).secretAccessKey).not.toBe(RW_CREDENTIAL_VALUE);
    });

    it('두 클라이언트 모두 endpoint·region 을 설정값으로 쓰고 path-style 이다', async () => {
      s3Mock.on(PutObjectCommand).resolves({});
      s3Mock
        .on(GetObjectCommand)
        .resolves({ Body: Readable.from([bytes]) as never, ContentLength: 1 });

      await storage.put(KEY, bytes, 'image/webp');
      await storage.get(KEY);

      for (const call of [
        s3Mock.commandCalls(PutObjectCommand)[0],
        s3Mock.commandCalls(GetObjectCommand)[0],
      ]) {
        const { config } = clientOf(call);
        expect(await config.region()).toBe(REGION);
        expect((await config.endpoint?.())?.hostname).toBe('s3.test.invalid');
        const forcePathStyle =
          typeof config.forcePathStyle === 'function'
            ? await config.forcePathStyle()
            : config.forcePathStyle;
        expect(forcePathStyle).toBe(true);
      }
    });
  });

  describe('키 안전 검사 (SDK 를 부르기 전에 거부)', () => {
    const badKeys: Array<[string, string]> = [
      ['빈 키', ''],
      ['.. 포함', '2026/../secret.webp'],
      ['.. 만', '..'],
      ['선행 /', '/2026/12/a.webp'],
      ['NUL 포함', '2026/12/a\0.webp'],
    ];

    it.each(badKeys)('put: %s', async (_label, key) => {
      await expect(storage.put(key, bytes, 'image/webp')).rejects.toBeDefined();

      expect(s3Mock.calls()).toHaveLength(0);
    });

    it.each(badKeys)('get: %s', async (_label, key) => {
      await expect(storage.get(key)).rejects.toBeDefined();

      expect(s3Mock.calls()).toHaveLength(0);
    });

    it.each(badKeys)('delete: %s', async (_label, key) => {
      await expect(storage.delete(key)).rejects.toBeDefined();

      expect(s3Mock.calls()).toHaveLength(0);
    });
  });

  describe('publicUrl', () => {
    it('PUBLIC_UPLOAD_BASE_URL/{key} 로 만든다(로컬과 같고 S3 주소가 아니다)', () => {
      expect(storage.publicUrl(KEY)).toBe(`${PUBLIC_BASE}/${KEY}`);
      expect(storage.publicUrl(KEY)).not.toContain('s3.test.invalid');
    });
  });
});
