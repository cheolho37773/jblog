// @vitest-environment node
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderPostShareImage } from './render-post-share-image';
import { SHARE_IMAGE_COLORS, titleLayoutOf } from './PostShareImage';

const PNG_WIDTH_OFFSET = 16;
const PNG_HEIGHT_OFFSET = 20;
const originalFetch = globalThis.fetch;
const externalFetch = vi.fn();

async function renderToPng(title: string, categoryName: string | null = 'Backend') {
  const response = await renderPostShareImage({ title, categoryName });
  if (!response) throw new Error('이미지가 만들어지지 않았다');
  return { response, png: Buffer.from(await response.arrayBuffer()) };
}

// next/og는 글꼴에 없는 글자를 만나면 Google Fonts·jsDelivr에 요청한다. 한 번이라도 부르면 실패로 본다.
beforeEach(() => {
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    if (!String(input).startsWith('http')) return originalFetch(input, init);
    externalFetch(String(input));
    return Promise.reject(new Error('외부 요청 금지'));
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('renderPostShareImage', () => {
  it.each([
    ['한글 제목', '캐시가 갱신되지 않을 때 확인할 것'],
    ['아주 긴 제목', '마이그레이션을 안전하게 정리한 과정 '.repeat(12)],
    ['띄어쓰기 없는 긴 제목', 'a'.repeat(200)],
    ['이모지·한자·일본어', '배포 🚀 漢字 ひらがな 👩‍💻 1️⃣ ❤️ 기록'],
    ['태그처럼 보이는 제목', '</script><script>alert(1)</script>'],
  ])('%s: 1200×630 PNG이고 외부 요청이 없다', async (_label, title) => {
    const { response, png } = await renderToPng(title);

    expect(response.headers.get('content-type')).toBe('image/png');
    expect(png.readUInt32BE(PNG_WIDTH_OFFSET)).toBe(1200);
    expect(png.readUInt32BE(PNG_HEIGHT_OFFSET)).toBe(630);
    expect(externalFetch).not.toHaveBeenCalled();
  });

  it('제목과 카테고리가 그림에 들어간다(바꾸면 그림이 달라진다)', async () => {
    const base = await renderToPng('제목 하나');

    expect((await renderToPng('제목 둘')).png.equals(base.png)).toBe(false);
    expect((await renderToPng('제목 하나', 'Frontend')).png.equals(base.png)).toBe(false);
    expect((await renderToPng('제목 하나', null)).png.equals(base.png)).toBe(false);
  });

  it('글꼴에 없는 글자만 빠진다', async () => {
    const plain = await renderToPng('배포 기록');

    expect((await renderToPng('배포 🚀 기록')).png.equals(plain.png)).toBe(true);
    expect((await renderToPng('배포 기록', 'Backend 🚀')).png.equals(plain.png)).toBe(true);
  });

  it('그릴 수 있는 글자가 없으면 null이다', async () => {
    expect(await renderPostShareImage({ title: '🚀', categoryName: 'Backend' })).toBeNull();
  });

  it('비공개로 바뀐 글이 중간 캐시에 남지 않게 저장을 막는다', async () => {
    const { response } = await renderToPng('제목');

    expect(response.headers.get('cache-control')).toBe('no-store');
  });
});

describe('titleLayoutOf', () => {
  it.each([
    [
      '32자까지는 큰 글자',
      '가나다 '.repeat(8),
      { fontSize: 68, wordBreak: 'keep-all', textWrap: 'balance' },
    ],
    [
      '33자부터는 세 줄 제한',
      `${'가나다 '.repeat(8)}라`,
      { fontSize: 56, wordBreak: 'keep-all', lineClamp: 3 },
    ],
    [
      '한 줄보다 긴 단어',
      '가'.repeat(17),
      { fontSize: 68, wordBreak: 'break-word', textWrap: 'balance' },
    ],
  ])('%s', (_label, title, expected) => {
    expect(titleLayoutOf(title)).toEqual(expected);
  });

  it('짧은 제목은 세 줄이 되어도 마지막 글자까지 그린다', async () => {
    const words = ['가나다라마바사아자차', '카타파하가나다라마바', '가나다라마바사아'];
    const full = await renderToPng(words.join(' '));

    expect((await renderToPng(words.slice(0, 2).join(' '))).png.equals(full.png)).toBe(false);
  });
});

it('색은 globals.css의 Dark 토큰과 같다', async () => {
  const css = await readFile(path.join(import.meta.dirname, '../../../app/globals.css'), 'utf8');
  const dark = css.slice(css.indexOf("[data-theme='dark']"));
  const tokenOf = (name: string) => dark.match(new RegExp(`--${name}: (#[0-9a-f]{6});`))?.[1];

  expect(SHARE_IMAGE_COLORS).toEqual({
    background: tokenOf('bg'),
    title: tokenOf('text-strong'),
    tagline: tokenOf('text-body'),
    badge: tokenOf('primary-strong'),
    badgeText: tokenOf('on-primary'),
  });
});
