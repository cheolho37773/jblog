// @vitest-environment node
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { accessClaims, signAccessJwt } from '../../../../e2e/fixtures/admin-auth';

/**
 * M3-11 ① 선작성: 미리보기 서버 액션 renderPreview (지시서 동작 규약 12, 프론트 §5.3).
 * - 요청 쿠키 jb_at을 verifyAccessToken(env.server.JWT_ACCESS_SECRET)으로 확인. 무효·없음 → { ok: false, reason: 'unauthorized' }
 * - 문자열이 아니거나 MAX_PREVIEW_CHARS(200,000자) 초과 → { ok: false, reason: 'too_large' }
 * - 그 밖에는 공개 상세와 같은 renderMarkdown(같은 sanitize)의 결과를 { ok: true, node }로 돌려준다.
 * next/headers의 cookies와 @/lib/env를 모의한다. renderMarkdown·verifyAccessToken은 실제 구현을 쓴다
 * (renderMarkdown은 호출 여부만 보려고 감싼다).
 */

vi.mock('server-only', () => ({}));
// 명백한 더미 서명 값(32자 이상). 실제 값이 아니다.
const SIGNING_DUMMY = vi.hoisted(() => 'unit-dummy-preview-jwt-access-0123456789');
vi.mock('@/lib/env', () => ({
  env: {
    public: { NEXT_PUBLIC_SITE_URL: 'http://localhost:3000' },
    server: { JWT_ACCESS_SECRET: SIGNING_DUMMY },
  },
}));

const cookieJar = vi.hoisted(() => ({ values: new Map<string, string>() }));
vi.mock('next/headers', () => {
  const store = {
    get: (name: string) => {
      const value = cookieJar.values.get(name);
      return value === undefined ? undefined : { name, value };
    },
    has: (name: string) => cookieJar.values.has(name),
    getAll: () => [...cookieJar.values].map(([name, value]) => ({ name, value })),
  };
  // Next 16의 cookies()는 Promise다. 동기처럼 써도 같은 객체를 보도록 Promise에 같은 메서드를 붙인다.
  return { cookies: vi.fn(() => Object.assign(Promise.resolve(store), store)) };
});

const markdownSpy = vi.hoisted(() => ({ calls: [] as string[] }));
vi.mock('@/lib/markdown', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/markdown')>();
  return {
    ...original,
    renderMarkdown: (markdown: string, ...rest: unknown[]) => {
      markdownSpy.calls.push(markdown);
      return (original.renderMarkdown as (md: string, ...args: unknown[]) => Promise<ReactNode>)(
        markdown,
        ...rest,
      );
    },
  };
});

type PreviewResult =
  { ok: true; node: ReactNode } | { ok: false; reason: 'unauthorized' | 'too_large' };
interface RenderPreviewModule {
  renderPreview: (markdown: unknown) => Promise<PreviewResult>;
  MAX_PREVIEW_CHARS: number;
}

async function loadPreview(): Promise<RenderPreviewModule> {
  const path = './render-preview';
  const loaded = (await import(/* @vite-ignore */ path)) as Partial<RenderPreviewModule>;
  if (!loaded.renderPreview) throw new Error('renderPreview가 없다');
  return loaded as RenderPreviewModule;
}

const ACCESS_COOKIE = 'jb_at';
const OTHER_SIGNING_DUMMY = 'unit-dummy-other-preview-signing-0123456789';
const MAX_CHARS = 200_000;
const SAFE_TEXT = '안전한 문단입니다';

const validToken = () => signAccessJwt(accessClaims(), SIGNING_DUMMY);
const signIn = (token: string) => cookieJar.values.set(ACCESS_COOKIE, token);

async function previewHtml(markdown: string): Promise<string> {
  const { renderPreview } = await loadPreview();
  const result = await renderPreview(markdown);
  if (!result.ok) throw new Error(`렌더하지 않았다: ${result.reason}`);
  return renderToStaticMarkup(<>{result.node}</>);
}

let consoleSpies: ReturnType<typeof vi.spyOn>[];

beforeEach(() => {
  cookieJar.values.clear();
  markdownSpy.calls.length = 0;
  consoleSpies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
    vi.spyOn(console, level).mockImplementation(() => {}),
  );
});

afterEach(() => {
  consoleSpies.forEach((spy) => spy.mockRestore());
});

describe('renderPreview: 상수', () => {
  it('MAX_PREVIEW_CHARS는 200,000자다', async () => {
    expect((await loadPreview()).MAX_PREVIEW_CHARS).toBe(MAX_CHARS);
  });
});

describe('renderPreview: 인증', () => {
  it('유효한 jb_at이면 renderMarkdown 결과를 { ok: true, node }로 돌려준다', async () => {
    signIn(validToken());

    const html = await previewHtml(`## 제목\n\n${SAFE_TEXT}`);

    expect(html).toContain(SAFE_TEXT);
    expect(html).toMatch(/<h2[^>]*>/);
    expect(markdownSpy.calls).toEqual([`## 제목\n\n${SAFE_TEXT}`]);
  });

  it.each<[string, () => string | undefined]>([
    ['쿠키 없음', () => undefined],
    ['형식 오류', () => 'not-a-jwt'],
    ['다른 서명 값', () => signAccessJwt(accessClaims(), OTHER_SIGNING_DUMMY)],
    ['만료', () => signAccessJwt(accessClaims({ exp: 1 }), SIGNING_DUMMY)],
  ])('%s → { ok: false, reason: "unauthorized" }이고 렌더하지 않는다', async (_name, token) => {
    const value = token();
    if (value !== undefined) signIn(value);
    const { renderPreview } = await loadPreview();

    const result = await renderPreview(`## 비밀 아닌 본문`);

    expect(result).toEqual({ ok: false, reason: 'unauthorized' });
    expect(markdownSpy.calls).toEqual([]);
  });

  it('다른 이름의 쿠키에 유효한 토큰이 있어도 jb_at이 아니면 거부한다', async () => {
    cookieJar.values.set('jb_rt', validToken());
    const { renderPreview } = await loadPreview();

    expect(await renderPreview('본문')).toEqual({ ok: false, reason: 'unauthorized' });
  });

  it('토큰을 로그에 남기지 않는다', async () => {
    const token = validToken();
    signIn(token);
    const { renderPreview } = await loadPreview();

    await renderPreview('본문');
    signIn(`${token}x`);
    await renderPreview('본문');

    for (const spy of consoleSpies) {
      expect(JSON.stringify(spy.mock.calls)).not.toContain(token);
    }
  });
});

describe('renderPreview: 크기·형식', () => {
  it('200,000자는 렌더하고 200,001자는 too_large로 거부한다', async () => {
    signIn(validToken());
    const { renderPreview } = await loadPreview();

    expect((await renderPreview('a'.repeat(MAX_CHARS))).ok).toBe(true);
    expect(await renderPreview('a'.repeat(MAX_CHARS + 1))).toEqual({
      ok: false,
      reason: 'too_large',
    });
    expect(markdownSpy.calls).toHaveLength(1);
  });

  it.each<[string, unknown]>([
    ['숫자', 123],
    ['null', null],
    ['객체', { contentMd: '본문' }],
  ])('문자열이 아니면(%s) too_large로 거부하고 렌더하지 않는다', async (_name, input) => {
    signIn(validToken());
    const { renderPreview } = await loadPreview();

    expect(await renderPreview(input)).toEqual({ ok: false, reason: 'too_large' });
    expect(markdownSpy.calls).toEqual([]);
  });
});

describe('renderPreview: 공개 상세와 같은 sanitize', () => {
  it('<script>·on* 속성·javascript: 주소를 제거하고 나머지는 그린다', async () => {
    signIn(validToken());

    const html = await previewHtml(
      [
        '<script>window.__previewXss = 1</script>',
        '',
        SAFE_TEXT,
        '',
        '<img src="/x.png" onerror="window.__previewXss = 2">',
        '',
        '<a href="javascript:alert(1)" onclick="alert(2)">위험 링크</a>',
        '',
        '[또 다른 링크](javascript:alert(3))',
      ].join('\n'),
    );

    expect(html).toContain(SAFE_TEXT);
    expect(html.toLowerCase()).not.toContain('<script');
    expect(html).not.toMatch(/\son[a-z]+=/i);
    expect(html.toLowerCase()).not.toContain('javascript:');
  });
});
