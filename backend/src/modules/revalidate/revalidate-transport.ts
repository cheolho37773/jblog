import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppEnv } from '../../config/env.validation';
import { REVALIDATE_SEND_TIMEOUT_MS } from './revalidate.constants';

// web 서버로 "이 태그의 캐시를 지워라"를 보내는 통로. 테스트는 이 토큰에 가짜 구현을 넣는다(M3-04 규약 3).
export abstract class RevalidateTransport {
  /** 2xx가 아니면 throw한다. 오류 메시지에는 비밀값·요청 헤더를 담지 않는다. */
  abstract send(tags: string[]): Promise<void>;
}

const AUTH_HEADER_NAME = 'x-revalidate-secret';

// 실패 원인 객체(fetch의 cause)에는 요청 정보가 섞일 수 있어, 상태 코드나 오류 종류만 담은 메시지를 던진다.
export class RevalidateSendError extends Error {
  constructor(
    reason: string,
    readonly statusCode?: number,
  ) {
    super(`캐시 갱신 요청 실패: ${reason}`);
  }
}

@Injectable()
export class FetchRevalidateTransport extends RevalidateTransport {
  private readonly url: string;
  private readonly secret: string;

  constructor(config: ConfigService<AppEnv, true>) {
    super();
    this.url = config.get('WEB_REVALIDATE_URL', { infer: true });
    this.secret = config.get('REVALIDATE_SECRET', { infer: true });
  }

  async send(tags: string[]): Promise<void> {
    const response = await this.post(tags);
    if (!response.ok) throw new RevalidateSendError(`HTTP ${response.status}`, response.status);
  }

  private async post(tags: string[]): Promise<Response> {
    try {
      return await fetch(this.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', [AUTH_HEADER_NAME]: this.secret },
        body: JSON.stringify({ tags }),
        // 리다이렉트를 따라가면 비밀 헤더가 다른 곳으로 갈 수 있다. 3xx는 응답 그대로 받아 실패(ok=false)로 처리한다.
        redirect: 'manual',
        signal: AbortSignal.timeout(REVALIDATE_SEND_TIMEOUT_MS),
      });
    } catch (error) {
      throw new RevalidateSendError(describeNetworkError(error));
    }
  }
}

function describeNetworkError(error: unknown): string {
  if (error instanceof Error && error.name === 'TimeoutError') return '응답 시간 초과';
  return '연결 실패';
}
