// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

// MD1-03: 읽기 전용 파일시스템용 메모리 캐시 처리기 (Next 16.4.6 cacheHandler 계약).
// 계약 근거: node_modules/next/dist/server/lib/incremental-cache/index.d.ts (CacheHandler 클래스),
// node_modules/next/dist/docs/01-app/03-api-reference/05-config/01-next-config-js/incrementalCacheHandlerPath.md
//   - new Handler(ctx), get(key, ctx) -> { lastModified, value, cacheControl? } | null
//   - set(key, data, ctx{ tags?, cacheControl? }), revalidateTag(tags: string | string[], { expire? }), resetRequestCache()
//   - fetch 항목의 태그는 ctx.tags, APP_PAGE/APP_ROUTE/PAGES 항목의 태그는 data.headers['x-next-cache-tags'](쉼표 구분).
//
// 가정(지시서에 이름이 없어 테스트가 정한 것, 구현자는 맞추거나 보고할 것):
//   - 크기 상한 상수는 모듈의 이름 있는 내보내기 `CACHE_MAX_BYTES`(바이트, 항목 본문 크기 합 기준)이다.
//   - 상한 초과 시 가장 오래 쓰이지 않은(LRU: get도 사용으로 친다) 항목부터 제거한다.

const writeSpies = vi.hoisted(() => ({
  names: [
    'writeFile',
    'writeFileSync',
    'appendFile',
    'appendFileSync',
    'mkdir',
    'mkdirSync',
    'createWriteStream',
    'rename',
    'renameSync',
    'copyFile',
    'copyFileSync',
    'rm',
    'rmSync',
    'unlink',
    'unlinkSync',
    'open',
    'openSync',
  ],
  calls: [] as string[],
}));

// 실제 파일 함수를 쓰기 감시용 가짜로 바꾼다. 처리기가 호출하면 이름이 calls에 남는다.
async function withWriteSpies(original: Record<string, unknown>) {
  const patched: Record<string, unknown> = { ...original };
  for (const name of writeSpies.names) {
    patched[name] = () => {
      writeSpies.calls.push(name);
      throw new Error(`파일 쓰기 시도: ${name}`);
    };
  }
  return { ...patched, default: patched };
}
vi.mock('node:fs', async (importOriginal) => withWriteSpies(await importOriginal()));
vi.mock('node:fs/promises', async (importOriginal) => withWriteSpies(await importOriginal()));

type Handler = {
  get(key: string, ctx: object): Promise<{ lastModified: number; value: unknown } | null>;
  set(key: string, data: unknown, ctx: object): Promise<void>;
  revalidateTag(tags: string | string[], durations?: { expire?: number }): Promise<void>;
  resetRequestCache(): void;
};

async function loadModule() {
  // @ts-expect-error 구현 파일(.mjs)은 타입 선언이 없다.
  return (await import('../cache-handler.mjs')) as {
    default: new (ctx: object) => Handler;
    CACHE_MAX_BYTES: number;
  };
}

const FETCH_GET_CTX = {
  kind: 'FETCH',
  revalidate: 3600,
  fetchUrl: 'http://api.invalid/x',
  fetchIdx: 1,
  tags: [],
};

function fetchEntry(body: string, tags: string[] = ['posts']) {
  return {
    entry: {
      kind: 'FETCH',
      data: { headers: {}, body, url: 'http://api.invalid/x', status: 200 },
      tags,
      revalidate: 3600,
    },
    ctx: {
      fetchCache: true,
      fetchUrl: 'http://api.invalid/x',
      fetchIdx: 1,
      tags,
      revalidate: 3600,
    },
  };
}

async function createHandler() {
  const { default: CacheHandler } = await loadModule();
  return new CacheHandler({ revalidatedTags: [], _requestHeaders: {}, maxMemoryCacheSize: 0 });
}

beforeEach(() => {
  writeSpies.calls.length = 0;
});

describe('캐시 처리기: 저장과 조회', () => {
  it('set한 값을 get하면 같은 값을 돌려준다', async () => {
    const handler = await createHandler();
    const { entry, ctx } = fetchEntry('hello');

    await handler.set('k1', entry, ctx);
    const hit = await handler.get('k1', FETCH_GET_CTX);

    expect(hit?.value).toEqual(entry);
    expect(typeof hit?.lastModified).toBe('number');
  });

  it('없는 키는 null이다', async () => {
    const handler = await createHandler();

    expect(await handler.get('missing', FETCH_GET_CTX)).toBeNull();
  });

  it('같은 키를 다시 set하면 새 값으로 바뀐다', async () => {
    const handler = await createHandler();
    await handler.set('k1', fetchEntry('old').entry, fetchEntry('old').ctx);
    const fresh = fetchEntry('new');

    await handler.set('k1', fresh.entry, fresh.ctx);

    expect((await handler.get('k1', FETCH_GET_CTX))?.value).toEqual(fresh.entry);
  });

  it('resetRequestCache는 저장된 항목을 지우지 않는다', async () => {
    const handler = await createHandler();
    const { entry, ctx } = fetchEntry('keep');
    await handler.set('k1', entry, ctx);

    handler.resetRequestCache();

    expect((await handler.get('k1', FETCH_GET_CTX))?.value).toEqual(entry);
  });
});

describe('캐시 처리기: 태그 무효화(즉시 만료)', () => {
  it('revalidateTag(배열, { expire: 0 }) 뒤 그 태그 항목은 get이 돌려주지 않는다', async () => {
    const handler = await createHandler();
    const posts = fetchEntry('posts-body', ['posts']);
    await handler.set('posts-key', posts.entry, posts.ctx);

    await handler.revalidateTag(['posts'], { expire: 0 });

    expect(await handler.get('posts-key', FETCH_GET_CTX)).toBeNull();
  });

  it('태그를 문자열 하나로 넘겨도 무효화된다', async () => {
    const handler = await createHandler();
    const posts = fetchEntry('posts-body', ['posts']);
    await handler.set('posts-key', posts.entry, posts.ctx);

    await handler.revalidateTag('posts', { expire: 0 });

    expect(await handler.get('posts-key', FETCH_GET_CTX)).toBeNull();
  });

  it('다른 태그의 항목은 무효화 뒤에도 그대로 돌려준다', async () => {
    const handler = await createHandler();
    const posts = fetchEntry('posts-body', ['posts']);
    const projects = fetchEntry('projects-body', ['projects']);
    await handler.set('posts-key', posts.entry, posts.ctx);
    await handler.set('projects-key', projects.entry, projects.ctx);

    await handler.revalidateTag(['posts'], { expire: 0 });

    expect((await handler.get('projects-key', FETCH_GET_CTX))?.value).toEqual(projects.entry);
  });

  it('여러 태그를 가진 항목은 그중 하나만 무효화돼도 돌려주지 않는다', async () => {
    const handler = await createHandler();
    const multi = fetchEntry('multi', ['posts', 'featured']);
    await handler.set('multi-key', multi.entry, multi.ctx);

    await handler.revalidateTag(['featured'], { expire: 0 });

    expect(await handler.get('multi-key', FETCH_GET_CTX)).toBeNull();
  });

  it('무효화 뒤 같은 키를 다시 set하면 새 값을 돌려준다', async () => {
    const handler = await createHandler();
    const before = fetchEntry('before', ['posts']);
    await handler.set('posts-key', before.entry, before.ctx);
    await handler.revalidateTag(['posts'], { expire: 0 });

    const after = fetchEntry('after', ['posts']);
    await handler.set('posts-key', after.entry, after.ctx);

    expect((await handler.get('posts-key', FETCH_GET_CTX))?.value).toEqual(after.entry);
  });

  it('페이지 항목의 태그(x-next-cache-tags 헤더)로도 무효화된다', async () => {
    const handler = await createHandler();
    const page = {
      kind: 'APP_PAGE',
      html: '<html></html>',
      headers: { 'x-next-cache-tags': 'posts,_N_T_/blog' },
      status: 200,
    };
    await handler.set('page-key', page, { revalidate: 3600 });
    const other = { ...page, headers: { 'x-next-cache-tags': '_N_T_/about' } };
    await handler.set('other-key', other, { revalidate: 3600 });

    await handler.revalidateTag(['posts'], { expire: 0 });

    expect(await handler.get('page-key', { kind: 'APP_PAGE' })).toBeNull();
    expect((await handler.get('other-key', { kind: 'APP_PAGE' }))?.value).toEqual(other);
  });
});

describe('캐시 처리기: 크기 상한(LRU)', () => {
  // 항목 하나가 상한의 40%: 둘은 들어가고 셋째가 들어오면 상한을 넘는다.
  const SHARE = 0.4;

  async function setBig(handler: Handler, key: string, size: number) {
    const { entry, ctx } = fetchEntry('x'.repeat(size), [`tag-${key}`]);
    await handler.set(key, entry, ctx);
  }

  it('상한을 넘으면 가장 오래된 항목부터 제거한다', async () => {
    const { CACHE_MAX_BYTES } = await loadModule();
    const handler = await createHandler();
    const size = Math.floor(CACHE_MAX_BYTES * SHARE);

    await setBig(handler, 'a', size);
    await setBig(handler, 'b', size);
    await setBig(handler, 'c', size);

    expect(await handler.get('a', FETCH_GET_CTX)).toBeNull();
    expect(await handler.get('b', FETCH_GET_CTX)).not.toBeNull();
    expect(await handler.get('c', FETCH_GET_CTX)).not.toBeNull();
  });

  it('최근에 get한 항목은 더 오래 남는다(LRU)', async () => {
    const { CACHE_MAX_BYTES } = await loadModule();
    const handler = await createHandler();
    const size = Math.floor(CACHE_MAX_BYTES * SHARE);

    await setBig(handler, 'a', size);
    await setBig(handler, 'b', size);
    await handler.get('a', FETCH_GET_CTX);
    await setBig(handler, 'c', size);

    expect(await handler.get('a', FETCH_GET_CTX)).not.toBeNull();
    expect(await handler.get('b', FETCH_GET_CTX)).toBeNull();
  });

  it('상한 상수는 양의 정수 바이트이다', async () => {
    const { CACHE_MAX_BYTES } = await loadModule();

    expect(Number.isInteger(CACHE_MAX_BYTES)).toBe(true);
    expect(CACHE_MAX_BYTES).toBeGreaterThan(0);
  });
});

describe('캐시 처리기: 읽기 전용 파일시스템', () => {
  it('set·get·revalidateTag를 해도 파일 쓰기 함수를 호출하지 않는다', async () => {
    const handler = await createHandler();
    const { entry, ctx } = fetchEntry('body', ['posts']);

    await handler.set('k1', entry, ctx);
    await handler.get('k1', FETCH_GET_CTX);
    await handler.revalidateTag(['posts'], { expire: 0 });
    handler.resetRequestCache();

    expect(writeSpies.calls).toEqual([]);
  });
});

describe('캐시 처리기: 무효화 기록 상한 (Codex r1 1)', () => {
  // 상한을 조금만 넘겨도 정리가 일어나는지 보면 되므로, 큰 상한에서도 느려지지 않게 여유분만 더한다.
  const OVER_LIMIT = 50;
  const FALLBACK_LIMIT = 200;

  type Store = { entries: Map<string, unknown>; invalidations: Map<string, unknown> };

  function getStore(): Store {
    return (globalThis as Record<symbol, unknown>)[Symbol.for('jblog.cacheHandler.store')] as Store;
  }

  async function loadLimit() {
    const mod = (await loadModule()) as unknown as { MAX_INVALIDATION_RECORDS: number };
    return mod.MAX_INVALIDATION_RECORDS;
  }

  // 상수가 아직 없어도 나머지 테스트가 "상수 없음"이 아닌 동작 때문에 실패하도록 임시 상한을 쓴다.
  async function loadLimitOrFallback() {
    return (await loadLimit()) ?? FALLBACK_LIMIT;
  }

  // 정리 동작을 일으키려고 서로 다른 태그를 즉시 만료로 무효화한다.
  async function invalidateManyTags(handler: Handler, prefix: string, count: number) {
    for (let i = 0; i < count; i += 1) {
      await handler.revalidateTag([`${prefix}-${i}`], { expire: 0 });
    }
  }

  beforeEach(async () => {
    await createHandler(); // 저장소를 만든다
    getStore()?.entries.clear();
    getStore()?.invalidations.clear();
  });

  it('상한 상수는 양의 정수이다', async () => {
    const limit = await loadLimit();

    expect(Number.isInteger(limit)).toBe(true);
    expect(limit).toBeGreaterThan(0);
  });

  it('캐시가 빈 상태에서 서로 다른 태그를 상한 넘게 무효화해도 기록 수는 상한을 넘지 않는다', async () => {
    const limit = await loadLimitOrFallback();
    const handler = await createHandler();

    await invalidateManyTags(handler, 'empty', limit + OVER_LIMIT);

    expect(getStore().invalidations.size).toBeLessThanOrEqual(limit);
  });

  it('살아 있는 항목이 있어도 다른 태그를 상한 넘게 무효화하면 기록 수는 상한 이하이고 무효화되지 않은 항목은 값 또는 null만 낸다', async () => {
    const limit = await loadLimitOrFallback();
    const handler = await createHandler();
    const a = fetchEntry('a-body', ['tag-A']);
    await handler.set('a-key', a.entry, a.ctx);

    await invalidateManyTags(handler, 'other', limit + OVER_LIMIT);

    expect(getStore().invalidations.size).toBeLessThanOrEqual(limit);
    const hit = await handler.get('a-key', FETCH_GET_CTX);
    // 정리 ① 이면 그대로, 정리 ② 이면 전체가 비워져 null. 어느 쪽이든 다른 값이 나오면 안 된다.
    expect(hit === null || JSON.stringify(hit.value) === JSON.stringify(a.entry)).toBe(true);
  });

  it('정리가 일어난 뒤에도 무효화된 항목은 다시 반환되지 않는다', async () => {
    const limit = await loadLimitOrFallback();
    const handler = await createHandler();
    const x = fetchEntry('x-body', ['tag-T']);
    await handler.set('x-key', x.entry, x.ctx);
    await handler.revalidateTag(['tag-T'], { expire: 0 });

    await invalidateManyTags(handler, 'noise', limit + OVER_LIMIT);

    expect(await handler.get('x-key', FETCH_GET_CTX)).toBeNull();
  });

  it('정리 동작 직전까지 무효화된 항목도 정리를 일으키는 저장 뒤에 반환되지 않는다', async () => {
    const handler = await createHandler();
    const x = fetchEntry('x-body', ['tag-T']);
    await handler.set('x-key', x.entry, x.ctx);
    await handler.revalidateTag(['tag-T'], { expire: 0 });

    const other = fetchEntry('other-body', ['tag-O']);
    await handler.set('other-key', other.entry, other.ctx);
    await handler.revalidateTag(['tag-U'], { expire: 0 });

    expect(await handler.get('x-key', FETCH_GET_CTX)).toBeNull();
  });

  it('암시적 태그(softTags)로 무효화된 태그 없는 항목은 정리 동작 뒤에도 반환되지 않는다', async () => {
    const handler = await createHandler();
    const y = fetchEntry('y-body', []);
    await handler.set('y-key', y.entry, y.ctx);
    await handler.revalidateTag(['_N_T_/soft'], { expire: 0 });

    const other = fetchEntry('other-body', ['tag-O']);
    await handler.set('other-key', other.entry, other.ctx);
    await invalidateManyTags(handler, 'noise', 5);

    expect(await handler.get('y-key', { ...FETCH_GET_CTX, softTags: ['_N_T_/soft'] })).toBeNull();
  });

  it('암시적 태그 기록은 항목이 살아 있는 동안 상한 정리(②)가 아니면 지워지지 않는다', async () => {
    const handler = await createHandler();
    const y = fetchEntry('y-body', []);
    await handler.set('y-key', y.entry, y.ctx);
    await handler.revalidateTag(['_N_T_/soft'], { expire: 0 });

    await invalidateManyTags(handler, 'noise', 5);

    expect(getStore().invalidations.has('_N_T_/soft')).toBe(true);
  });

  it('항목이 다시 저장된 뒤에는 그보다 오래된 무효화 기록이 정리되고 항목은 새 값으로 반환된다', async () => {
    const handler = await createHandler();
    const before = fetchEntry('before', ['tag-T']);
    await handler.set('x-key', before.entry, before.ctx);
    await handler.revalidateTag(['tag-T'], { expire: 0 });
    const after = fetchEntry('after', ['tag-T']);
    await handler.set('x-key', after.entry, after.ctx);

    // 정리를 일으키는 동작(다른 태그 무효화)
    await handler.revalidateTag(['tag-U'], { expire: 0 });

    expect(getStore().invalidations.has('tag-T')).toBe(false);
    expect((await handler.get('x-key', FETCH_GET_CTX))?.value).toEqual(after.entry);
  });
});
