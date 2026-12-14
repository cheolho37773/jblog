// Next.js 캐시 처리기(next.config.ts의 cacheHandler) — 프로세스 메모리에만 저장한다.
//
// 왜 기본 처리기 대신 이것을 쓰나:
// - 운영 컨테이너는 루트 파일시스템이 읽기 전용이다(개요 §6-a, 프론트 §4 "읽기 전용 루트 파일시스템").
//   Next 기본 처리기는 실행 중 ISR·fetch·route 캐시를 `.next/cache`와 `.next/server/app` 아래에 쓰므로
//   그대로 두면 쓰기 오류가 난다. 이 처리기는 파일을 전혀 쓰지 않고 메모리에만 둔다.
// - 캐시는 파드 안에만 있고, 파드가 바뀌면 비어 있는 상태에서 요청을 받으며 다시 만들어진다.
//   태그 무효화(/internal/revalidate)가 이 파드의 메모리에만 닿으므로 frontend 복제는 1개로 운영한다(개요 §6-a).
//
// 계약(Next 16.4.6, node_modules/next/dist/server/lib/incremental-cache/index.d.ts의 CacheHandler):
//   new Handler(ctx) · get(key, ctx) → { lastModified, value, cacheControl } | null
//   set(key, data | null, ctx) · revalidateTag(tags, { expire }) · resetRequestCache()
// Next는 요청마다 처리기 인스턴스를 새로 만들 수 있어서, 저장소는 인스턴스가 아니라 프로세스에 하나만 둔다.
//
// 시간 기반 갱신(fetch `revalidate: 3600`)은 Next가 돌려받은 lastModified·cacheControl로 판단하므로
// 저장 시각과 cacheControl을 그대로 보존해 돌려준다. 이 처리기는 태그 무효화와 크기 상한만 직접 판단한다.

/**
 * 메모리 캐시 크기 상한(바이트, 항목 크기 추정치의 합). 넘으면 가장 오래 쓰이지 않은 항목부터 버린다.
 * 32 MiB: Next 기본 메모리 캐시(50 MB)보다 작게 잡았다. 공개 페이지·목록 fetch 결과는 항목당 수십 KB 수준이라
 * 블로그 규모에서는 충분하고, 파드 메모리 한도(운영 설정) 안에서 Node 힙을 캐시가 차지하지 않게 한다.
 */
export const CACHE_MAX_BYTES = 32 * 1024 * 1024;

/**
 * 태그 무효화 기록(태그 → 무효화 번호·만료 시각)의 최대 개수(서로 다른 태그 수 기준).
 * 왜 두나(Codex MD1-03 r1 1): 기록은 캐시 항목 크기에 합산되지 않아, 발행·삭제·slug 변경으로 서로 다른
 * `post:<slug>`·`project:<slug>` 태그가 늘면 항목이 없어져도 프로세스 끝까지 쌓였다. 기록도 메모리 상한 안에 둔다.
 * 2000: 기록은 "그보다 오래된 살아 있는 항목"이 있는 동안만 남으므로(pruneInvalidations) 보통은 수십 개 이하다.
 * 개인 블로그의 글·프로젝트 slug 태그 전체 수(수백 이하 예상)보다 넉넉히 잡아 정상 운영에서는 정리 ②가 일어나지 않게 했고,
 * 태그 하나당 수백 바이트라 꽉 차도 1 MiB 안팎이다.
 */
export const MAX_INVALIDATION_RECORDS = 2000;

// Next가 페이지·route 항목의 태그를 실어 보내는 헤더(next/dist/lib/constants의 NEXT_CACHE_TAGS_HEADER).
const CACHE_TAGS_HEADER = 'x-next-cache-tags';
const CACHE_TAGS_SEPARATOR = ',';
// 값이 없는(null) 항목의 크기 추정치. Next 기본 메모리 캐시와 같은 값을 쓴다.
const EMPTY_VALUE_SIZE = 25;
const MILLISECONDS_PER_SECOND = 1000;

// 프로세스당 하나의 저장소. 모듈이 두 번 불려도 같은 저장소를 쓰도록 전역 심볼에 둔다.
const STORE_KEY = Symbol.for('jblog.cacheHandler.store');

function createStore() {
  return {
    /** @type {Map<string, StoredEntry>} 삽입 순서 = 사용 순서(앞이 가장 오래 쓰이지 않음) */
    entries: new Map(),
    /** @type {Map<string, TagInvalidation>} */
    invalidations: new Map(),
    totalBytes: 0,
    // 저장·무효화의 선후를 시계 대신 단조 증가 번호로 비교한다(같은 밀리초에 일어나도 순서가 갈린다).
    generation: 0,
  };
}

/**
 * @typedef {{ value: unknown, lastModified: number, cacheControl: unknown, tags: string[], size: number, generation: number }} StoredEntry
 * @typedef {{ generation: number, expiresAt: number }} TagInvalidation
 */

function getStore() {
  globalThis[STORE_KEY] ??= createStore();
  return globalThis[STORE_KEY];
}

function nextGeneration(store) {
  store.generation += 1;
  return store.generation;
}

function bufferSize(buffer) {
  return buffer?.length ?? 0;
}

function segmentDataSize(segmentData) {
  if (!segmentData) return 0;
  let size = 0;
  for (const [segmentPath, buffer] of segmentData) size += segmentPath.length + bufferSize(buffer);
  return size;
}

// 항목 크기 추정. Next 기본 메모리 캐시(memory-cache.external.js)와 같은 기준으로 본문 길이를 센다.
function estimateSize(key, value) {
  return key.length + estimateValueSize(value);
}

function appPageSize(value) {
  return (
    String(value.html ?? '').length +
    bufferSize(value.rscData) +
    (value.postponed?.length ?? 0) +
    segmentDataSize(value.segmentData)
  );
}

// 항목 종류(value.kind)별 크기 계산. 표에 없는 종류는 JSON 길이로 어림한다.
const SIZE_BY_KIND = {
  FETCH: (value) => JSON.stringify(value.data ?? '').length,
  APP_ROUTE: (value) => bufferSize(value.body),
  APP_PAGE: appPageSize,
  PAGES: (value) => String(value.html ?? '').length + (JSON.stringify(value.pageData)?.length ?? 0),
};

function estimateValueSize(value) {
  if (!value) return EMPTY_VALUE_SIZE;
  const sizeOf = SIZE_BY_KIND[value.kind];
  if (sizeOf) return sizeOf(value);
  return JSON.stringify(value)?.length ?? EMPTY_VALUE_SIZE;
}

function tagsFromHeader(value) {
  const header = value?.headers?.[CACHE_TAGS_HEADER];
  if (typeof header !== 'string' || header === '') return [];
  return header.split(CACHE_TAGS_SEPARATOR);
}

// 저장할 때 받은 태그 전부: fetch 태그(ctx.tags·data.tags)와 페이지·route 항목의 태그 헤더(암시적 태그 포함).
function tagsOnSet(cachedValue, ctx) {
  const tags = [...(ctx?.tags ?? []), ...(cachedValue?.tags ?? []), ...tagsFromHeader(cachedValue)];
  return [...new Set(tags)];
}

// 조회할 때 Next가 알려 주는 태그(fetch의 tags와 암시적 softTags)도 함께 본다 — Next 기본 처리기와 같다.
function tagsOnGet(ctx) {
  return [...(ctx?.tags ?? []), ...(ctx?.softTags ?? [])];
}

function isInvalidated(store, entry, tags) {
  const now = Date.now();
  return tags.some((tag) => {
    const invalidation = store.invalidations.get(tag);
    if (!invalidation) return false;
    // 무효화 뒤에 다시 저장한 항목은 새 값이다.
    return invalidation.generation > entry.generation && invalidation.expiresAt <= now;
  });
}

function removeEntry(store, key) {
  const entry = store.entries.get(key);
  if (!entry) return;
  store.totalBytes -= entry.size;
  store.entries.delete(key);
}

// Map의 순서를 사용 순서로 쓰므로, 쓴 항목은 지웠다 다시 넣어 맨 뒤(가장 최근)로 옮긴다.
function markUsed(store, key, entry) {
  store.entries.delete(key);
  store.entries.set(key, entry);
}

function evictUntilWithinLimit(store) {
  for (const key of store.entries.keys()) {
    if (store.totalBytes <= CACHE_MAX_BYTES) return;
    removeEntry(store, key);
  }
}

function oldestLiveGeneration(store) {
  let oldest = Infinity;
  for (const entry of store.entries.values()) oldest = Math.min(oldest, entry.generation);
  return oldest;
}

// 정리 ①: 기록은 그보다 먼저 저장된(번호가 작은) 살아 있는 항목에만 영향을 준다(isInvalidated의 번호 비교).
// 살아 있는 항목의 최소 번호 이하인 기록은 어떤 항목도 무효화할 수 없으므로 지워도 결과가 같다(캐시가 비면 전부).
// - softTags 안전성: 암시적 태그는 항목에 기록되지 않고 조회 때만 알 수 있으므로, "태그가 항목에 있는지"가 아니라
//   번호 비교로만 판단한다. 더 오래된 항목이 하나라도 있으면 어느 태그 기록이든 남긴다.
// - expire > 0(만료 예정) 기록도 같다: 만료 시각이 지나도 그 기록보다 먼저 저장된 항목에만 적용되므로,
//   그런 항목이 없으면 만료 전후 어느 때든 영향이 없다.
function pruneInvalidations(store) {
  const oldest = oldestLiveGeneration(store);
  for (const [tag, invalidation] of store.invalidations) {
    if (invalidation.generation <= oldest) store.invalidations.delete(tag);
  }
}

// 정리 ②: 그래도 상한을 넘으면 항목과 기록을 모두 비운다. 빈 캐시에는 되살아날 옛 값이 없으므로
// 즉시 만료 보장이 깨지지 않는다(다음 요청이 새로 가져올 뿐). 인스턴스별 revalidatedTags는 저장소와 무관해 영향이 없다.
function clearIfOverRecordLimit(store) {
  if (store.invalidations.size <= MAX_INVALIDATION_RECORDS) return;
  store.entries.clear();
  store.invalidations.clear();
  store.totalBytes = 0;
}

export default class MemoryCacheHandler {
  /** @param {{ revalidatedTags?: string[] }} ctx */
  constructor(ctx) {
    // 이 요청보다 앞서 무효화된 태그(minimal mode에서 Next가 넘긴다). 기본 처리기처럼 이 태그 항목은 돌려주지 않는다.
    this.revalidatedTags = ctx?.revalidatedTags ?? [];
  }

  async get(key, ctx) {
    const store = getStore();
    const entry = store.entries.get(key);
    if (!entry) return null;

    const tags = [...entry.tags, ...tagsOnGet(ctx)];
    if (tags.some((tag) => this.revalidatedTags.includes(tag))) return null;
    if (isInvalidated(store, entry, tags)) {
      removeEntry(store, key);
      return null;
    }

    markUsed(store, key, entry);
    return {
      lastModified: entry.lastModified,
      value: entry.value,
      cacheControl: entry.cacheControl,
    };
  }

  async set(key, cachedValue, ctx) {
    const store = getStore();
    removeEntry(store, key);

    const size = estimateSize(key, cachedValue);
    // fetch 항목의 수명은 값 안의 revalidate로 판단하므로, 기본 처리기처럼 cacheControl은 페이지·route 항목만 둔다.
    const cacheControl = ctx?.fetchCache ? undefined : ctx?.cacheControl;
    store.entries.set(key, {
      value: cachedValue,
      lastModified: Date.now(),
      cacheControl,
      tags: tagsOnSet(cachedValue, ctx),
      size,
      generation: nextGeneration(store),
    });
    store.totalBytes += size;
    evictUntilWithinLimit(store);
  }

  // durations.expire(초)가 없거나 0이면 즉시 만료(프론트 §4 "무효화 이후 새 요청은 최신"), 양수면 그 시간 뒤 만료한다.
  async revalidateTag(tags, durations) {
    const store = getStore();
    const tagList = typeof tags === 'string' ? [tags] : tags;
    const expireSeconds = durations?.expire ?? 0;
    const expiresAt = Date.now() + expireSeconds * MILLISECONDS_PER_SECOND;
    const generation = nextGeneration(store);

    for (const tag of tagList) store.invalidations.set(tag, { generation, expiresAt });
    // 기록이 늘어나는 곳은 여기뿐이라 정리도 여기서만 한다. 최소 번호 계산은 항목 수만큼(O(n)) 돌지만
    // 무효화는 관리자 발행·수정 때만 일어나 드물고, 항목 수도 CACHE_MAX_BYTES로 묶여 있어 단순하게 둔다.
    pruneInvalidations(store);
    clearIfOverRecordLimit(store);
  }

  // 요청 단위 임시 캐시가 없으므로 할 일이 없다. 저장된 항목은 요청 사이에 유지한다.
  resetRequestCache() {}
}
