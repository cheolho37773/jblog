import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * 로고 조회 훅(규약 5·13): 키가 200개를 넘으면 나눠 조회하고, 일부만 실패해도 성공한 쪽 로고는 쓴다.
 * 표를 그리지 않고 훅만 본다(행 200여 개를 그리면 느린 러너에서 시간 초과가 난다).
 * - 로고가 있으면 그 로고, 조회는 됐는데 없으면 null, 조회 중이거나 실패한 키는 undefined.
 */

type Result = { ok: true; icons: { key: string; title: string; path: string }[] };
type Reply = Result | { ok: false; reason: string };

const lookupAction = vi.hoisted(() => vi.fn());

vi.mock('server-only', () => ({}));
vi.mock('../actions/tech-icon-actions', () => ({
  lookupTechIconsAction: (keys: string[]) => lookupAction(keys),
}));

const MAX_KEYS = 200;
const iconOf = (key: string) => ({ key, title: key, path: `M${key} 0h1v1z` });
const foundAll = (keys: string[]): Promise<Reply> =>
  Promise.resolve({ ok: true, icons: keys.map(iconOf) });
const keysOf = (count: number) =>
  Array.from({ length: count }, (_, index) => `k${String(index + 1).padStart(3, '0')}`);
const keysPerCall = (): string[][] => lookupAction.mock.calls.map(([keys]) => keys as string[]);

async function renderLookup(keys: string[]) {
  const { useTechIconLookup } = await import(/* @vite-ignore */ './use-tech-icon-lookup');
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(() => useTechIconLookup(keys), { wrapper });
}

beforeEach(() => {
  vi.resetModules();
  lookupAction.mockReset().mockImplementation(foundAll);
});

describe('useTechIconLookup: 나누기 경계', () => {
  it('서로 다른 키 200개는 조회 1번이다', async () => {
    const keys = keysOf(MAX_KEYS);
    const { result } = await renderLookup(keys);

    await waitFor(() => expect(result.current(keys[0]!)).not.toBeUndefined());

    expect(keysPerCall()).toHaveLength(1);
    expect(keysPerCall()[0]).toHaveLength(MAX_KEYS);
  });

  it('201개는 조회 2번이고 각 200개 이하·합치면 전체 키·중복 없음이며 두 조회의 로고가 모두 보인다', async () => {
    const keys = keysOf(MAX_KEYS + 1);
    const { result } = await renderLookup(keys);

    await waitFor(() => expect(result.current(keys[0]!)).not.toBeUndefined());

    const calls = keysPerCall();
    expect(calls).toHaveLength(2);
    for (const sent of calls) expect(sent.length).toBeLessThanOrEqual(MAX_KEYS);
    const all = calls.flat();
    expect(all).toHaveLength(keys.length);
    expect(new Set(all)).toEqual(new Set(keys));
    for (const key of keys) expect(result.current(key)).toEqual(iconOf(key));
  });

  it('같은 키가 여럿이어도 한 번만 보낸다', async () => {
    const { result } = await renderLookup(['k001', 'k001', 'k002']);

    await waitFor(() => expect(result.current('k001')).not.toBeUndefined());

    expect(keysPerCall()).toEqual([['k001', 'k002']]);
  });
});

describe('useTechIconLookup: 일부·전부 실패', () => {
  it('나눈 조회 하나가 실패하면 성공한 키는 로고, 실패한 키는 undefined, 로고가 없는 키는 null이다', async () => {
    const keys = keysOf(MAX_KEYS + 1);
    const missing = keys[0]!;
    lookupAction.mockImplementation((sent: string[]) =>
      sent.includes(keys[MAX_KEYS]!)
        ? Promise.reject(new Error('lookup failed'))
        : Promise.resolve({
            ok: true,
            icons: sent.filter((key) => key !== missing).map(iconOf),
          }),
    );
    const { result } = await renderLookup(keys);

    await waitFor(() => expect(result.current(missing)).toBeNull());

    const failed = new Set(keysPerCall().find((sent) => sent.includes(keys[MAX_KEYS]!)));
    expect(failed.size).toBeGreaterThan(0);
    expect(failed.size).toBeLessThan(keys.length);
    for (const key of keys) {
      if (failed.has(key)) expect(result.current(key), key).toBeUndefined();
      else if (key !== missing) expect(result.current(key), key).toEqual(iconOf(key));
    }
  });

  it.each<[string, () => Promise<unknown>]>([
    ['예외', () => Promise.reject(new Error('lookup failed'))],
    ['ok:false', () => Promise.resolve({ ok: false, reason: 'unauthorized' })],
  ])('모든 조회가 실패하면(%s) 어떤 키도 undefined다', async (_name, reply) => {
    lookupAction.mockImplementation(reply);
    const keys = keysOf(MAX_KEYS + 1);
    const { result } = await renderLookup(keys);

    await waitFor(() => expect(lookupAction.mock.calls.length).toBeGreaterThanOrEqual(2));
    await new Promise((resolve) => setTimeout(resolve, 20));

    for (const key of keys) expect(result.current(key), key).toBeUndefined();
  });
});
