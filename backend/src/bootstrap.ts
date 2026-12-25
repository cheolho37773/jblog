import { type INestApplication, RequestMethod, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, type OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet, { type HelmetOptions } from 'helmet';
import { Logger } from 'nestjs-pino';
import { AppModule, type AppModuleOptions } from './app.module';
import { ACCESS_COOKIE_NAME } from './common/http/admin-api.decorators';
import { GLOBAL_PREFIX } from './common/http/global-prefix';
import { requestIdMiddleware } from './common/logging/logger.options';
import { createValidationFailedException } from './common/errors/validation-failed';
import { type AppEnv, validateEnv } from './config/env.validation';
import { serveSeedAssets } from './dev-static-assets';

export type CreateAppOptions = AppModuleOptions;

// 내부 API(/internal/*)는 프론트 서버만 부르는 경로라 공개 API(/api)와 prefix를 나눈다.
// 그래야 /api/internal/*가 404가 되고, 문서 경로도 /internal/posts/{slug}로 나온다(백엔드 §4.5).
// /uploads/*는 브라우저가 URL로 바로 읽는 파일 경로라 마찬가지로 /api 밖에 둔다. 운영 Ingress가 /uploads를 backend로 보낸다(개요 §6-a).
const PREFIX_EXCLUDED_ROUTES = [
  { path: 'internal/posts/:slug', method: RequestMethod.GET },
  { path: 'internal/projects/:slug', method: RequestMethod.GET },
  { path: 'uploads/{*key}', method: RequestMethod.GET },
  { path: 'uploads/{*key}', method: RequestMethod.HEAD },
];
const SWAGGER_PATH = `${GLOBAL_PREFIX}/docs`;

// 앞단 프록시(Nginx) 한 단계만 믿는다. req.ip가 X-Forwarded-For의 클라이언트 IP가 된다(백엔드 §5.2).
// 로그인 시도 제한·LoginAudit의 IP 해시가 이 값을 쓴다.
const TRUSTED_PROXY_HOPS = 1;

// JSON·urlencoded 본문 한도. 긴 글(contentMd 최대 200,000자, 한글 약 600KB)이 저장되도록 Express 기본 100KB를 올린다.
// 멀티파트 업로드 한도(10MB, 백엔드 §5.5)는 이 설정과 별개로 업로드 인터셉터가 맡는다(백엔드 §9).
const REQUEST_BODY_LIMIT = '1mb';

const API_TITLE = 'jblog API';
const API_VERSION = '1.0.0';

// /api/docs와 backend/openapi.json(openapi:generate)이 같은 문서 정보를 쓰도록 한 곳에서 만든다.
export function createApiDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle(API_TITLE)
    .setVersion(API_VERSION)
    // 관리자 API가 요구하는 액세스 토큰 쿠키. 실제 검증은 인증 가드가 한다(M3-02).
    // 세 번째 인자(스킴 등록명)를 ApiCookieAuth가 참조하는 이름과 같게 해야 문서 참조가 끊기지 않는다.
    .addCookieAuth(
      ACCESS_COOKIE_NAME,
      { type: 'apiKey', in: 'cookie', name: ACCESS_COOKIE_NAME },
      ACCESS_COOKIE_NAME,
    )
    .build();
  return SwaggerModule.createDocument(app, config);
}

function setupSwagger(app: INestApplication): void {
  SwaggerModule.setup(SWAGGER_PATH, app, createApiDocument(app));
}

// helmet 기본 CSP의 upgrade-insecure-requests는 운영(HTTPS 전제)에서만 둔다.
// Safari(WebKit)는 localhost에도 이 지시어를 적용해 http://localhost의 Swagger UI 정적 파일을
// https://로 요청하다 TLS 오류로 흰 화면이 된다(Issue #37). null은 helmet 기본 지시어를 뺀다는 뜻이다.
export function createHelmetOptions(env: AppEnv): HelmetOptions {
  if (env.NODE_ENV === 'production') return {};
  return {
    contentSecurityPolicy: { directives: { 'upgrade-insecure-requests': null } },
  };
}

function applyHttpSettings(app: NestExpressApplication, env: AppEnv): void {
  app.set('trust proxy', TRUSTED_PROXY_HOPS);
  app.useBodyParser('json', { limit: REQUEST_BODY_LIMIT });
  app.useBodyParser('urlencoded', { limit: REQUEST_BODY_LIMIT, extended: true });
  app.use(requestIdMiddleware);
  app.use(helmet(createHelmetOptions(env)));
  // 인증 쿠키(jb_at·jb_rt·jb_oauth_state)를 읽는다. 서명 쿠키는 쓰지 않아 서명 값을 넘기지 않는다.
  app.use(cookieParser());
  app.setGlobalPrefix(GLOBAL_PREFIX, { exclude: PREFIX_EXCLUDED_ROUTES });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      exceptionFactory: createValidationFailedException,
    }),
  );
  app.enableShutdownHooks();
  // 운영에서는 API 구조를 노출하지 않는다(규약 6).
  if (env.NODE_ENV !== 'production') setupSwagger(app);
  // 시드 커버 이미지는 개발·테스트에서만 정적으로 서빙한다. 운영은 키 형식 밖이라 업로드 라우트가 404로 답한다.
  // 이 미들웨어는 컨트롤러 라우트(init 때 등록)보다 먼저 걸려 /uploads/seed/*가 먼저 응답한다.
  if (env.NODE_ENV !== 'production') serveSeedAssets(app);
}

// listen하지 않는다. 호출 측(main.ts, 테스트)이 init()/listen()을 고른다.
export async function createApp(
  rawEnv: Record<string, unknown>,
  options: CreateAppOptions = {},
): Promise<INestApplication> {
  const env = validateEnv(rawEnv);
  const app = await NestFactory.create<NestExpressApplication>(AppModule.register(env, options), {
    bufferLogs: true,
  });
  app.useLogger(app.get(Logger));
  applyHttpSettings(app, env);
  return app;
}
