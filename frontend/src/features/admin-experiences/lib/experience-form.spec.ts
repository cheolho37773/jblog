import { describe, expect, it } from 'vitest';

/**
 * M4-09 ① 선작성: 경력 입력 검사·저장 계획 planExperienceSave (지시서 동작 규약 9·10·12, 테스트 대상 인터페이스 experience-form.ts).
 * - 앞뒤 공백을 뺀 값으로 검사·비교·전송한다. 글자 수는 이모지를 1자로 센다.
 * - 날짜는 서버 isCalendarDate(backend portfolio-field-decorators.ts)와 같다: /^(\d{4})-(\d{2})-(\d{2})$/ + Date.UTC 왕복.
 *   즉 연도는 정확히 4자리(5자리 불가), 0099처럼 100 미만은 Date.UTC가 1900년대로 바꿔 거부, 2월 30일·윤년 아닌 해의 2월 29일 거부.
 * - 편집은 바뀐 필드만 보낸다. 진행 중으로 바꾸면 endedOn: null, 로고를 비우면 logoUrl: null.
 * - 새 경력의 비운 endedOn·logoUrl은 보내지 않거나 null로 보내도 된다(지시서가 정하지 않았다).
 */

interface Experience {
  id: number;
  company: string;
  role: string;
  startedOn: string;
  endedOn: string | null;
  description: string;
  logoUrl: string | null;
  sortOrder: number;
}
interface FormInput {
  company: string;
  role: string;
  logoUrl: string;
  startedOn: string;
  endedOn: string;
  isCurrent: boolean;
  description: string;
}
type Plan =
  | { type: 'invalid'; errors: Record<string, string> }
  | { type: 'create'; input: Record<string, unknown> }
  | { type: 'unchanged' }
  | { type: 'update'; change: Record<string, unknown> };
interface FormModule {
  planExperienceSave(original: Experience | undefined, input: FormInput): Plan;
}

const form = (): Promise<FormModule> => {
  const path = './experience-form';
  return import(/* @vite-ignore */ path) as Promise<FormModule>;
};

const MESSAGES = {
  company: '회사는 1~100자로 입력해 주세요.',
  role: '직함은 1~100자로 입력해 주세요.',
  description: '설명은 1~5000자로 입력해 주세요.',
  media: 'http(s) 주소나 업로드한 파일 주소를 입력해 주세요.',
  startedOn: '시작일을 입력해 주세요.',
  endedOnRequired: '종료일을 입력하거나 현재 진행 중을 선택해 주세요.',
  endedOnBefore: '종료일은 시작일보다 빠를 수 없습니다.',
};

const valid = (extra: Partial<FormInput> = {}): FormInput => ({
  company: '회사',
  role: '직함',
  logoUrl: '',
  startedOn: '2024-01-01',
  endedOn: '2024-06-30',
  isCurrent: false,
  description: '설명',
  ...extra,
});

const stored = (extra: Partial<Experience> = {}): Experience => ({
  id: 5,
  company: '회사',
  role: '직함',
  startedOn: '2024-01-01',
  endedOn: '2024-06-30',
  description: '설명',
  logoUrl: null,
  sortOrder: 0,
  ...extra,
});

/** 저장된 경력과 같은 값의 폼 입력. */
const same = (original: Experience): FormInput => ({
  company: original.company,
  role: original.role,
  logoUrl: original.logoUrl ?? '',
  startedOn: original.startedOn,
  endedOn: original.endedOn ?? '',
  isCurrent: original.endedOn === null,
  description: original.description,
});

async function errorsOf(input: FormInput, original?: Experience): Promise<Record<string, string>> {
  const { planExperienceSave } = await form();
  const plan = planExperienceSave(original, input);
  if (plan.type !== 'invalid') throw new Error(`invalid가 아니다: ${JSON.stringify(plan)}`);
  return plan.errors;
}

describe('새 경력: create', () => {
  it('모두 채우면 공백을 뺀 전체 값으로 create 계획을 만든다', async () => {
    const { planExperienceSave } = await form();

    const plan = planExperienceSave(
      undefined,
      valid({
        company: '  회사  ',
        role: ' 직함 ',
        description: '  첫 줄\n둘째 줄  ',
        logoUrl: '  /uploads/2026/12/a.png  ',
      }),
    );

    expect(plan).toEqual({
      type: 'create',
      input: {
        company: '회사',
        role: '직함',
        startedOn: '2024-01-01',
        endedOn: '2024-06-30',
        description: '첫 줄\n둘째 줄',
        logoUrl: '/uploads/2026/12/a.png',
      },
    });
  });

  it('로고를 비우면 logoUrl은 없거나 null이다', async () => {
    const { planExperienceSave } = await form();

    const plan = planExperienceSave(undefined, valid({ logoUrl: '   ' }));

    expect(plan.type).toBe('create');
    expect((plan as { input: { logoUrl?: unknown } }).input.logoUrl ?? null).toBeNull();
  });

  it('현재 진행 중이면 입력해 둔 종료일을 버리고 endedOn은 없거나 null이다', async () => {
    const { planExperienceSave } = await form();

    const plan = planExperienceSave(undefined, valid({ isCurrent: true, endedOn: '2024-06-30' }));

    expect(plan.type).toBe('create');
    expect((plan as { input: { endedOn?: unknown } }).input.endedOn ?? null).toBeNull();
  });

  it('현재 진행 중이면 잘못된 종료일이 남아 있어도 막지 않는다', async () => {
    const { planExperienceSave } = await form();

    const plan = planExperienceSave(
      undefined,
      valid({ isCurrent: true, startedOn: '2024-06-30', endedOn: '2024-01-01' }),
    );

    expect(plan.type).toBe('create');
  });
});

describe('입력 검사: 회사·직함·설명 (규약 10)', () => {
  it('빈 값·공백뿐인 값은 필드별 문구로 막는다', async () => {
    const errors = await errorsOf(valid({ company: ' ', role: '', description: '\n\t' }));

    expect(errors).toEqual({
      company: MESSAGES.company,
      role: MESSAGES.role,
      description: MESSAGES.description,
    });
  });

  it('회사·직함은 100자까지, 설명은 5000자까지 된다', async () => {
    const { planExperienceSave } = await form();

    expect(
      planExperienceSave(
        undefined,
        valid({ company: 'a'.repeat(100), role: 'b'.repeat(100), description: 'c'.repeat(5000) }),
      ).type,
    ).toBe('create');
    expect(
      await errorsOf(
        valid({ company: 'a'.repeat(101), role: 'b'.repeat(101), description: 'c'.repeat(5001) }),
      ),
    ).toEqual({
      company: MESSAGES.company,
      role: MESSAGES.role,
      description: MESSAGES.description,
    });
  });

  it('글자 수는 이모지를 1자로 센다', async () => {
    const { planExperienceSave } = await form();

    expect(planExperienceSave(undefined, valid({ company: '😀'.repeat(100) })).type).toBe('create');
    expect(await errorsOf(valid({ company: '😀'.repeat(101) }))).toEqual({
      company: MESSAGES.company,
    });
    expect(planExperienceSave(undefined, valid({ description: '😀'.repeat(5000) })).type).toBe(
      'create',
    );
  });

  it('앞뒤 공백은 글자 수에 넣지 않는다(100자 + 공백)', async () => {
    const { planExperienceSave } = await form();

    expect(planExperienceSave(undefined, valid({ company: ` ${'a'.repeat(100)} ` })).type).toBe(
      'create',
    );
  });
});

describe('입력 검사: 로고 (규약 10, 프로필 아바타와 같은 규칙)', () => {
  const ACCEPTED = [
    '',
    '   ',
    'https://example.com/a.png',
    'http://example.com',
    '/uploads/2026/12/a.png',
    `https://example.com/${'a'.repeat(480)}`,
  ];
  const REJECTED = [
    'ftp://example.com/a.png',
    'example.com/a.png',
    '//example.com/a.png',
    'javascript:alert(1)',
    'HTTPS://example.com/a.png',
    'http:///a.png',
    '/uploads/',
    '/uploads/a b.png',
    '/other/a.png',
    `https://example.com/${'a'.repeat(481)}`,
  ];

  it.each(ACCEPTED)('받는다: %j', async (logoUrl) => {
    const { planExperienceSave } = await form();

    expect(planExperienceSave(undefined, valid({ logoUrl })).type).toBe('create');
  });

  it.each(REJECTED)('거른다: %j', async (logoUrl) => {
    expect(await errorsOf(valid({ logoUrl }))).toEqual({ logoUrl: MESSAGES.media });
  });
});

describe('입력 검사: 날짜 — 서버 isCalendarDate와 같다 (규약 10)', () => {
  // 서버에서 같은 값을 받는지는 풀스택 E2E(e2e/fullstack/admin-experiences.spec.ts)가 API로 확인한다. 두 목록은 같아야 한다.
  const DATE_CASES: Array<[value: string, accepted: boolean]> = [
    ['2024-02-29', true],
    ['2000-02-29', true],
    ['0100-01-01', true],
    ['9999-12-31', true],
    ['2025-02-29', false],
    ['2025-02-30', false],
    ['2025-04-31', false],
    ['1900-02-29', false],
    ['2025-13-01', false],
    ['2025-00-10', false],
    ['2025-01-00', false],
    ['2025-01-32', false],
    ['0099-12-31', false],
    ['0000-01-01', false],
    ['20255-01-01', false],
    ['+20255-01-01', false],
    ['2025-1-1', false],
    ['25-01-01', false],
    ['2025/01/01', false],
    ['2025-01-01T00:00', false],
    ['2025-01-011', false],
    ['', false],
    ['abcd-ef-gh', false],
  ];

  it.each(DATE_CASES)('시작일 %j → 받음 %s', async (value, accepted) => {
    const { planExperienceSave } = await form();
    // 종료일은 시작일 이후로 맞춰 시작일 판정만 본다. 5자리 연도는 문자열 비교로도 뒤이므로 진행 중으로 둔다.
    const plan = planExperienceSave(undefined, valid({ startedOn: value, isCurrent: true }));

    if (accepted) expect(plan.type).toBe('create');
    else {
      expect(plan.type).toBe('invalid');
      expect((plan as { errors: Record<string, string> }).errors.startedOn).toBe(
        MESSAGES.startedOn,
      );
    }
  });

  it.each(DATE_CASES.filter(([value]) => value !== ''))(
    '종료일 %j → 받음 %s(시작일이 0100-01-01일 때)',
    async (value, accepted) => {
      const { planExperienceSave } = await form();

      const plan = planExperienceSave(
        undefined,
        valid({ startedOn: '0100-01-01', endedOn: value }),
      );

      if (accepted) expect(plan.type).toBe('create');
      else {
        expect(plan.type).toBe('invalid');
        expect((plan as { errors: Record<string, string> }).errors.endedOn).toBeDefined();
      }
    },
  );

  it('시작일이 틀리면 앞뒤 비교를 하지 않아 종료일 오류는 없다', async () => {
    const errors = await errorsOf(valid({ startedOn: '2025-02-30', endedOn: '2000-01-01' }));

    expect(errors).toEqual({ startedOn: MESSAGES.startedOn });
  });

  it('종료일이 비었고 진행 중이 아니면 필수 문구다', async () => {
    expect(await errorsOf(valid({ endedOn: '' }))).toEqual({
      endedOn: MESSAGES.endedOnRequired,
    });
    expect(await errorsOf(valid({ endedOn: '  ' }))).toEqual({
      endedOn: MESSAGES.endedOnRequired,
    });
  });

  it('종료일 < 시작일은 "종료일은 시작일보다 빠를 수 없습니다."다', async () => {
    expect(await errorsOf(valid({ startedOn: '2024-06-30', endedOn: '2024-06-29' }))).toEqual({
      endedOn: MESSAGES.endedOnBefore,
    });
  });

  it('같은 날은 된다', async () => {
    const { planExperienceSave } = await form();

    expect(
      planExperienceSave(undefined, valid({ startedOn: '2024-06-30', endedOn: '2024-06-30' })).type,
    ).toBe('create');
  });

  it('여러 필드가 함께 틀리면 틀린 필드마다 하나씩 담는다', async () => {
    const errors = await errorsOf({
      company: '',
      role: '',
      logoUrl: 'ftp://x',
      startedOn: '',
      endedOn: '',
      isCurrent: false,
      description: '',
    });

    expect(Object.keys(errors).sort()).toEqual(
      ['company', 'description', 'endedOn', 'logoUrl', 'role', 'startedOn'].sort(),
    );
  });
});

describe('편집: 바뀐 필드만 보낸다 (규약 12)', () => {
  it('바뀐 것이 없으면 unchanged다', async () => {
    const { planExperienceSave } = await form();
    const original = stored({ logoUrl: '/uploads/a.png' });

    expect(planExperienceSave(original, same(original))).toEqual({ type: 'unchanged' });
  });

  it('앞뒤 공백만 다르면 unchanged다', async () => {
    const { planExperienceSave } = await form();
    const original = stored();

    const plan = planExperienceSave(original, {
      ...same(original),
      company: ' 회사 ',
      description: ' 설명\n',
      logoUrl: '  ',
    });

    expect(plan).toEqual({ type: 'unchanged' });
  });

  it.each<[string, Partial<FormInput>, Record<string, unknown>]>([
    ['회사', { company: '새 회사' }, { company: '새 회사' }],
    ['직함', { role: '새 직함' }, { role: '새 직함' }],
    ['설명', { description: '새 설명' }, { description: '새 설명' }],
    ['시작일', { startedOn: '2024-02-01' }, { startedOn: '2024-02-01' }],
    ['종료일', { endedOn: '2024-12-31' }, { endedOn: '2024-12-31' }],
    ['로고', { logoUrl: 'https://example.com/l.png' }, { logoUrl: 'https://example.com/l.png' }],
  ])('%s만 바꾸면 그것만 보낸다', async (_name, patch, expected) => {
    const { planExperienceSave } = await form();
    const original = stored();

    expect(planExperienceSave(original, { ...same(original), ...patch })).toEqual({
      type: 'update',
      change: expected,
    });
  });

  it('여러 필드를 바꾸면 바뀐 것만 모두 보낸다', async () => {
    const { planExperienceSave } = await form();
    const original = stored();

    const plan = planExperienceSave(original, {
      ...same(original),
      company: '새 회사',
      description: '새 설명',
    });

    expect(plan).toEqual({
      type: 'update',
      change: { company: '새 회사', description: '새 설명' },
    });
  });

  it('끝난 경력을 진행 중으로 바꾸면 endedOn: null만 보낸다', async () => {
    const { planExperienceSave } = await form();
    const original = stored();

    const plan = planExperienceSave(original, { ...same(original), isCurrent: true });

    expect(plan).toEqual({ type: 'update', change: { endedOn: null } });
  });

  it('진행 중인 경력을 그대로 두면(남아 있는 종료일 입력과 무관하게) unchanged다', async () => {
    const { planExperienceSave } = await form();
    const original = stored({ endedOn: null });

    expect(
      planExperienceSave(original, { ...same(original), endedOn: '2020-01-01', isCurrent: true }),
    ).toEqual({ type: 'unchanged' });
  });

  it('진행 중이던 경력에 종료일을 넣으면 endedOn만 보낸다', async () => {
    const { planExperienceSave } = await form();
    const original = stored({ endedOn: null });

    const plan = planExperienceSave(original, {
      ...same(original),
      isCurrent: false,
      endedOn: '2024-12-31',
    });

    expect(plan).toEqual({ type: 'update', change: { endedOn: '2024-12-31' } });
  });

  it('로고를 비우면 logoUrl: null이다', async () => {
    const { planExperienceSave } = await form();
    const original = stored({ logoUrl: '/uploads/a.png' });

    const plan = planExperienceSave(original, { ...same(original), logoUrl: '' });

    expect(plan).toEqual({ type: 'update', change: { logoUrl: null } });
  });

  it('로고가 원래 없고 비워 둔 채면 logoUrl을 보내지 않는다', async () => {
    const { planExperienceSave } = await form();
    const original = stored({ logoUrl: null });

    const plan = planExperienceSave(original, { ...same(original), company: '새 회사' });

    expect((plan as { change: Record<string, unknown> }).change).not.toHaveProperty('logoUrl');
  });

  it('편집에서도 검사한다: 회사를 지우면 invalid다', async () => {
    const original = stored();

    expect(await errorsOf({ ...same(original), company: '' }, original)).toEqual({
      company: MESSAGES.company,
    });
  });

  it('저장된 종료일보다 늦은 시작일은 합친 값으로 검사해 invalid다', async () => {
    const original = stored({ startedOn: '2024-01-01', endedOn: '2024-06-30' });

    expect(await errorsOf({ ...same(original), startedOn: '2024-07-01' }, original)).toEqual({
      endedOn: MESSAGES.endedOnBefore,
    });
  });
});
