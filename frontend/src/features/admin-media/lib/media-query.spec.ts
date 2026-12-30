import { describe, expect, it } from 'vitest';

/**
 * M3-12c ① 선작성: 미디어 화면 조건 ↔ URL 쿼리 (지시서 규약 3).
 * 기본값(image·해제·1쪽)은 주소에서 뺀다. 잘못된 값은 기본값으로 읽는다.
 * M4-U8d 규약 3: MediaQuery.q(앞뒤 공백 trim, 빈 값은 주소에서 뺀다). 주소 순서는 kind·unused·q·page.
 */

type MediaQuery = { kind: 'image' | 'document'; unused: boolean; q: string; page: number };
interface QueryModule {
  readMediaQuery(params: URLSearchParams): MediaQuery;
  mediaHref(query: MediaQuery): string;
}

async function load(): Promise<QueryModule> {
  const path = './media-query';
  return (await import(/* @vite-ignore */ path)) as QueryModule;
}

const read = async (search: string) => (await load()).readMediaQuery(new URLSearchParams(search));

describe('readMediaQuery', () => {
  it('쿼리가 없으면 이미지·미사용만 해제·1쪽이다', async () => {
    expect(await read('')).toEqual({ kind: 'image', unused: false, q: '', page: 1 });
  });

  it('kind=document&unused=true&page=2를 그대로 읽는다', async () => {
    expect(await read('kind=document&unused=true&page=2')).toEqual({
      kind: 'document',
      unused: true,
      q: '',
      page: 2,
    });
  });

  it('kind=image는 이미지다', async () => {
    expect((await read('kind=image')).kind).toBe('image');
  });

  it.each(['video', '', 'documents', '123'])('잘못된 kind(%j)는 image로 읽는다', async (kind) => {
    expect((await read(`kind=${kind}`)).kind).toBe('image');
  });

  it.each(['yes', 'false', '1', '', 'on'])('unused=%j는 해제(false)로 읽는다', async (value) => {
    expect((await read(`unused=${value}`)).unused).toBe(false);
  });

  it.each(['0', '-1', 'abc', '1.5', '', ' '])('잘못된 page(%j)는 1쪽으로 읽는다', async (page) => {
    expect((await read(`page=${page}`)).page).toBe(1);
  });

  it('잘못된 값이 섞여도 유효한 값은 살린다(kind=video&page=0&unused=yes → 기본값, page=3은 3)', async () => {
    expect(await read('kind=video&page=0&unused=yes')).toEqual({
      kind: 'image',
      unused: false,
      q: '',
      page: 1,
    });
    expect(await read('kind=video&unused=true&page=3')).toEqual({
      kind: 'image',
      unused: true,
      q: '',
      page: 3,
    });
  });
});

describe('mediaHref', () => {
  it('기본값이면 쿼리 없는 /admin/media다', async () => {
    const { mediaHref } = await load();

    expect(mediaHref({ kind: 'image', unused: false, q: '', page: 1 })).toBe('/admin/media');
  });

  it('문서·미사용만·2쪽은 kind·unused·page 순으로 모두 쓴다', async () => {
    const { mediaHref } = await load();

    expect(mediaHref({ kind: 'document', unused: true, q: '', page: 2 })).toBe(
      '/admin/media?kind=document&unused=true&page=2',
    );
  });

  it('기본값인 항목만 뺀다', async () => {
    const { mediaHref } = await load();

    expect(mediaHref({ kind: 'document', unused: false, q: '', page: 1 })).toBe(
      '/admin/media?kind=document',
    );
    expect(mediaHref({ kind: 'image', unused: true, q: '', page: 1 })).toBe(
      '/admin/media?unused=true',
    );
    expect(mediaHref({ kind: 'image', unused: false, q: '', page: 3 })).toBe('/admin/media?page=3');
  });

  it('mediaHref가 만든 주소를 readMediaQuery가 같은 조건으로 되읽는다', async () => {
    const { mediaHref, readMediaQuery } = await load();
    const query: MediaQuery = { kind: 'document', unused: true, q: '', page: 4 };

    const search = mediaHref(query).split('?')[1] ?? '';

    expect(readMediaQuery(new URLSearchParams(search))).toEqual(query);
  });
});

describe('검색어 q (M4-U8d 규약 3)', () => {
  it('q를 읽는다', async () => {
    expect((await read('q=cache')).q).toBe('cache');
  });

  it.each([
    ['q=%20%20cache%20%20', 'cache'],
    ['q=a%20b', 'a b'],
    ['q=%20%20', ''],
    ['q=', ''],
    ['', ''],
  ])('q 쿼리 %j는 %j로 읽는다(앞뒤 공백 trim, 안쪽 공백은 유지)', async (search, expected) => {
    expect((await read(search)).q).toBe(expected);
  });

  it('한글·%·&·#이 든 검색어도 인코딩된 주소에서 그대로 읽는다', async () => {
    const q = '100% 캐시 & #태그';
    const params = new URLSearchParams({ q });

    expect((await read(params.toString())).q).toBe(q);
  });

  it('q가 있으면 kind·unused·q·page 순서로 쓴다', async () => {
    const { mediaHref } = await load();

    expect(mediaHref({ kind: 'document', unused: true, q: 'cache', page: 2 })).toBe(
      '/admin/media?kind=document&unused=true&q=cache&page=2',
    );
  });

  it('q만 있으면 /admin/media?q=...다', async () => {
    const { mediaHref } = await load();

    expect(mediaHref({ kind: 'image', unused: false, q: 'cache', page: 1 })).toBe(
      '/admin/media?q=cache',
    );
  });

  it('q가 빈 값이면 주소에서 뺀다', async () => {
    const { mediaHref } = await load();

    expect(mediaHref({ kind: 'document', unused: false, q: '', page: 2 })).toBe(
      '/admin/media?kind=document&page=2',
    );
  });

  it.each(['한글 이름', '100% & #1 a+b', ' 앞뒤'.trim(), 'a/b?c=d'])(
    '특수 문자가 든 검색어(%j)는 주소를 거쳐 같은 값으로 되읽힌다',
    async (q) => {
      const { mediaHref, readMediaQuery } = await load();
      const query: MediaQuery = { kind: 'image', unused: false, q, page: 1 };

      const href = mediaHref(query);
      const search = href.split('?')[1] ?? '';

      expect(href.split('#')).toHaveLength(1);
      expect(new URLSearchParams(search).getAll('q')).toEqual([q]);
      expect(readMediaQuery(new URLSearchParams(search))).toEqual(query);
    },
  );
});
