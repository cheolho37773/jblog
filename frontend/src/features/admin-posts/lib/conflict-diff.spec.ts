import { describe, expect, it } from 'vitest';
import type { EditorFields } from './editor-fields';

/**
 * M3-12b1 ① 선작성: 충돌 비교 diffBody·diffFields (지시서 동작 규약 4, 프론트 §7.3).
 * - diffBody(server, mine): 줄 단위(jsdiff) 서버 버전 → 내 버전. added=내 버전에만, removed=서버 버전에만, same=같음.
 *   같은 줄이 길게 이어지면 변경 줄 앞뒤 3줄만 두고 folded 한 줄(count=접은 줄 수)로 접는다.
 *   DiffLine.text는 표시 글자(`+ `·`- `)를 뺀 줄 내용이다(표시 글자는 화면이 붙인다 — 해석, 인계 노트).
 * - diffFields(server, mine): 본문 밖 필드 중 값이 다른 것만 { name, label, server, mine }. 값은 사람이 읽는 문자열.
 *   태그는 `, `로 잇고, 카테고리는 id, Featured는 "예"·"아니오", 빈 값은 "(없음)".
 */

type DiffLine = { kind: 'added' | 'removed' | 'same' | 'folded'; text: string; count?: number };
type FieldDiff = { name: keyof EditorFields; label: string; server: string; mine: string };
type ConflictDiffModule = {
  diffBody?: (server: string, mine: string) => DiffLine[];
  diffFields?: (server: EditorFields, mine: EditorFields) => FieldDiff[];
};

async function loadModule(): Promise<Required<ConflictDiffModule>> {
  const path = './conflict-diff';
  const loaded = (await import(/* @vite-ignore */ path)) as ConflictDiffModule;
  if (!loaded.diffBody || !loaded.diffFields) throw new Error('conflict-diff가 없다');
  return loaded as Required<ConflictDiffModule>;
}

const lines = (count: number, prefix = '줄') =>
  Array.from({ length: count }, (_, index) => `${prefix}${index + 1}`);
const kinds = (diff: DiffLine[]) => diff.map((line) => line.kind);
const textsOf = (diff: DiffLine[], kind: DiffLine['kind']) =>
  diff.filter((line) => line.kind === kind).map((line) => line.text);

describe('diffBody: 줄 단위 비교', () => {
  it('한 줄만 다르면 서버 줄은 removed, 내 줄은 added, 나머지는 same이다(서버 → 내 버전 순서)', async () => {
    const { diffBody } = await loadModule();

    const diff = diffBody('가\n나\n다', '가\n바꾼 나\n다');

    expect(diff).toEqual([
      { kind: 'same', text: '가' },
      { kind: 'removed', text: '나' },
      { kind: 'added', text: '바꾼 나' },
      { kind: 'same', text: '다' },
    ]);
  });

  it('내 버전에만 있는 줄은 added, 서버 버전에만 있는 줄은 removed다', async () => {
    const { diffBody } = await loadModule();

    const onlyMineAdds = diffBody('가\n다', '가\n나\n다');
    const onlyServerHas = diffBody('가\n나\n다', '가\n다');

    expect(textsOf(onlyMineAdds, 'added')).toEqual(['나']);
    expect(textsOf(onlyMineAdds, 'removed')).toEqual([]);
    expect(textsOf(onlyServerHas, 'removed')).toEqual(['나']);
    expect(textsOf(onlyServerHas, 'added')).toEqual([]);
  });

  it('내용이 같으면 추가·삭제가 없다', async () => {
    const { diffBody } = await loadModule();

    const diff = diffBody('같은\n본문', '같은\n본문');

    expect(kinds(diff)).not.toContain('added');
    expect(kinds(diff)).not.toContain('removed');
  });

  it('서버 본문이 비어 있으면 내 줄이 모두 added다', async () => {
    const { diffBody } = await loadModule();

    const diff = diffBody('', '첫째\n둘째');

    expect(textsOf(diff, 'added').join('\n')).toBe('첫째\n둘째');
    expect(textsOf(diff, 'removed')).toEqual([]);
  });

  it('줄 내용에는 표시 글자(+·-)가 들어 있지 않다', async () => {
    const { diffBody } = await loadModule();

    const diff = diffBody('가\n나', '가\n다');

    expect(textsOf(diff, 'removed')).toEqual(['나']);
    expect(textsOf(diff, 'added')).toEqual(['다']);
  });
});

describe('diffBody: 같은 줄 접기(앞뒤 3줄)', () => {
  it('변경 줄 뒤로 같은 줄이 길게 이어지면 앞 3줄만 두고 접고, count는 접은 줄 수다', async () => {
    const { diffBody } = await loadModule();
    const tail = lines(10);

    const diff = diffBody(['바뀔 줄', ...tail].join('\n'), ['바뀐 줄', ...tail].join('\n'));

    const folded = diff.filter((line) => line.kind === 'folded');
    expect(folded).toHaveLength(1);
    expect(folded[0]!.count).toBe(7);
    expect(textsOf(diff, 'same')).toEqual(['줄1', '줄2', '줄3']);
    expect(diff.at(-1)).toBe(folded[0]);
  });

  it('변경 줄 앞으로 같은 줄이 길게 이어지면 뒤 3줄만 두고 접는다', async () => {
    const { diffBody } = await loadModule();
    const head = lines(10);

    const diff = diffBody([...head, '바뀔 줄'].join('\n'), [...head, '바뀐 줄'].join('\n'));

    const folded = diff.filter((line) => line.kind === 'folded');
    expect(folded).toHaveLength(1);
    expect(folded[0]!.count).toBe(7);
    expect(diff[0]).toBe(folded[0]);
    expect(textsOf(diff, 'same')).toEqual(['줄8', '줄9', '줄10']);
  });

  it('두 변경 사이에 같은 줄이 길게 이어지면 앞뒤 3줄씩 두고 가운데만 접는다', async () => {
    const { diffBody } = await loadModule();
    const middle = lines(12);

    const diff = diffBody(
      ['처음 서버', ...middle, '끝 서버'].join('\n'),
      ['처음 내 것', ...middle, '끝 내 것'].join('\n'),
    );

    const folded = diff.filter((line) => line.kind === 'folded');
    expect(folded).toHaveLength(1);
    expect(folded[0]!.count).toBe(6);
    expect(textsOf(diff, 'same')).toEqual(['줄1', '줄2', '줄3', '줄10', '줄11', '줄12']);
  });

  it('경계: 변경 사이 같은 줄이 정확히 6줄이면(앞뒤 3줄씩) 접지 않는다', async () => {
    const { diffBody } = await loadModule();
    const middle = lines(6);

    const diff = diffBody(
      ['처음 서버', ...middle, '끝 서버'].join('\n'),
      ['처음 내 것', ...middle, '끝 내 것'].join('\n'),
    );

    expect(kinds(diff)).not.toContain('folded');
    expect(textsOf(diff, 'same')).toEqual(middle);
  });

  it('변경이 가까이 있으면 접지 않고 모든 줄을 보인다', async () => {
    const { diffBody } = await loadModule();

    const diff = diffBody('가\n나\n다\n라', '가\n바꾼 나\n다\n라');

    expect(kinds(diff)).not.toContain('folded');
    expect(textsOf(diff, 'same')).toEqual(['가', '다', '라']);
  });
});

const baseFields = (): EditorFields => ({
  title: '제목',
  slug: 'a-post',
  contentMd: '본문',
  excerpt: '요약',
  coverImageUrl: '/uploads/cover.webp',
  categoryId: 1,
  tags: ['NestJS', 'Prisma'],
  seoTitle: 'SEO 제목',
  seoDescription: 'SEO 설명',
  isFeatured: false,
});

describe('diffFields: 본문 밖 필드', () => {
  it('모두 같으면 빈 목록이다(화면은 "내용이 같습니다.")', async () => {
    const { diffFields } = await loadModule();

    expect(diffFields(baseFields(), baseFields())).toEqual([]);
  });

  it('본문(contentMd)만 다르면 필드 목록에 넣지 않는다(본문은 줄 비교가 맡는다)', async () => {
    const { diffFields } = await loadModule();

    expect(diffFields(baseFields(), { ...baseFields(), contentMd: '다른 본문' })).toEqual([]);
  });

  it('다른 필드만 { name, label, server, mine }으로 알려 준다', async () => {
    const { diffFields } = await loadModule();

    const diff = diffFields(baseFields(), {
      ...baseFields(),
      title: '내 제목',
      excerpt: '내 요약',
    });

    expect(diff).toEqual([
      { name: 'title', label: '제목', server: '제목', mine: '내 제목' },
      { name: 'excerpt', label: '요약', server: '요약', mine: '내 요약' },
    ]);
  });

  it('필드 이름(label): 제목·주소·요약·커버·카테고리·태그·SEO 제목·SEO 설명·Featured', async () => {
    const { diffFields } = await loadModule();
    const mine: EditorFields = {
      title: 'x',
      slug: 'x',
      contentMd: '본문',
      excerpt: 'x',
      coverImageUrl: 'x',
      categoryId: 2,
      tags: ['x'],
      seoTitle: 'x',
      seoDescription: 'x',
      isFeatured: true,
    };

    const diff = diffFields(baseFields(), mine);

    expect(diff.map((item) => [item.name, item.label])).toEqual([
      ['title', '제목'],
      ['slug', '주소'],
      ['excerpt', '요약'],
      ['coverImageUrl', '커버'],
      ['categoryId', '카테고리'],
      ['tags', '태그'],
      ['seoTitle', 'SEO 제목'],
      ['seoDescription', 'SEO 설명'],
      ['isFeatured', 'Featured'],
    ]);
  });

  it('태그는 ", "로 잇고, 카테고리는 id, Featured는 "예"·"아니오"로 보인다', async () => {
    const { diffFields } = await loadModule();

    const diff = diffFields(baseFields(), {
      ...baseFields(),
      tags: ['React', 'Next.js', 'Vitest'],
      categoryId: 2,
      isFeatured: true,
    });

    const byName = Object.fromEntries(diff.map((item) => [item.name, item]));
    expect(byName.tags).toMatchObject({ server: 'NestJS, Prisma', mine: 'React, Next.js, Vitest' });
    expect(byName.categoryId).toMatchObject({ server: '1', mine: '2' });
    expect(byName.isFeatured).toMatchObject({ server: '아니오', mine: '예' });
  });

  it('빈 값(빈 글자·카테고리 없음·태그 없음)은 "(없음)"으로 보인다', async () => {
    const { diffFields } = await loadModule();

    const diff = diffFields(baseFields(), {
      ...baseFields(),
      coverImageUrl: '',
      categoryId: null,
      tags: [],
      seoTitle: '',
    });

    const byName = Object.fromEntries(diff.map((item) => [item.name, item]));
    expect(byName.coverImageUrl).toMatchObject({ server: '/uploads/cover.webp', mine: '(없음)' });
    expect(byName.categoryId).toMatchObject({ server: '1', mine: '(없음)' });
    expect(byName.tags).toMatchObject({ server: 'NestJS, Prisma', mine: '(없음)' });
    expect(byName.seoTitle).toMatchObject({ server: 'SEO 제목', mine: '(없음)' });
  });

  it('서버 쪽이 비어 있으면 서버 값이 "(없음)"이다', async () => {
    const { diffFields } = await loadModule();

    const diff = diffFields({ ...baseFields(), excerpt: '', tags: [] }, baseFields());

    const byName = Object.fromEntries(diff.map((item) => [item.name, item]));
    expect(byName.excerpt).toMatchObject({ server: '(없음)', mine: '요약' });
    expect(byName.tags).toMatchObject({ server: '(없음)', mine: 'NestJS, Prisma' });
  });

  it('태그 순서만 달라도 다른 값으로 본다', async () => {
    const { diffFields } = await loadModule();

    const diff = diffFields(baseFields(), { ...baseFields(), tags: ['Prisma', 'NestJS'] });

    expect(diff).toEqual([
      { name: 'tags', label: '태그', server: 'NestJS, Prisma', mine: 'Prisma, NestJS' },
    ]);
  });
});
