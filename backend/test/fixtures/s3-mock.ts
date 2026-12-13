// MD1-05 S3 저장소 테스트 공용 도구: 더미 S3 설정, 모의 버킷(SDK 모의 객체), 오류 만들기.
// 의존성 가정: @aws-sdk/client-s3(운영), aws-sdk-client-mock(개발). 실제 S3·MinIO·Garage 는 쓰지 않는다(MD1 결정 1).
// Body 는 sdkStreamMixin 대신 일반 Readable 을 쓴다(서비스는 Readable 로만 다룬다. @smithy/util-stream 직접 의존을 피한다).
import { Readable } from 'node:stream';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  NoSuchKey,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { type AwsClientStub, mockClient } from 'aws-sdk-client-mock';

export * from './s3-env';
/** SDK 오류 모양(이름·HTTP 상태)을 가진 오류. message 에 비밀·서명을 담아 로그 유출을 시험할 때 쓴다. */
export function sdkError(name: string, httpStatusCode: number, message = name): Error {
  return Object.assign(new Error(message), { name, $metadata: { httpStatusCode } });
}

export function noSuchKey(): Error {
  return new NoSuchKey({ message: 'The specified key does not exist.', $metadata: {} });
}

export interface StoredBlob {
  body: Buffer;
  contentType: string | undefined;
}

/** 클래스 단위 모의: 이 프로세스의 모든 S3Client.send 를 가로챈다. */
export function mockS3(): AwsClientStub<S3Client> {
  return mockClient(S3Client);
}

/** 메모리 버킷: Put 은 저장, Get 은 조회(없으면 NoSuchKey), Delete 는 삭제(없어도 성공). */
export function installFakeBucket(mock: AwsClientStub<S3Client>): Map<string, StoredBlob> {
  const bucket = new Map<string, StoredBlob>();
  mock.on(PutObjectCommand).callsFake(async (input) => {
    bucket.set(input.Key, { body: Buffer.from(input.Body), contentType: input.ContentType });
    return {};
  });
  mock.on(GetObjectCommand).callsFake(async (input) => {
    const blob = bucket.get(input.Key);
    if (blob === undefined) throw noSuchKey();
    return {
      Body: Readable.from([blob.body]) as never,
      ContentLength: blob.body.length,
      ContentType: blob.contentType,
    };
  });
  mock.on(DeleteObjectCommand).callsFake(async (input) => {
    bucket.delete(input.Key);
    return {};
  });
  return bucket;
}

export async function credentialsOf(client: {
  config: { credentials: () => Promise<{ accessKeyId: string; secretAccessKey: string }> };
}): Promise<{ accessKeyId: string; secretAccessKey: string }> {
  return client.config.credentials();
}
