// M3-10 단위·컴포넌트 테스트용 브라우저 모의 도구(fetch·Request·location·BroadcastChannel·Web Locks·<dialog>).
// jsdom에는 상대 주소 Request, Web Locks, <dialog>.showModal이 없고, location은 바꿀 수 없다. 테스트 쪽에서만 흉내 낸다.
// 구현은 브라우저 표준 API(fetch·Request·window.location·navigator.locks·BroadcastChannel·HTMLDialogElement)만 쓴다고 본다.
import { vi } from 'vitest';

/** jsdom 기본 주소(vitest jsdom 환경의 window.location.origin). */
export const TEST_ORIGIN = 'http://localhost:3000';

const CSRF_HEADER = 'x-requested-with';

// ───────────────────────── fetch·Request ─────────────────────────

export interface RecordedCall {
  /** 경로+쿼리(예: /api/auth/me). */
  path: string;
  method: string;
  credentials: string | undefined;
  headers: Headers;
  /** 요청 본문 문자열(M3-11). 응답을 정하기 전에 채운다. 본문이 없으면 undefined. */
  body?: string;
  /** 요청 본문 바이트(M3-11 판정 6). 바이너리(멀티파트 파일)가 글자 변환으로 깨지지 않았는지 볼 때 쓴다. */
  bodyBytes?: Uint8Array;
}

function mergedHeaders(fromRequest: Request | undefined, init?: RequestInit): Headers {
  const headers = new Headers(fromRequest?.headers);
  new Headers(init?.headers).forEach((value, name) => headers.set(name, value));
  return headers;
}

/** fetch(input, init)를 같은 모양으로 정리한다. Request로 오든 문자열+init으로 오든 같은 값이 나온다. */
export function recordCall(input: RequestInfo | URL, init?: RequestInit): RecordedCall {
  const fromRequest = input instanceof Request ? input : undefined;
  const url = new URL(fromRequest ? fromRequest.url : String(input), TEST_ORIGIN);
  const method = init?.method ?? fromRequest?.method ?? 'GET';
  return {
    path: `${url.pathname}${url.search}`,
    method: method.toUpperCase(),
    credentials: init?.credentials ?? fromRequest?.credentials,
    headers: mergedHeaders(fromRequest, init),
  };
}

/** 본문을 JSON으로 읽는다(M3-11). 본문이 없으면 undefined. */
export function bodyJsonOf(call: RecordedCall): Record<string, unknown> | undefined {
  return call.body === undefined || call.body === '' ? undefined : JSON.parse(call.body);
}

// Request로 오면 사본에서, init으로 오면 문자열 본문을 그대로 읽는다(원 Request의 본문은 소비하지 않는다).
async function readBodyBytes(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Uint8Array | undefined> {
  if (typeof init?.body === 'string') return new TextEncoder().encode(init.body);
  if (!(input instanceof Request) || input.body === null) return undefined;
  return new Uint8Array(await input.clone().arrayBuffer());
}

export const hasCsrfHeader = (call: RecordedCall): boolean =>
  call.headers.get(CSRF_HEADER) === 'jblog';

export type Responder = (call: RecordedCall) => Response | Promise<Response>;

export function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export function emptyResponse(status: number): Response {
  return new Response(null, { status });
}

export function errorResponse(status: number, code: string): Response {
  return jsonResponse(status, {
    statusCode: status,
    code,
    message: code,
    path: '/',
    timestamp: new Date(0).toISOString(),
  });
}

/** 끝나지 않는 응답(확인 중 상태를 보려고 쓴다). */
export const pendingForever = (): Promise<Response> => new Promise<Response>(() => {});

// 상대 주소를 받는 Request. 브라우저처럼 문서 주소 기준으로 해석한다(jsdom의 Node Request는 상대 주소를 거부한다).
class RelativeRequest extends Request {
  constructor(input: RequestInfo | URL, init?: RequestInit) {
    const resolved = typeof input === 'string' ? new URL(input, TEST_ORIGIN).href : input;
    super(resolved, init);
  }
}

export interface HttpMock {
  /** 지금까지 받은 요청(테스트마다 reset). */
  calls: RecordedCall[];
  respondWith(responder: Responder): void;
  reset(): void;
  callsTo(path: string, method?: string): RecordedCall[];
}

/**
 * 전역 fetch·Request를 바꾼다. openapi-fetch는 createClient 시점의 전역 fetch·Request를 잡아 두므로
 * 구현 모듈을 import하기 전에(파일 최상단에서) 한 번 부르고, 응답은 respondWith로 테스트마다 바꾼다.
 */
export function installHttpMock(): HttpMock {
  const calls: RecordedCall[] = [];
  let responder: Responder = () => errorResponse(500, 'NO_RESPONDER');
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const call = recordCall(input, init);
    calls.push(call);
    call.bodyBytes = await readBodyBytes(input, init);
    call.body = call.bodyBytes && new TextDecoder().decode(call.bodyBytes);
    return responder(call);
  });
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('Request', RelativeRequest);
  return {
    calls,
    respondWith(next) {
      responder = next;
    },
    reset() {
      calls.length = 0;
      responder = () => errorResponse(500, 'NO_RESPONDER');
    },
    callsTo(path, method) {
      return calls.filter(
        (call) => call.path.split('?')[0] === path && (!method || call.method === method),
      );
    },
  };
}

// ───────────────────────── window.location ─────────────────────────

export interface LocationMock {
  /** href 대입·assign·replace로 이동을 요청한 주소(경로+쿼리로 정리). */
  visits: string[];
  /** 그중 location.replace로 요청한 이동. */
  replaced: string[];
  restore(): void;
}

const toPath = (target: string | URL): string => {
  const url = new URL(String(target), TEST_ORIGIN);
  return `${url.pathname}${url.search}`;
};

/** window.location을 바꿔 이동 요청을 기록한다. 실제 이동은 하지 않는다. */
export function mockLocation(currentPath: string): LocationMock {
  const original = Object.getOwnPropertyDescriptor(window, 'location');
  const current = new URL(currentPath, TEST_ORIGIN);
  const visits: string[] = [];
  const replaced: string[] = [];
  const visit = (target: string | URL) => visits.push(toPath(target));
  const replaceWith = (target: string | URL) => {
    visit(target);
    replaced.push(toPath(target));
  };
  const fake = {
    get href() {
      return current.href;
    },
    set href(target: string) {
      visit(target);
    },
    origin: current.origin,
    protocol: current.protocol,
    host: current.host,
    hostname: current.hostname,
    port: current.port,
    pathname: current.pathname,
    search: current.search,
    hash: current.hash,
    assign: vi.fn(visit),
    replace: vi.fn(replaceWith),
    reload: vi.fn(),
    toString: () => current.href,
  };
  Object.defineProperty(window, 'location', { configurable: true, get: () => fake });
  return {
    visits,
    replaced,
    restore() {
      if (original) Object.defineProperty(window, 'location', original);
    },
  };
}

// ───────────────────────── BroadcastChannel ─────────────────────────

type MessageListener = (event: MessageEvent) => void;

/** 같은 이름의 채널끼리 메시지를 주고받지 않는 가짜. 다른 탭의 알림은 deliver로 직접 넣는다. */
export class FakeBroadcastChannel {
  static instances: FakeBroadcastChannel[] = [];

  readonly name: string;
  onmessage: MessageListener | null = null;
  readonly posted: unknown[] = [];
  private readonly listeners = new Set<MessageListener>();

  constructor(name: string) {
    this.name = name;
    FakeBroadcastChannel.instances.push(this);
  }

  postMessage(message: unknown): void {
    this.posted.push(message);
  }

  addEventListener(type: string, listener: MessageListener): void {
    if (type === 'message') this.listeners.add(listener);
  }

  removeEventListener(type: string, listener: MessageListener): void {
    if (type === 'message') this.listeners.delete(listener);
  }

  close(): void {
    this.listeners.clear();
    this.onmessage = null;
  }

  /** 다른 탭이 보낸 메시지가 도착한 것처럼 이 채널의 수신기를 부른다. */
  receive(message: unknown): void {
    const event = new MessageEvent('message', { data: message });
    this.onmessage?.(event);
    this.listeners.forEach((listener) => listener(event));
  }

  /** 이 이름의 모든 채널에 다른 탭의 메시지를 넣는다. */
  static deliver(name: string, message: unknown): void {
    FakeBroadcastChannel.instances
      .filter((channel) => channel.name === name)
      .forEach((channel) => channel.receive(message));
  }

  static postedOn(name: string): unknown[] {
    return FakeBroadcastChannel.instances
      .filter((channel) => channel.name === name)
      .flatMap((channel) => channel.posted);
  }
}

export function installFakeBroadcastChannel(): void {
  FakeBroadcastChannel.instances = [];
  vi.stubGlobal('BroadcastChannel', FakeBroadcastChannel);
}

// ───────────────────────── Web Locks ─────────────────────────

type LockCallback = (lock: unknown) => unknown;

export interface FakeLocks {
  /** request로 요청된 잠금 이름(순서대로). */
  requestedNames: string[];
  /** ifAvailable로 시도했다가 잠금이 없어 null을 받은 횟수. */
  unavailableCount(): number;
  /** 다른 탭이 잠금을 쥔 것처럼 막는다. 돌려준 함수를 부르면 푼다. */
  holdAsOtherTab(name: string): () => void;
  uninstall(): void;
}

const lockOptionsOf = (rest: unknown[]): { ifAvailable?: boolean } =>
  rest.length > 1 && typeof rest[0] === 'object' && rest[0] !== null
    ? (rest[0] as { ifAvailable?: boolean })
    : {};

/**
 * 이름별로 한 번에 하나만 실행하는 navigator.locks.request 흉내(같은 navigator를 쓰는 모든 모듈 인스턴스가 공유).
 * `{ ifAvailable: true }`면 표준처럼 잠금이 쥐어져 있거나 기다리는 요청이 있을 때 콜백을 null로 바로 부른다.
 */
export function installFakeLocks(): FakeLocks {
  const tails = new Map<string, Promise<unknown>>();
  const pendingCount = new Map<string, number>();
  const requestedNames: string[] = [];
  let unavailable = 0;
  // 대기열에 넣는 순간(동기) 개수를 올려, 같은 틱에 온 ifAvailable 요청도 "잠금 있음"을 본다.
  const enqueue = (name: string, run: () => Promise<unknown>) => {
    pendingCount.set(name, (pendingCount.get(name) ?? 0) + 1);
    const previous = tails.get(name) ?? Promise.resolve();
    const result = previous
      .then(run, run)
      .finally(() => pendingCount.set(name, (pendingCount.get(name) ?? 1) - 1));
    tails.set(
      name,
      result.catch(() => undefined),
    );
    return result;
  };
  const request = (name: string, ...rest: unknown[]) => {
    requestedNames.push(name);
    const callback = rest[rest.length - 1] as LockCallback;
    if (lockOptionsOf(rest).ifAvailable && (pendingCount.get(name) ?? 0) > 0) {
      unavailable += 1;
      return Promise.resolve().then(() => callback(null));
    }
    return enqueue(name, async () => callback({ name, mode: 'exclusive' }));
  };
  Object.defineProperty(navigator, 'locks', { configurable: true, value: { request } });
  return {
    requestedNames,
    unavailableCount: () => unavailable,
    holdAsOtherTab(name) {
      let release: () => void = () => {};
      const held = new Promise<void>((resolve) => (release = resolve));
      void enqueue(name, () => held);
      return release;
    },
    uninstall() {
      Reflect.deleteProperty(navigator, 'locks');
    },
  };
}

// ───────────────────────── <dialog> ─────────────────────────

/**
 * jsdom에는 showModal·close가 없다. 열림 상태(open 속성)와 close 이벤트만 흉내 낸다.
 * 포커스 이동·Esc 닫기는 실제 브라우저(풀스택 E2E)에서 확인한다.
 */
export function polyfillDialog(): void {
  const proto = HTMLDialogElement.prototype as HTMLDialogElement & Record<string, unknown>;
  if (typeof proto.showModal === 'function') return;
  proto.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  proto.show = function show(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  proto.close = function close(this: HTMLDialogElement, returnValue?: string) {
    if (!this.hasAttribute('open')) return;
    if (returnValue !== undefined) this.returnValue = returnValue;
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
}
