import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppEnv } from '../../config/env.validation';
import type { SessionTokens } from './auth-cookies';
import { type GithubUser, GithubOAuthClient } from './github-oauth.client';
import { type LoginClient, LoginRecorder } from './login-audit';

const GITHUB_AUTHORIZE_URL = 'https://github.com/login/oauth/authorize';
// 허용 목록 판정에 숫자 ID만 필요하다. 이메일·레포 권한은 받지 않는다(접근 통제 04 §1.3).
const GITHUB_SCOPE = 'read:user';
// state 랜덤 길이. 추측할 수 없도록 256bit로 둔다(M3-02 규약 5).
const OAUTH_STATE_BYTES = 32;
const GITHUB_ID_PATTERN = /^[1-9]\d*$/;

// 콜백 결과에 따른 이동 위치(프론트 로그인 화면이 error 값으로 문구를 고른다). 상대 경로라 같은 오리진으로 간다.
export const LOGIN_REDIRECTS = {
  success: '/admin',
  notAllowed: '/admin/login?error=not_allowed',
  failed: '/admin/login?error=failed',
} as const;

export interface LoginStart {
  state: string;
  authorizeUrl: string;
}

export interface GithubCallbackInput {
  /** 콜백 쿼리 원본. GitHub가 code·state 대신 error를 보낼 수 있어 검증 전 값을 받는다(M3-02 판정 1). */
  query: Record<string, unknown>;
  stateCookie: string | undefined;
  client: LoginClient;
}

export interface LoginOutcome {
  location: string;
  /** 허용된 계정으로 로그인했을 때만 있다. */
  session?: SessionTokens;
}

function singleQueryValue(query: Record<string, unknown>, key: string): string | null {
  const value = query[key];
  return typeof value === 'string' && value !== '' ? value : null;
}

// 길이가 달라도 비교 시간이 같도록 해시끼리 상수 시간 비교한다.
function sameSecret(left: string, right: string): boolean {
  const digest = (value: string) => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(left), digest(right));
}

// GitHub OAuth 로그인 (백엔드 §4.3, 접근 통제 04 §1.3, M3-02 규약 5·6).
// 계정은 허용 목록(ADMIN_GITHUB_ID)에 있는 GitHub 계정이 처음 로그인할 때만 만든다. 회원가입 경로는 없다.
@Injectable()
export class GithubLoginService {
  private readonly clientId: string;
  private readonly callbackUrl: string;
  private readonly adminGithubId: string;

  constructor(
    private readonly github: GithubOAuthClient,
    private readonly recorder: LoginRecorder,
    config: ConfigService<AppEnv, true>,
  ) {
    this.clientId = config.get('GITHUB_CLIENT_ID', { infer: true });
    this.callbackUrl = config.get('GITHUB_CALLBACK_URL', { infer: true });
    this.adminGithubId = config.get('ADMIN_GITHUB_ID', { infer: true });
  }

  start(): LoginStart {
    const state = randomBytes(OAUTH_STATE_BYTES).toString('base64url');
    const url = new URL(GITHUB_AUTHORIZE_URL);
    url.searchParams.set('client_id', this.clientId);
    url.searchParams.set('redirect_uri', this.callbackUrl);
    url.searchParams.set('scope', GITHUB_SCOPE);
    url.searchParams.set('state', state);
    return { state, authorizeUrl: url.toString() };
  }

  async complete(input: GithubCallbackInput): Promise<LoginOutcome> {
    const { client } = input;
    // state를 확인하기 전에는 GitHub와 통신하지 않는다. 다른 사이트가 만든 콜백으로 로그인시키는 것(CSRF)을 막는다.
    const code = this.verifiedCode(input);
    if (code === null) return this.fail(client);

    const githubUser = await this.fetchGithubUser(code);
    if (githubUser === null) return this.fail(client);

    const identity = {
      githubId: githubUser.id,
      githubLogin: githubUser.login,
      avatarUrl: githubUser.avatarUrl,
    };
    if (githubUser.id !== this.adminGithubId) {
      await this.recorder.recordDenied(client, identity);
      return { location: LOGIN_REDIRECTS.notAllowed };
    }
    return {
      location: LOGIN_REDIRECTS.success,
      session: await this.recorder.signIn(client, identity),
    };
  }

  // GitHub가 error(사용자 취소 등)로 돌려보냈거나 state가 없거나 다르면 null.
  private verifiedCode({ query, stateCookie }: GithubCallbackInput): string | null {
    const state = singleQueryValue(query, 'state');
    const code = singleQueryValue(query, 'code');
    if (singleQueryValue(query, 'error') !== null) return null;
    if (!state || !stateCookie || !sameSecret(state, stateCookie)) return null;
    return code;
  }

  // 통신 실패와 예상 밖 응답을 같은 실패로 본다. access token은 이 함수 밖으로 나가지 않는다.
  private async fetchGithubUser(code: string): Promise<GithubUser | null> {
    try {
      const accessToken = await this.github.exchangeCode(code);
      const user = await this.github.fetchUser(accessToken);
      return GITHUB_ID_PATTERN.test(user.id) ? user : null;
    } catch {
      return null;
    }
  }

  private async fail(client: LoginClient): Promise<LoginOutcome> {
    await this.recorder.recordFailure(client);
    return { location: LOGIN_REDIRECTS.failed };
  }
}
