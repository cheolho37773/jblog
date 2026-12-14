import { describe, expect, it } from 'vitest';

/**
 * M3-12c ① 선작성: 미디어 화면 조건 ↔ URL 쿼리 (지시서 규약 3).
 * 기본값(image·해제·1쪽)은 주소에서 뺀다. 잘못된 값은 기본값으로 읽는다.
 */

type MediaQuery = { kind: 'image' | 'document'; unused: boolean; page: number };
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
    expect(await read('')).toEqual({ kind: 'image', unused: false, page: 1 });
  });

  it('kind=document&unused=true&page=2를 그대로 읽는다', async () => {
    expect(await read('kind=document&unused=true&page=2')).toEqual({
      kind: 'document',
      unused: true,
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
      page: 1,
    });
    expect(await read('kind=video&unused=true&page=3')).toEqual({
      kind: 'image',
      unused: true,
      page: 3,
    });
  });
});

describe('mediaHref', () => {
  it('기본값이면 쿼리 없는 /admin/media다', async () => {
    const { mediaHref } = await load();

    expect(mediaHref({ kind: 'image', unused: false, page: 1 })).toBe('/admin/media');
  });

  it('문서·미사용만·2쪽은 kind·unused·page 순으로 모두 쓴다', async () => {
    const { mediaHref } = await load();

    expect(mediaHref({ kind: 'document', unused: true, page: 2 })).toBe(
      '/admin/media?kind=document&unused=true&page=2',
    );
  });

  it('기본값인 항목만 뺀다', async () => {
    const { mediaHref } = await load();

    expect(mediaHref({ kind: 'document', unused: false, page: 1 })).toBe(
      '/admin/media?kind=document',
    );
    expect(mediaHref({ kind: 'image', unused: true, page: 1 })).toBe('/admin/media?unused=true');
    expect(mediaHref({ kind: 'image', unused: false, page: 3 })).toBe('/admin/media?page=3');
  });

  it('mediaHref가 만든 주소를 readMediaQuery가 같은 조건으로 되읽는다', async () => {
    const { mediaHref, readMediaQuery } = await load();
    const query: MediaQuery = { kind: 'document', unused: true, page: 4 };

    const search = mediaHref(query).split('?')[1] ?? '';

    expect(readMediaQuery(new URLSearchParams(search))).toEqual(query);
  });
});
