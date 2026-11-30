import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppEnv } from '../../config/env.validation';

/** GitHub가 돌려준 사용자 중 로그인에 필요한 값. id는 숫자 ID를 문자열로 둔다(BigInt 범위). */
export interface GithubUser {
  id: string;
  login: string;
  avatarUrl: string | null;
}

// GitHub와의 서버 간 통신(code 교환·사용자 조회)을 이 인터페이스 뒤에 둔다(M3-02 규약 8).
// 테스트는 이 토큰에 가짜 구현을 넣어 실제 GitHub를 부르지 않는다. 추상 클래스라 DI 토큰으로 바로 쓴다.
export abstract class GithubOAuthClient {
  /** code를 GitHub access token으로 바꾼다. 토큰은 사용자 조회에만 쓰고 저장·로그하지 않는다. */
  abstract exchangeCode(code: string): Promise<string>;
  abstract fetchUser(accessToken: string): Promise<GithubUser>;
}

const GITHUB_CODE_EXCHANGE_URL = 'https://github.com/login/oauth/access_token';
const GITHUB_USER_URL = 'https://api.github.com/user';
// 응답이 오지 않으면 로그인 요청이 끝없이 매달리므로 GitHub 호출마다 시간 제한을 둔다.
const GITHUB_REQUEST_TIMEOUT_MS = 10_000;
const JSON_ACCEPT = 'application/json';
const GITHUB_API_ACCEPT = 'application/vnd.github+json';

// 실패 원인 객체에 요청 내용(code·토큰)이 섞이지 않게 상태 코드만 담은 오류를 던진다.
class GithubRequestError extends Error {
  constructor(step: string, status?: number) {
    super(`GitHub ${step} 요청 실패${status === undefined ? '' : ` (HTTP ${status})`}`);
  }
}

function readString(source: Record<string, unknown>, key: string): string | null {
  const value = source[key];
  return typeof value === 'string' && value !== '' ? value : null;
}

function toGithubUser(body: Record<string, unknown>): GithubUser {
  const { id } = body;
  const login = readString(body, 'login');
  if (!Number.isSafeInteger(id) || login === null) throw new GithubRequestError('user 응답 형식');
  return { id: String(id), login, avatarUrl: readString(body, 'avatar_url') };
}

/** 실제 GitHub OAuth App과 통신하는 기본 구현. */
@Injectable()
export class FetchGithubOAuthClient extends GithubOAuthClient {
  private readonly clientId: string;
  private readonly clientSecret: string;
  private readonly callbackUrl: string;

  constructor(config: ConfigService<AppEnv, true>) {
    super();
    this.clientId = config.get('GITHUB_CLIENT_ID', { infer: true });
    this.clientSecret = config.get('GITHUB_CLIENT_SECRET', { infer: true });
    this.callbackUrl = config.get('GITHUB_CALLBACK_URL', { infer: true });
  }

  async exchangeCode(code: string): Promise<string> {
    const body = await this.requestJson('token', GITHUB_CODE_EXCHANGE_URL, {
      method: 'POST',
      headers: { Accept: JSON_ACCEPT, 'Content-Type': JSON_ACCEPT },
      body: JSON.stringify({
        client_id: this.clientId,
        client_secret: this.clientSecret,
        code,
        redirect_uri: this.callbackUrl,
      }),
    });
    // GitHub는 잘못된 code에도 200과 error 필드를 돌려주므로 토큰 유무로 판단한다.
    const accessToken = readString(body, 'access_token');
    if (accessToken === null) throw new GithubRequestError('token 응답 형식');
    return accessToken;
  }

  async fetchUser(accessToken: string): Promise<GithubUser> {
    const body = await this.requestJson('user', GITHUB_USER_URL, {
      headers: { Accept: GITHUB_API_ACCEPT, Authorization: `Bearer ${accessToken}` },
    });
    return toGithubUser(body);
  }

  private async requestJson(
    step: string,
    url: string,
    init: RequestInit,
  ): Promise<Record<string, unknown>> {
    let response: Response;
    try {
      response = await fetch(url, {
        ...init,
        // 리다이렉트를 따라가면 client_secret·토큰이 든 요청이 다른 곳으로 간다. 3xx는 실패(ok=false)로 처리한다.
        redirect: 'manual',
        signal: AbortSignal.timeout(GITHUB_REQUEST_TIMEOUT_MS),
      });
    } catch {
      throw new GithubRequestError(step);
    }
    if (!response.ok) throw new GithubRequestError(step, response.status);
    const body: unknown = await response.json().catch(() => null);
    if (typeof body !== 'object' || body === null)
      throw new GithubRequestError(`${step} 응답 형식`);
    return body as Record<string, unknown>;
  }
}
