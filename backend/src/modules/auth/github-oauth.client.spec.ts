import type { ConfigService } from '@nestjs/config';
import type { AppEnv } from '../../config/env.validation';
import { FetchGithubOAuthClient } from './github-oauth.client';

// 같은 종류 점검(M3-04 Codex r1 #1): GitHub 호출이 리다이렉트를 따라가면 client secret·access token 이
// 다른 주소로 갈 수 있다. fetch 를 가짜로 바꿔 리다이렉트 정책을 확인한다. 실제 네트워크는 쓰지 않는다.

const DUMMY_CLIENT_PASS = 'unit-dummy-github-client-pass';
const DUMMY_CONFIG: Record<string, string> = {
  GITHUB_CLIENT_ID: 'unit-dummy-client-id',
  GITHUB_CLIENT_SECRET: DUMMY_CLIENT_PASS,
  GITHUB_CALLBACK_URL: 'http://localhost:3000/api/auth/github/callback',
};
const SAFE_POLICIES = ['manual', 'error'];

describe('FetchGithubOAuthClient 리다이렉트 정책', () => {
  let fetchSpy: jest.SpiedFunction<typeof fetch>;
  let client: FetchGithubOAuthClient;

  beforeEach(() => {
    fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(
        new Response('{}', { status: 302, headers: { Location: 'https://other.example.test/' } }),
      );
    const config = { get: (name: string) => DUMMY_CONFIG[name] } as unknown as ConfigService<
      AppEnv,
      true
    >;
    client = new FetchGithubOAuthClient(config);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('code 교환(client secret 전송)은 리다이렉트를 따라가지 않는다', async () => {
    await expect(client.exchangeCode('code')).rejects.toThrow();

    const init = fetchSpy.mock.calls[0]?.[1];
    expect(SAFE_POLICIES).toContain(init?.redirect);
  });

  it('사용자 조회(access token 전송)는 리다이렉트를 따라가지 않는다', async () => {
    await expect(client.fetchUser('dummy-access')).rejects.toThrow();

    const init = fetchSpy.mock.calls[0]?.[1];
    expect(SAFE_POLICIES).toContain(init?.redirect);
  });
});
