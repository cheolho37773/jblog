import type { NestExpressApplication } from '@nestjs/platform-express';
import { relative, resolve, sep } from 'node:path';
import type { ServerResponse } from 'node:http';
import type { AppEnv } from './config/env.validation';

// 시드 글의 커버 이미지(coverImageUrl = /uploads/seed/<파일>)가 개발 환경에서 보이게 하는 정적 서빙 (M2-03 규약 8).
// 운영에서는 Nginx가 /uploads를 맡으므로 이 라우트를 만들지 않는다(호출 측이 production을 걸러 낸다).
const SEED_UPLOAD_ROUTE = '/uploads/seed';
// src/(개발·테스트)와 dist/(빌드) 모두 backend/ 바로 아래라 같은 상대 경로로 닿는다.
const SEED_ASSETS_DIR = resolve(__dirname, '../prisma/seed-assets');

// 전역 prefix(/api)는 컨트롤러 라우트에만 붙으므로 정적 경로는 /api 밖에 놓인다.
// 폴더 밖 경로(..)와 없는 파일은 정적 미들웨어가 넘겨 일반 404로 끝난다.
export function serveSeedAssets(app: NestExpressApplication): void {
  app.useStaticAssets(SEED_ASSETS_DIR, {
    prefix: SEED_UPLOAD_ROUTE,
    // 폴더 목록·index.html·점 파일을 노출하지 않는다.
    index: false,
    dotfiles: 'ignore',
  });
}

// PDF 같은 문서(docs/)는 브라우저에서 바로 열지 않고 내려받게 한다(M3-08 규약 7).
const DOCUMENT_FOLDER = 'docs';

function isDocumentFile(uploadDir: string, filePath: string): boolean {
  return relative(uploadDir, filePath).split(sep)[0] === DOCUMENT_FOLDER;
}

// 업로드한 미디어(UPLOAD_DIR)를 PUBLIC_UPLOAD_BASE_URL 경로로 서빙한다(개발·테스트 전용, M3-08 규약 7).
// 운영은 Nginx가 맡는다. 반드시 serveSeedAssets 뒤에 불러야 /uploads/seed가 먼저 응답한다.
// 공개 URL이 다른 호스트(https://...)면 이 서버가 서빙할 경로가 아니라 건너뛴다.
export function serveUploadedMedia(
  app: NestExpressApplication,
  env: Pick<AppEnv, 'UPLOAD_DIR' | 'PUBLIC_UPLOAD_BASE_URL'>,
): void {
  if (!env.PUBLIC_UPLOAD_BASE_URL.startsWith('/')) return;
  const uploadDir = resolve(env.UPLOAD_DIR);
  app.useStaticAssets(uploadDir, {
    prefix: env.PUBLIC_UPLOAD_BASE_URL,
    index: false,
    dotfiles: 'ignore',
    setHeaders: (response: ServerResponse, filePath: string) => {
      if (isDocumentFile(uploadDir, filePath)) {
        response.setHeader('Content-Disposition', 'attachment');
      }
    },
  });
}
