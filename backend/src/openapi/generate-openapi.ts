import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createApiDocument, createApp } from '../bootstrap';
import { sortKeysDeep } from './sort-keys';

const DUMMY_INTERNAL_KEY = 'openapi-generate-dummy-key';
// 인증 환경변수(M3-02 규약 11)도 필수라 더미를 넣는다. 서명·통신에 쓰이지 않는다(32자 이상 규칙만 맞춘다).
const DUMMY_JWT_SIGNING_VALUE = 'openapi-generate-dummy-jwt-signing-value';
const DUMMY_GITHUB_CLIENT_VALUE = 'openapi-generate-dummy-client-value';

// 문서 출력용 더미 환경값. 서버를 띄우지 않고 DB에도 연결하지 않으므로 비밀값이 아니다.
const OPENAPI_ENV = {
  NODE_ENV: 'development',
  API_PORT: '3000',
  DATABASE_URL: 'postgresql://localhost:5432/openapi_generate',
  INTERNAL_API_KEY: DUMMY_INTERNAL_KEY,
  JWT_ACCESS_SECRET: DUMMY_JWT_SIGNING_VALUE,
  JWT_REFRESH_SECRET: DUMMY_JWT_SIGNING_VALUE,
  GITHUB_CLIENT_ID: 'openapi-generate-dummy-client-id',
  GITHUB_CLIENT_SECRET: DUMMY_GITHUB_CLIENT_VALUE,
  GITHUB_CALLBACK_URL: 'http://localhost:3000/api/auth/github/callback',
  ADMIN_GITHUB_ID: '1',
  WEB_REVALIDATE_URL: 'http://localhost:3000/internal/revalidate',
  REVALIDATE_SECRET: DUMMY_JWT_SIGNING_VALUE,
  // 업로드 환경변수(M3-08)도 필수다. 문서만 만들고 파일은 쓰지 않으므로 폴더는 만들어지지 않는다.
  UPLOAD_DIR: './openapi-generate-uploads',
  PUBLIC_UPLOAD_BASE_URL: '/uploads',
};

const JSON_INDENT = 2;
// dist/openapi/ 또는 src/openapi/에서 backend/ 루트로 올라간다.
const OUTPUT_PATH = join(__dirname, '..', '..', 'openapi.json');

// listen하지 않고 createApp과 같은 모듈 구성으로 문서만 만든다.
async function generateOpenApi(): Promise<void> {
  const app = await createApp(OPENAPI_ENV);
  try {
    const document = sortKeysDeep(createApiDocument(app));
    writeFileSync(OUTPUT_PATH, `${JSON.stringify(document, null, JSON_INDENT)}\n`);
  } finally {
    await app.close();
  }
}

void generateOpenApi();
