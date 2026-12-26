import { describe, expect, it } from 'vitest';

/**
 * M4-08a ① 선작성: 기술스택 입력 도구 planTechStackSave (지시서 동작 규약 9·10, "테스트 대상 인터페이스" tech-stack-form.ts).
 * - 이름: 앞뒤 공백 제거 뒤 1~50자 "이름은 1~50자로 입력해 주세요."
 * - slug: ^[a-z0-9-]+$ 100자까지, 카테고리와 같은 문구. 새 기술은 비워도 되고(서버가 이름으로 만든다) 편집에서 비우면 "slug를 입력해 주세요."
 * - 아이콘 키: ^[a-z0-9]+$ 1~100자 "아이콘 키는 영문 소문자·숫자로 100자까지 입력해 주세요. 아래에서 로고를 골라도 됩니다."
 * - 편집은 바뀐 필드만 보내고(이름은 앞뒤 공백 제거 값으로 비교), 바뀐 것이 없으면 unchanged.
 */

type Original = {
  id: number;
  name: string;
  slug: string;
  iconKey: string;
  category: string | null;
  showOnHome: boolean;
  sortOrder: number;
  projectCount: number;
};
type Input = { name: string; slug: string; iconKey: string; showOnHome: boolean };
type Errors = { name?: string; slug?: string; iconKey?: string };
type Plan =
  | { type: 'invalid'; errors: Errors }
  | { type: 'create'; input: { name: string; iconKey: string; slug?: string; showOnHome: boolean } }
  | { type: 'unchanged' }
  | {
      type: 'update';
      change: { name?: string; slug?: string; iconKey?: string; showOnHome?: boolean };
    };
type PlanFn = (original: Original | undefined, input: Input) => Plan;

async function loadPlan(): Promise<PlanFn> {
  const path = './tech-stack-form';
  return ((await import(/* @vite-ignore */ path)) as { planTechStackSave: PlanFn })
    .planTechStackSave;
}

const NAME_MESSAGE = '이름은 1~50자로 입력해 주세요.';
const SLUG_MESSAGE = 'slug는 영문 소문자·숫자·하이픈(-)으로 100자까지 입력해 주세요.';
const SLUG_REQUIRED_MESSAGE = 'slug를 입력해 주세요.';
const ICON_MESSAGE =
  '아이콘 키는 영문 소문자·숫자로 100자까지 입력해 주세요. 아래에서 로고를 골라도 됩니다.';

const original: Original = {
  id: 3,
  name: 'TypeScript',
  slug: 'typescript',
  iconKey: 'typescript',
  category: null,
  showOnHome: true,
  sortOrder: 0,
  projectCount: 2,
};
const input = (extra: Partial<Input> = {}): Input => ({
  name: 'TypeScript',
  slug: 'typescript',
  iconKey: 'typescript',
  showOnHome: true,
  ...extra,
});
const errorsOf = (plan: Plan): Errors => {
  if (plan.type !== 'invalid') throw new Error(`invalid가 아니다: ${plan.type}`);
  return plan.errors;
};

describe('planTechStackSave: 새 기술', () => {
  it('slug를 비우면 이름(앞뒤 공백 제거)·아이콘 키·showOnHome만 보내고 slug는 보내지 않는다', async () => {
    const plan = await loadPlan();

    expect(plan(undefined, input({ name: '  Rust  ', slug: '', iconKey: 'rust' }))).toEqual({
      type: 'create',
      input: { name: 'Rust', iconKey: 'rust', showOnHome: true },
    });
  });

  it('slug를 입력하면 함께 보낸다', async () => {
    const plan = await loadPlan();

    expect(plan(undefined, input({ name: 'Rust', slug: 'rust-lang', iconKey: 'rust' }))).toEqual({
      type: 'create',
      input: { name: 'Rust', slug: 'rust-lang', iconKey: 'rust', showOnHome: true },
    });
  });

  it('Home 노출을 끄면 showOnHome: false를 보낸다', async () => {
    const plan = await loadPlan();

    const result = plan(undefined, input({ slug: '', showOnHome: false }));

    expect(result).toMatchObject({ type: 'create', input: { showOnHome: false } });
  });

  it('이름이 비거나 공백뿐이거나 51자면 invalid(이름 오류)다', async () => {
    const plan = await loadPlan();

    for (const name of ['', '   ', '가'.repeat(51)]) {
      expect(errorsOf(plan(undefined, input({ name, slug: '' }))).name, name).toBe(NAME_MESSAGE);
    }
  });

  it('이름 1자와 50자는 통과한다', async () => {
    const plan = await loadPlan();

    for (const name of ['가', '가'.repeat(50)]) {
      expect(plan(undefined, input({ name, slug: '' })).type, name).toBe('create');
    }
  });

  it('이름은 앞뒤 공백을 뺀 길이로 센다(공백 포함 52자여도 trim 50자면 통과)', async () => {
    const plan = await loadPlan();

    expect(plan(undefined, input({ name: ` ${'가'.repeat(50)} `, slug: '' })).type).toBe('create');
  });

  it.each(['Upper', 'with space', 'under_score', '한글', 'a.b', 'a'.repeat(101)])(
    'slug "%s"는 invalid(slug 오류)다',
    async (slug) => {
      const plan = await loadPlan();

      expect(errorsOf(plan(undefined, input({ slug }))).slug).toBe(SLUG_MESSAGE);
    },
  );

  it('slug 100자와 하이픈·숫자는 통과한다', async () => {
    const plan = await loadPlan();

    expect(plan(undefined, input({ slug: 'a'.repeat(100) })).type).toBe('create');
    expect(plan(undefined, input({ slug: 'next-js-14' })).type).toBe('create');
  });

  it.each(['', 'node.js', 'Node', 'with-hyphen', 'under_score', 'a b', 'a'.repeat(101)])(
    '아이콘 키 "%s"는 invalid(아이콘 키 오류)다',
    async (iconKey) => {
      const plan = await loadPlan();

      expect(errorsOf(plan(undefined, input({ slug: '', iconKey }))).iconKey).toBe(ICON_MESSAGE);
    },
  );

  it('아이콘 키 1자와 100자(소문자·숫자)는 통과한다', async () => {
    const plan = await loadPlan();

    expect(plan(undefined, input({ slug: '', iconKey: 'a' })).type).toBe('create');
    expect(plan(undefined, input({ slug: '', iconKey: `a1${'b'.repeat(98)}` })).type).toBe(
      'create',
    );
  });

  it('여러 필드가 틀리면 오류를 한꺼번에 담는다', async () => {
    const plan = await loadPlan();

    const errors = errorsOf(plan(undefined, input({ name: '', slug: 'BAD', iconKey: 'a.b' })));

    expect(errors).toEqual({ name: NAME_MESSAGE, slug: SLUG_MESSAGE, iconKey: ICON_MESSAGE });
  });

  it('로고가 없는 키(java 같은)도 형식에 맞으면 create다(저장할 수 있다, 규약 12)', async () => {
    const plan = await loadPlan();

    expect(plan(undefined, input({ name: 'Java', slug: '', iconKey: 'java' })).type).toBe('create');
  });
});

describe('planTechStackSave: 편집', () => {
  it('이름만 바꾸면 이름만 보낸다', async () => {
    const plan = await loadPlan();

    expect(plan(original, input({ name: 'TS' }))).toEqual({
      type: 'update',
      change: { name: 'TS' },
    });
  });

  it('slug만·아이콘 키만·Home 노출만 바꾸면 그것만 보낸다', async () => {
    const plan = await loadPlan();

    expect(plan(original, input({ slug: 'ts' }))).toEqual({
      type: 'update',
      change: { slug: 'ts' },
    });
    expect(plan(original, input({ iconKey: 'javascript' }))).toEqual({
      type: 'update',
      change: { iconKey: 'javascript' },
    });
    expect(plan(original, input({ showOnHome: false }))).toEqual({
      type: 'update',
      change: { showOnHome: false },
    });
  });

  it('여러 개를 바꾸면 바뀐 것만 모아 보낸다', async () => {
    const plan = await loadPlan();

    expect(plan(original, input({ name: 'TS', showOnHome: false }))).toEqual({
      type: 'update',
      change: { name: 'TS', showOnHome: false },
    });
  });

  it('바뀐 것이 없으면 unchanged다', async () => {
    const plan = await loadPlan();

    expect(plan(original, input())).toEqual({ type: 'unchanged' });
  });

  it('이름의 앞뒤 공백만 바뀐 것은 바뀐 것으로 치지 않는다', async () => {
    const plan = await loadPlan();

    expect(plan(original, input({ name: '  TypeScript  ' }))).toEqual({ type: 'unchanged' });
  });

  it('이름을 바꾸면 앞뒤 공백을 뺀 값을 보낸다', async () => {
    const plan = await loadPlan();

    expect(plan(original, input({ name: '  TS  ' }))).toEqual({
      type: 'update',
      change: { name: 'TS' },
    });
  });

  it('편집에서 slug를 비우면 invalid("slug를 입력해 주세요.")다', async () => {
    const plan = await loadPlan();

    expect(errorsOf(plan(original, input({ slug: '' }))).slug).toBe(SLUG_REQUIRED_MESSAGE);
  });

  it('편집에서 이름을 지우거나 아이콘 키 형식이 틀리면 invalid다', async () => {
    const plan = await loadPlan();

    expect(errorsOf(plan(original, input({ name: ' ' }))).name).toBe(NAME_MESSAGE);
    expect(errorsOf(plan(original, input({ iconKey: 'a.b' }))).iconKey).toBe(ICON_MESSAGE);
  });

  it('검사에서 막히면 바뀐 것이 있어도 update가 아니라 invalid다', async () => {
    const plan = await loadPlan();

    expect(plan(original, input({ name: 'ok', slug: 'BAD' })).type).toBe('invalid');
  });

  it('로고가 없는 키로 바꾸는 편집도 update다', async () => {
    const plan = await loadPlan();

    expect(plan(original, input({ iconKey: 'java' }))).toEqual({
      type: 'update',
      change: { iconKey: 'java' },
    });
  });
});
