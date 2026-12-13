// MD1-05 S3 테스트용 더미 설정 값(SDK 를 불러오지 않는다: 설정 e2e 가 SDK 없이도 돌도록 분리).
// 명백한 더미 값. 실제 형식(AKIA…)을 쓰지 않는다.
export const RW_ACCESS_ID = 'test-rw-access-id';
export const RW_CREDENTIAL_VALUE = 'test-rw-credential-value';
export const RO_ACCESS_ID = 'test-ro-access-id';
export const RO_CREDENTIAL_VALUE = 'test-ro-credential-value';
export const ALL_CREDENTIAL_STRINGS = [
  RW_ACCESS_ID,
  RW_CREDENTIAL_VALUE,
  RO_ACCESS_ID,
  RO_CREDENTIAL_VALUE,
];

export const TEST_S3_ENDPOINT = 'http://s3.test.invalid:9000';
export const TEST_S3_REGION = 'test-region-1';
export const TEST_S3_BUCKET = 'jblog-test-bucket';

/** MEDIA_STORAGE=s3 일 때 필수인 환경변수 이름 7개와 더미 값. */
export const S3_REQUIRED_ENV: Readonly<Record<string, string>> = {
  S3_ENDPOINT: TEST_S3_ENDPOINT,
  S3_REGION: TEST_S3_REGION,
  S3_BUCKET: TEST_S3_BUCKET,
  S3_RW_ACCESS_KEY_ID: RW_ACCESS_ID,
  S3_RW_SECRET_ACCESS_KEY: RW_CREDENTIAL_VALUE,
  S3_RO_ACCESS_KEY_ID: RO_ACCESS_ID,
  S3_RO_SECRET_ACCESS_KEY: RO_CREDENTIAL_VALUE,
};

export function s3Env(): Record<string, string> {
  return { MEDIA_STORAGE: 's3', ...S3_REQUIRED_ENV };
}
