import { Readable } from 'node:stream';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import type { StorageService, StoredObject } from './storage.service';

// 운영 클러스터 안의 오브젝트 저장소(플랫폼 Garage, 개요 D7)는 가까이 있어 연결이 금방 된다.
// 연결이 3초 안에 안 되면 장애로 보고 빨리 실패시켜 요청이 503으로 끝나게 한다.
const CONNECTION_TIMEOUT_MS = 3_000;
// 요청을 보내고 응답 헤더를 받을 때까지의 상한. 업로드 한도(10MB)를 클러스터 안에서 보내기에 충분하다.
const REQUEST_TIMEOUT_MS = 30_000;
// 본문을 주고받는 중 소켓이 이만큼 조용하면 끊는다. 조회 본문은 브라우저로 흘려보내는 동안
// 느린 클라이언트 때문에 잠시 멈출 수 있어 요청 상한보다 넉넉하게 둔다.
const SOCKET_IDLE_TIMEOUT_MS = 60_000;

const NOT_FOUND_ERROR_NAMES = new Set(['NoSuchKey', 'NotFound']);
const HTTP_NOT_FOUND = 404;

// 키 검사 규칙은 로컬 저장소의 경로 검사와 같은 수준이다.
const KEY_SEGMENT_SEPARATORS = /[\\/]/;
const PARENT_SEGMENT = '..';
const NUL_CHARACTER = '\0';

export interface S3Credentials {
  accessKeyId: string;
  secretAccessKey: string;
}

export interface S3StorageOptions {
  endpoint: string;
  region: string;
  bucket: string;
  /** publicUrl()의 앞부분(PUBLIC_UPLOAD_BASE_URL). 파일은 backend를 거쳐 나가므로 S3 주소가 아니다(D7). */
  publicBaseUrl: string;
  /** 쓰기·삭제용(S3_RW_*). */
  readWriteCredentials: S3Credentials;
  /** 읽기용(S3_RO_*). */
  readOnlyCredentials: S3Credentials;
}

interface SdkErrorShape {
  name?: unknown;
  $metadata?: { httpStatusCode?: unknown };
}

// S3 호환 저장소에 미디어 파일을 둔다(백엔드 §5.5). 키는 서비스가 만든 값만 받는다.
// 플랫폼이 읽기·쓰기 키와 읽기 전용 키를 따로 주므로 클라이언트를 둘 만들어,
// 조회 경로가 쓰기 권한을 갖지 않게 한다.
export class S3StorageService implements StorageService {
  private readonly bucket: string;
  private readonly publicBaseUrl: string;
  private readonly writeClient: S3Client;
  private readonly readClient: S3Client;

  constructor(options: S3StorageOptions) {
    this.bucket = options.bucket;
    this.publicBaseUrl = options.publicBaseUrl;
    this.writeClient = createClient(options, options.readWriteCredentials);
    this.readClient = createClient(options, options.readOnlyCredentials);
  }

  async put(key: string, buffer: Buffer, contentType: string): Promise<void> {
    assertSafeKey(key);
    await this.writeClient.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: buffer,
        ContentType: contentType,
      }),
    );
  }

  async get(key: string): Promise<StoredObject | null> {
    assertSafeKey(key);
    let response;
    try {
      response = await this.readClient.send(
        new GetObjectCommand({ Bucket: this.bucket, Key: key }),
      );
    } catch (error) {
      if (isNotFoundError(error)) return null;
      throw error;
    }
    return toStoredObject(response.Body, response.ContentLength);
  }

  async delete(key: string): Promise<void> {
    assertSafeKey(key);
    try {
      await this.writeClient.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
    } catch (error) {
      // 이미 없는 객체는 지워진 것과 같다.
      if (isNotFoundError(error)) return;
      throw error;
    }
  }

  publicUrl(key: string): string {
    return `${this.publicBaseUrl}/${key}`;
  }
}

// 자격 정보는 환경변수에서 읽은 값을 직접 넘긴다. 그래서 SDK가 ~/.aws 자격 정보 파일을 찾지 않는다.
function createClient(options: S3StorageOptions, credentials: S3Credentials): S3Client {
  return new S3Client({
    endpoint: options.endpoint,
    region: options.region,
    credentials,
    // Garage는 버킷 이름을 호스트 이름에 넣는 방식(virtual-hosted)이 아니라 경로에 넣는 방식을 쓴다.
    forcePathStyle: true,
    // SDK 기본값(WHEN_SUPPORTED)은 요청마다 새 체크섬 헤더를 붙이고 응답도 그 체크섬으로 검증한다.
    // S3 호환 저장소는 버전에 따라 이 헤더를 지원하지 않을 수 있어, 작업이 요구할 때만 쓴다.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
    requestHandler: {
      connectionTimeout: CONNECTION_TIMEOUT_MS,
      requestTimeout: REQUEST_TIMEOUT_MS,
      // 기본값(false)이면 요청 상한을 넘어도 경고만 남기고 계속 기다린다.
      throwOnRequestTimeout: true,
      socketTimeout: SOCKET_IDLE_TIMEOUT_MS,
    },
  });
}

// 없음(NoSuchKey·NotFound·HTTP 404)만 골라낸다. 권한·시간 초과 같은 실패는 저장소 장애다.
function isNotFoundError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { name, $metadata } = error as SdkErrorShape;
  if (typeof name === 'string' && NOT_FOUND_ERROR_NAMES.has(name)) return true;
  return $metadata?.httpStatusCode === HTTP_NOT_FOUND;
}

// 본문은 메모리에 모으지 않고 받은 스트림을 그대로 넘긴다. Node에서 SDK 본문은 Readable이다.
function toStoredObject(body: unknown, contentLength: number | undefined): StoredObject {
  if (!(body instanceof Readable)) {
    throw new Error('S3 GetObject response has no readable body');
  }
  // 응답 Content-Length 헤더를 이 값으로 정한다. 모르는 크기로 보내지 않고 저장소 장애로 본다.
  if (contentLength === undefined) {
    body.destroy();
    throw new Error('S3 GetObject response has no content length');
  }
  return { stream: body, size: contentLength };
}

function assertSafeKey(key: string): void {
  if (!isSafeKey(key)) throw new Error('Invalid storage key');
}

function isSafeKey(key: string): boolean {
  if (key === '' || key.includes(NUL_CHARACTER)) return false;
  if (key.startsWith('/') || key.startsWith('\\')) return false;
  return !key.split(KEY_SEGMENT_SEPARATORS).includes(PARENT_SEGMENT);
}
