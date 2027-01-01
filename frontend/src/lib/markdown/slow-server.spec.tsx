import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderMarkdown } from './index';

// M5-06b(#89): Shiki는 기본으로 한 줄에 500ms가 넘게 걸리면 그 줄의 나머지를 색칠하지 않는다.
// 서버가 바쁘면 짧은 줄도 넘을 수 있어, 시계만 빠르게 돌려 느린 서버를 흉내 낸다.
const SLOW_STEP_MS = 1_000;

const CODE = [
  '```ts',
  'export function greet(name: string): string {',
  '  return `Hello, ${name}`;',
  '}',
  '```',
].join('\n');

const htmlOf = async (markdown: string) => renderToStaticMarkup(await renderMarkdown(markdown));

afterEach(() => {
  vi.restoreAllMocks();
});

describe('느린 서버의 코드 색', () => {
  it('토큰 하나에 1초가 걸려도 빠를 때와 같은 결과다', async () => {
    const fast = await htmlOf(CODE);
    let now = Date.now();
    vi.spyOn(Date, 'now').mockImplementation(() => (now += SLOW_STEP_MS));

    const slow = await htmlOf(CODE);

    expect(fast).toContain('--shiki-light');
    expect(slow).toBe(fast);
  });
});
