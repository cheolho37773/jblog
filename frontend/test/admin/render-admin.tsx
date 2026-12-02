// M3-10 관리자 화면 컴포넌트 테스트 도구: TanStack Query 감싸기, 이동 기록 모으기.
// 관리자 화면은 @tanstack/react-query(프론트 §2)를 쓴다(지시서 규약 8). 테스트는 자체 QueryClientProvider로 감싼다.
// 구현이 레이아웃 안에 자기 Provider를 두어도 안쪽 Provider가 쓰이므로 결과는 같다.
import { createElement, Suspense, type ComponentType, type ReactNode } from 'react';
import type { Mock } from 'vitest';

type QueryClientLike = object;
type QueryModule = {
  QueryClient: new (options?: unknown) => QueryClientLike;
  QueryClientProvider: ComponentType<{ client: QueryClientLike; children?: ReactNode }>;
};

/** 테스트마다 새 QueryClient(재시도 없음, 캐시 공유 없음)로 감싸는 함수를 만든다. */
export async function createQueryWrapper(): Promise<(node: ReactNode) => ReactNode> {
  // 구현 단계에서 frontend-dev가 의존성을 추가한다. 아직 없으면 여기서 "모듈 없음"으로 실패한다.
  const moduleName = '@tanstack/react-query';
  const query = (await import(/* @vite-ignore */ moduleName)) as QueryModule;
  const client = new query.QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } },
  });
  return (node) =>
    createElement(
      query.QueryClientProvider,
      { client },
      createElement(Suspense, { fallback: null }, node),
    );
}

export interface RouterMock {
  push: Mock;
  replace: Mock;
  refresh: Mock;
  prefetch: Mock;
  back: Mock;
  forward: Mock;
}

const toPath = (target: unknown): string => {
  const url = new URL(String(target), 'http://localhost:3000');
  return `${url.pathname}${url.search}`;
};

const firstArgs = (mock: Mock): string[] => mock.mock.calls.map((call) => toPath(call[0]));

/** 라우터(push·replace)와 window.location(href·assign·replace)으로 요청한 이동을 모두 모은다. */
export function navigatedPaths(router: RouterMock, locationVisits: string[]): string[] {
  return [...firstArgs(router.replace), ...firstArgs(router.push), ...locationVisits];
}

/** replace 방식(router.replace·location.replace)으로 요청한 이동만 모은다. */
export function replacedPaths(router: RouterMock, locationReplaced: string[]): string[] {
  return [...firstArgs(router.replace), ...locationReplaced];
}

export const pathnameOf = (path: string): string => new URL(path, 'http://localhost:3000').pathname;

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
