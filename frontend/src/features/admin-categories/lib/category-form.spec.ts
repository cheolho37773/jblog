import { describe, expect, it } from 'vitest';

/**
 * M3-18 ① 선작성: 카테고리 입력 도구 (지시서 규약 5·7·8, "테스트 대상 인터페이스" category-form.ts).
 * - validateCategoryForm: 이름(앞뒤 공백 제거 뒤 1~50자), slug(입력했을 때 ^[a-z0-9-]+$ 1~100자, 편집에서는 비울 수 없다).
 * - changedFields: 바뀐 필드만(이름은 앞뒤 공백 제거 뒤 비교·전송).
 * - swapOrder: 이웃과 자리를 바꾼 새 배열(원본 불변, 끝에서는 그대로).
 */

type Mode = 'create' | 'edit';
interface FormModule {
  validateCategoryForm(
    input: { name: string; slug: string },
    mode: Mode,
  ): { name?: string; slug?: string };
  changedFields(
    original: Record<string, unknown>,
    input: { name: string; slug: string; isActive: boolean },
  ): { name?: string; slug?: string; isActive?: boolean };
  swapOrder(ids: number[], index: number, direction: 'up' | 'down'): number[];
}

async function loadForm(): Promise<FormModule> {
  const path = './category-form';
  return (await import(/* @vite-ignore */ path)) as FormModule;
}

const NAME_MESSAGE = '이름은 1~50자로 입력해 주세요.';
const SLUG_MESSAGE = 'slug는 영문 소문자·숫자·하이픈(-)으로 100자까지 입력해 주세요.';
const SLUG_REQUIRED_MESSAGE = 'slug를 입력해 주세요.';

describe('validateCategoryForm: 이름', () => {
  it.each(['create', 'edit'] as const)('%s: 1자와 50자는 통과한다', async (mode) => {
    const { validateCategoryForm } = await loadForm();

    expect(validateCategoryForm({ name: '가', slug: 'a' }, mode).name).toBeUndefined();
    expect(validateCategoryForm({ name: '가'.repeat(50), slug: 'a' }, mode).name).toBeUndefined();
  });

  it.each(['create', 'edit'] as const)('%s: 빈 값·공백뿐인 값은 거부한다', async (mode) => {
    const { validateCategoryForm } = await loadForm();

    expect(validateCategoryForm({ name: '', slug: 'a' }, mode).name).toBe(NAME_MESSAGE);
    expect(validateCategoryForm({ name: '   ', slug: 'a' }, mode).name).toBe(NAME_MESSAGE);
  });

  it.each(['create', 'edit'] as const)('%s: 51자는 거부한다', async (mode) => {
    const { validateCategoryForm } = await loadForm();

    expect(validateCategoryForm({ name: '가'.repeat(51), slug: 'a' }, mode).name).toBe(
      NAME_MESSAGE,
    );
  });

  it('앞뒤 공백은 제거한 길이로 센다(공백 포함 52자라도 제거 후 50자면 통과)', async () => {
    const { validateCategoryForm } = await loadForm();

    expect(
      validateCategoryForm({ name: ` ${'가'.repeat(50)} `, slug: 'a' }, 'create').name,
    ).toBeUndefined();
  });
});

describe('validateCategoryForm: slug', () => {
  it('새 카테고리에서는 slug를 비워도 된다(이름으로 만든다)', async () => {
    const { validateCategoryForm } = await loadForm();

    expect(validateCategoryForm({ name: '이름', slug: '' }, 'create')).toEqual({});
  });

  it('편집에서는 slug를 비우면 "slug를 입력해 주세요."다', async () => {
    const { validateCategoryForm } = await loadForm();

    expect(validateCategoryForm({ name: '이름', slug: '' }, 'edit').slug).toBe(
      SLUG_REQUIRED_MESSAGE,
    );
  });

  it.each(['create', 'edit'] as const)(
    '%s: 영문 소문자·숫자·하이픈 1~100자는 통과한다',
    async (mode) => {
      const { validateCategoryForm } = await loadForm();

      expect(validateCategoryForm({ name: 'n', slug: 'a-b-1' }, mode).slug).toBeUndefined();
      expect(validateCategoryForm({ name: 'n', slug: 'a'.repeat(100) }, mode).slug).toBeUndefined();
    },
  );

  it.each(['create', 'edit'] as const)('%s: 대문자·공백·밑줄·한글은 거부한다', async (mode) => {
    const { validateCategoryForm } = await loadForm();

    for (const slug of ['Abc', 'a b', 'a_b', '가나']) {
      expect(validateCategoryForm({ name: 'n', slug }, mode).slug, slug).toBe(SLUG_MESSAGE);
    }
  });

  it.each(['create', 'edit'] as const)('%s: 101자는 거부한다', async (mode) => {
    const { validateCategoryForm } = await loadForm();

    expect(validateCategoryForm({ name: 'n', slug: 'a'.repeat(101) }, mode).slug).toBe(
      SLUG_MESSAGE,
    );
  });

  it('이름·slug 오류를 함께 돌려준다', async () => {
    const { validateCategoryForm } = await loadForm();

    expect(validateCategoryForm({ name: '', slug: 'BAD' }, 'create')).toEqual({
      name: NAME_MESSAGE,
      slug: SLUG_MESSAGE,
    });
  });
});

describe('changedFields: 바뀐 필드만', () => {
  const original = {
    id: 1,
    name: '백엔드',
    slug: 'backend',
    sortOrder: 0,
    isActive: true,
    postCount: 3,
    draftOnlyCount: 0,
  };

  it('아무것도 안 바뀌면 빈 객체다', async () => {
    const { changedFields } = await loadForm();

    expect(changedFields(original, { name: '백엔드', slug: 'backend', isActive: true })).toEqual(
      {},
    );
  });

  it('이름만 바뀌면 이름만 돌려준다(slug는 그대로)', async () => {
    const { changedFields } = await loadForm();

    expect(changedFields(original, { name: '서버', slug: 'backend', isActive: true })).toEqual({
      name: '서버',
    });
  });

  it('이름은 앞뒤 공백을 제거한 값으로 비교·전송한다', async () => {
    const { changedFields } = await loadForm();

    expect(
      changedFields(original, { name: '  백엔드  ', slug: 'backend', isActive: true }),
    ).toEqual({});
    expect(changedFields(original, { name: '  서버  ', slug: 'backend', isActive: true })).toEqual({
      name: '서버',
    });
  });

  it('slug만 바뀌면 slug만, 활성만 바뀌면 isActive만(false 포함) 돌려준다', async () => {
    const { changedFields } = await loadForm();

    expect(changedFields(original, { name: '백엔드', slug: 'server', isActive: true })).toEqual({
      slug: 'server',
    });
    expect(changedFields(original, { name: '백엔드', slug: 'backend', isActive: false })).toEqual({
      isActive: false,
    });
  });

  it('여럿이 바뀌면 바뀐 것을 모두 돌려준다', async () => {
    const { changedFields } = await loadForm();

    expect(changedFields(original, { name: '서버', slug: 'server', isActive: false })).toEqual({
      name: '서버',
      slug: 'server',
      isActive: false,
    });
  });
});

describe('swapOrder: 이웃과 자리 바꾸기', () => {
  it('위로: 앞 이웃과 바꾼다', async () => {
    const { swapOrder } = await loadForm();

    expect(swapOrder([1, 2, 3], 1, 'up')).toEqual([2, 1, 3]);
  });

  it('아래로: 뒤 이웃과 바꾼다', async () => {
    const { swapOrder } = await loadForm();

    expect(swapOrder([1, 2, 3], 1, 'down')).toEqual([1, 3, 2]);
  });

  it('맨 위의 위로·맨 아래의 아래로는 그대로 돌려준다', async () => {
    const { swapOrder } = await loadForm();

    expect(swapOrder([1, 2, 3], 0, 'up')).toEqual([1, 2, 3]);
    expect(swapOrder([1, 2, 3], 2, 'down')).toEqual([1, 2, 3]);
  });

  it('원본 배열을 바꾸지 않는다', async () => {
    const { swapOrder } = await loadForm();
    const ids = [1, 2, 3];

    const result = swapOrder(ids, 0, 'down');

    expect(ids).toEqual([1, 2, 3]);
    expect(result).not.toBe(ids);
  });
});
