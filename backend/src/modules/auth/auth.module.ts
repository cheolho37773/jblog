import { type DynamicModule, Module } from '@nestjs/common';
import { APP_GUARD, DiscoveryModule } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { AuthMetadataValidator } from '../../common/auth/auth-metadata.validator';
import { InternalKeyVerifier } from '../../common/auth/internal-key.verifier';
import { AdminAuthenticator } from './admin-authenticator.service';
import { AuthController } from './auth.controller';
import { AuthGuard } from './auth.guard';
import { FetchGithubOAuthClient, GithubOAuthClient } from './github-oauth.client';
import { GithubLoginService } from './github-login.service';
import { LoginRecorder } from './login-audit';
import { LOGIN_THROTTLE } from './login-throttler.guard';
import { RefreshSessionService } from './refresh-session.service';
import { SecurityController } from './security.controller';
import { SecurityService } from './security.service';
import { SessionModule } from './session.module';

export interface AuthModuleOptions {
  /** GitHub 통신 구현. 테스트가 가짜를 넣는다(M3-02 규약 8). 없으면 실제 GitHub와 통신한다. */
  githubOAuthClient?: GithubOAuthClient;
}

// 인증 (백엔드 §4.3·§5.6). 글로벌 AuthGuard와 부팅 시 인증 메타데이터 검사도 여기서 등록한다.
@Module({})
export class AuthModule {
  static register(options: AuthModuleOptions = {}): DynamicModule {
    const githubClientProvider = options.githubOAuthClient
      ? { provide: GithubOAuthClient, useValue: options.githubOAuthClient }
      : { provide: GithubOAuthClient, useClass: FetchGithubOAuthClient };
    return {
      module: AuthModule,
      imports: [DiscoveryModule, SessionModule, ThrottlerModule.forRoot([LOGIN_THROTTLE])],
      controllers: [AuthController, SecurityController],
      providers: [
        githubClientProvider,
        GithubLoginService,
        LoginRecorder,
        RefreshSessionService,
        SecurityService,
        AdminAuthenticator,
        InternalKeyVerifier,
        AuthMetadataValidator,
        { provide: APP_GUARD, useClass: AuthGuard },
      ],
    };
  }
}
