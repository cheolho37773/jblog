import { type DynamicModule, Module, type ModuleMetadata } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER } from '@nestjs/core';
import { LoggerModule } from 'nestjs-pino';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { createLoggerParams } from './common/logging/logger.options';
import type { AppEnv } from './config/env.validation';
import { AdminPostsModule } from './modules/admin-posts/admin-posts.module';
import { AuthModule } from './modules/auth/auth.module';
import type { GithubOAuthClient } from './modules/auth/github-oauth.client';
import { HealthModule } from './modules/health/health.module';
import { MediaModule } from './modules/media/media.module';
import { PostsModule } from './modules/posts/posts.module';
import { ReactionsModule } from './modules/reactions/reactions.module';
import { RevalidateModule } from './modules/revalidate/revalidate.module';
import { SiteMenusModule } from './modules/site-menus/site-menus.module';
import { PortfolioModule } from './modules/portfolio/portfolio.module';
import { SiteSettingsModule } from './modules/site-settings/site-settings.module';
import type { RevalidateTransport } from './modules/revalidate/revalidate-transport';
import { PrismaModule } from './prisma/prisma.module';

export type ModuleImports = NonNullable<ModuleMetadata['imports']>;

export interface AppModuleOptions {
  imports?: ModuleImports;
  logStream?: NodeJS.WritableStream;
  /** GitHub 통신 구현을 바꾼다(테스트용 가짜, M3-02 규약 8). */
  githubOAuthClient?: GithubOAuthClient;
  /** 캐시 갱신 web 전송 구현을 바꾼다(테스트용 가짜, M3-04 규약 3). */
  revalidateTransport?: RevalidateTransport;
}

// 테스트 세션 발급·데이터 초기화 모듈은 NODE_ENV=test에서만 불러온다(접근 통제 04 §1.6, M3-02 규약 12).
// 정적 import면 운영 앱에도 모듈이 실리므로, 조건을 확인한 뒤에만 require한다.
function testOnlyImports(env: AppEnv): ModuleImports {
  if (env.NODE_ENV !== 'test') return [];
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- 운영·개발에서 불러오지 않으려는 조건부 로드
  const { TestAuthModule } = require('./modules/test-auth/test-auth.module') as {
    TestAuthModule: NonNullable<ModuleImports[number]>;
  };
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- 위와 같은 이유
  const { TestSupportModule } = require('./modules/test-support/test-support.module') as {
    TestSupportModule: NonNullable<ModuleImports[number]>;
  };
  return [TestAuthModule, TestSupportModule];
}

@Module({})
export class AppModule {
  // 검증이 끝난 환경값을 받아 구성한다. 주변 process.env에 의존하지 않기 위해
  // ConfigModule은 환경변수·.env 파일을 읽지 않고 이 값만 싣는다.
  static register(env: AppEnv, options: AppModuleOptions = {}): DynamicModule {
    return {
      module: AppModule,
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          ignoreEnvVars: true,
          load: [() => ({ ...env })],
        }),
        LoggerModule.forRoot(createLoggerParams(env, options.logStream)),
        PrismaModule,
        HealthModule,
        PostsModule,
        AuthModule.register({ githubOAuthClient: options.githubOAuthClient }),
        AdminPostsModule,
        MediaModule,
        SiteMenusModule,
        SiteSettingsModule,
        PortfolioModule,
        ReactionsModule,
        RevalidateModule.register({ revalidateTransport: options.revalidateTransport }),
        ...testOnlyImports(env),
        ...(options.imports ?? []),
      ],
      providers: [{ provide: APP_FILTER, useClass: AllExceptionsFilter }],
    };
  }
}
