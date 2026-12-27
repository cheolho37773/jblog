import { describe, expect, it } from 'vitest';

/**
 * M4-10b ① 선작성: 프로젝트 입력 검사·저장 계획 (지시서 동작 규약 11·16·18·19·23, 테스트 대상 인터페이스 project-form.ts).
 * - 앞뒤 공백을 뺀 값으로 검사·비교·전송하고 글자 수는 이모지를 1자로 센다.
 * - 새 프로젝트는 전체를 보내되 비운 선택 필드는 뺀다. 편집은 바뀐 필드만, 비운 선택 필드는 null이다.
 * - 정한 것: 새 프로젝트에서 고른 기술이 없으면 techStackIds는 없거나 []여도 된다(규약 18이 정하지 않았다).
 */

interface Project {
  id: number;
  slug: string;
  title: string;
  summary: string;
  thumbnailUrl: string | null;
  isPublished: boolean;
  isFeatured: boolean;
  sortOrder: number;
  updatedAt: string;
  contentMd: string | null;
  role: string | null;
  startedOn: string | null;
  endedOn: string | null;
  githubUrl: string | null;
  demoUrl: string | null;
  techStacks: Array<{ id: number; name: string; slug: string; iconKey: string }>;
}
interface FormInput {
  title: string;
  summary: string;
  contentMd: string;
  isPublished: boolean;
  isFeatured: boolean;
  slug: string;
  thumbnailUrl: string;
  startedOn: string;
  endedOn: string;
  role: string;
  githubUrl: string;
  demoUrl: string;
  techStackIds: number[];
}
type Plan =
  | { type: 'invalid'; errors: Record<string, string> }
  | { type: 'create'; input: Record<string, unknown> }
  | { type: 'unchanged' }
  | { type: 'update'; change: Record<string, unknown>; slugChanged: boolean };
interface FormModule {
  toFormInput(project?: Project): FormInput;
  planProjectSave(original: Project | undefined, input: FormInput): Plan;
  isProjectDirty(original: Project | undefined, input: FormInput): boolean;
}

const form = (): Promise<FormModule> => {
  const path = './project-form';
  return import(/* @vite-ignore */ path) as Promise<FormModule>;
};

const MESSAGES = {
  title: '제목은 1~200자로 입력해 주세요.',
  summary: '한 줄 요약은 1~60자로 입력해 주세요.',
  contentMd: '본문은 200,000자 이하로 입력해 주세요.',
  slug: '주소는 영문 소문자, 숫자, -로 100자까지 입력해 주세요.',
  media: 'http(s) 주소나 업로드한 파일 주소를 입력해 주세요.',
  thumbnailRequired: '공개하려면 썸네일을 넣어 주세요.',
  date: '날짜를 확인해 주세요.',
  endedOnBefore: '종료일은 시작일보다 빠를 수 없습니다.',
  role: '역할은 100자 이하로 입력해 주세요.',
  link: 'http:// 또는 https://로 시작하는 주소를 입력해 주세요.',
};

const tech = (id: number) => ({ id, name: `기술${id}`, slug: `tech-${id}`, iconKey: 'docker' });

const stored = (extra: Partial<Project> = {}): Project => ({
  id: 5,
  slug: 'stored-project',
  title: '저장된 제목',
  summary: '저장된 요약',
  thumbnailUrl: '/uploads/a.png',
  isPublished: true,
  isFeatured: false,
  sortOrder: 0,
  updatedAt: '2026-12-01T00:00:00.000Z',
  contentMd: '저장된 본문',
  role: 'Backend',
  startedOn: '2025-03-01',
  endedOn: '2025-07-31',
  githubUrl: 'https://git.example.com/a',
  demoUrl: 'https://demo.example.com/a',
  techStacks: [tech(3), tech(1), tech(2)],
  ...extra,
});

const emptyStored = () =>
  stored({
    thumbnailUrl: null,
    isPublished: false,
    contentMd: null,
    role: null,
    startedOn: null,
    endedOn: null,
    githubUrl: null,
    demoUrl: null,
    techStacks: [],
  });

const valid = (extra: Partial<FormInput> = {}): FormInput => ({
  title: '제목',
  summary: '요약',
  contentMd: '본문',
  isPublished: false,
  isFeatured: false,
  slug: '',
  thumbnailUrl: '',
  startedOn: '',
  endedOn: '',
  role: '',
  githubUrl: '',
  demoUrl: '',
  techStackIds: [],
  ...extra,
});

async function planOf(original: Project | undefined, input: FormInput) {
  return (await form()).planProjectSave(original, input);
}
async function errorsOf(extra: Partial<FormInput>, original?: Project) {
  const plan = await planOf(original, valid(extra));
  if (plan.type !== 'invalid') throw new Error(`invalid가 아니다: ${JSON.stringify(plan)}`);
  return plan.errors;
}
/** 저장된 프로젝트를 연 폼에서 일부만 고친 편집 계획. */
async function planEdit(original: Project, change: Partial<FormInput>) {
  const { toFormInput, planProjectSave } = await form();
  return planProjectSave(original, { ...toFormInput(original), ...change });
}

describe('toFormInput (규약 10·11)', () => {
  it('새 프로젝트: 본문만 템플릿이고 나머지는 비어 있으며 공개·Featured는 꺼져 있다', async () => {
    const path = './project-template';
    const { PROJECT_CONTENT_TEMPLATE } = (await import(/* @vite-ignore */ path)) as {
      PROJECT_CONTENT_TEMPLATE: string;
    };

    expect((await form()).toFormInput()).toEqual(
      valid({ title: '', summary: '', contentMd: PROJECT_CONTENT_TEMPLATE }),
    );
  });

  it('편집: 저장된 값 그대로이고 기술스택은 고른 순서의 id다', async () => {
    expect((await form()).toFormInput(stored())).toEqual({
      title: '저장된 제목',
      summary: '저장된 요약',
      contentMd: '저장된 본문',
      isPublished: true,
      isFeatured: false,
      slug: 'stored-project',
      thumbnailUrl: '/uploads/a.png',
      startedOn: '2025-03-01',
      endedOn: '2025-07-31',
      role: 'Backend',
      githubUrl: 'https://git.example.com/a',
      demoUrl: 'https://demo.example.com/a',
      techStackIds: [3, 1, 2],
    });
  });

  it('편집: null은 빈 글자다. 본문이 비어 있어도 템플릿을 넣지 않는다', async () => {
    const input = (await form()).toFormInput(emptyStored());

    expect(input).toMatchObject({
      contentMd: '',
      thumbnailUrl: '',
      startedOn: '',
      endedOn: '',
      role: '',
      githubUrl: '',
      demoUrl: '',
      techStackIds: [],
    });
  });
});

describe('새 프로젝트: create (규약 18)', () => {
  it('모두 채우면 공백을 뺀 전체 값을 보낸다', async () => {
    const plan = await planOf(
      undefined,
      valid({
        title: '  제목 ',
        summary: ' 요약  ',
        contentMd: '\n## 개요\n\n글\n',
        isPublished: true,
        isFeatured: true,
        slug: ' my-project ',
        thumbnailUrl: ' /uploads/a.png ',
        startedOn: '2025-03-01',
        endedOn: '2025-07-31',
        role: ' Backend ',
        githubUrl: ' https://git.example.com/a ',
        demoUrl: ' http://demo.example.com ',
        techStackIds: [3, 1],
      }),
    );

    expect(plan).toEqual({
      type: 'create',
      input: {
        title: '제목',
        summary: '요약',
        contentMd: '## 개요\n\n글',
        isPublished: true,
        isFeatured: true,
        slug: 'my-project',
        thumbnailUrl: '/uploads/a.png',
        startedOn: '2025-03-01',
        endedOn: '2025-07-31',
        role: 'Backend',
        githubUrl: 'https://git.example.com/a',
        demoUrl: 'http://demo.example.com',
        techStackIds: [3, 1],
      },
    });
  });

  it('비운 선택 필드는 키째 뺀다(공백뿐인 값도 비운 것이다)', async () => {
    const plan = await planOf(undefined, valid({ contentMd: ' \n ', role: '  ', slug: ' ' }));

    expect(plan.type).toBe('create');
    const { techStackIds, ...rest } = (plan as { input: Record<string, unknown> }).input;
    expect(rest).toEqual({ title: '제목', summary: '요약', isPublished: false, isFeatured: false });
    expect(techStackIds ?? []).toEqual([]);
  });

  it('손대지 않은 템플릿도 본문으로 보낸다', async () => {
    const { toFormInput, planProjectSave } = await form();

    const plan = planProjectSave(undefined, { ...toFormInput(), title: '제목', summary: '요약' });

    expect(plan).toMatchObject({
      type: 'create',
      input: { contentMd: expect.stringMatching(/^## 개요\n\n## 해결한 문제[\s\S]*## 회고$/) },
    });
  });
});

describe('입력 검사: 글자 수 (규약 16)', () => {
  it('제목·한 줄 요약은 필수다. 공백뿐인 값도 막는다', async () => {
    expect(await errorsOf({ title: '', summary: ' \t' })).toEqual({
      title: MESSAGES.title,
      summary: MESSAGES.summary,
    });
  });

  it.each([
    ['title', 200, MESSAGES.title],
    ['summary', 60, MESSAGES.summary],
    ['role', 100, MESSAGES.role],
    ['contentMd', 200_000, MESSAGES.contentMd],
  ] as const)('%s은 %i자까지 되고 한 자 더는 막는다', async (field, max, message) => {
    expect((await planOf(undefined, valid({ [field]: '가'.repeat(max) }))).type).toBe('create');
    expect(await errorsOf({ [field]: '가'.repeat(max + 1) })).toEqual({ [field]: message });
  });

  it.each([
    ['title', 200, MESSAGES.title],
    ['summary', 60, MESSAGES.summary],
    ['role', 100, MESSAGES.role],
    ['contentMd', 200_000, MESSAGES.contentMd],
  ] as const)('%s의 이모지는 1자로 센다(%i개까지)', async (field, max, message) => {
    expect((await planOf(undefined, valid({ [field]: '😀'.repeat(max) }))).type).toBe('create');
    expect(await errorsOf({ [field]: '😀'.repeat(max + 1) })).toEqual({ [field]: message });
  });

  it('앞뒤 공백은 글자 수에 넣지 않는다', async () => {
    const plan = await planOf(
      undefined,
      valid({ title: ` ${'a'.repeat(200)} `, summary: `  ${'b'.repeat(60)}\n` }),
    );

    expect(plan.type).toBe('create');
  });
});

describe('입력 검사: 주소 (규약 12·16)', () => {
  it.each(['a', '-', 'my-project-2', 'a'.repeat(100)])('"%s"는 된다', async (slug) => {
    expect((await planOf(undefined, valid({ slug }))).type).toBe('create');
    expect((await planEdit(stored(), { slug })).type).toBe('update');
  });

  it.each(['My-Project', 'my project', 'my_project', '한글', 'a/b', 'a'.repeat(101)])(
    '"%s"는 막는다',
    async (slug) => {
      expect(await errorsOf({ slug })).toEqual({ slug: MESSAGES.slug });
    },
  );

  it('새 프로젝트는 비울 수 있고 편집은 비울 수 없다', async () => {
    expect((await planOf(undefined, valid({ slug: '' }))).type).toBe('create');
    expect(await planEdit(stored(), { slug: '  ' })).toEqual({
      type: 'invalid',
      errors: { slug: MESSAGES.slug },
    });
  });
});

describe('입력 검사: 썸네일·공개 (규약 16)', () => {
  it.each(['/uploads/2026/12/a.png', 'https://example.com/a.png'])('"%s"는 된다', async (url) => {
    expect((await planOf(undefined, valid({ thumbnailUrl: url }))).type).toBe('create');
  });

  it.each(['ftp://example.com/a.png', '/other/a.png', 'example.com/a.png', '//example.com/a.png'])(
    '"%s"는 막는다',
    async (url) => {
      expect(await errorsOf({ thumbnailUrl: url })).toEqual({ thumbnailUrl: MESSAGES.media });
    },
  );

  it('500자까지 되고 501자는 막는다', async () => {
    const base = 'https://example.com/';
    const urlOf = (length: number) => base + 'a'.repeat(length - base.length);

    expect((await planOf(undefined, valid({ thumbnailUrl: urlOf(500) }))).type).toBe('create');
    expect(await errorsOf({ thumbnailUrl: urlOf(501) })).toEqual({ thumbnailUrl: MESSAGES.media });
  });

  it('공개인데 썸네일이 비었으면(공백뿐이어도) 썸네일 필드 오류다. 비공개면 된다', async () => {
    expect(await errorsOf({ isPublished: true, thumbnailUrl: ' ' })).toEqual({
      thumbnailUrl: MESSAGES.thumbnailRequired,
    });
    expect((await planOf(undefined, valid({ isPublished: false }))).type).toBe('create');
  });

  it('공개이고 썸네일 모양이 틀렸으면 모양 오류를 보인다', async () => {
    expect(await errorsOf({ isPublished: true, thumbnailUrl: 'x' })).toEqual({
      thumbnailUrl: MESSAGES.media,
    });
  });

  it('공개 중인 프로젝트의 썸네일을 지우면 보내기 전에 막는다', async () => {
    expect(await planEdit(stored(), { thumbnailUrl: '' })).toEqual({
      type: 'invalid',
      errors: { thumbnailUrl: MESSAGES.thumbnailRequired },
    });
  });
});

describe('입력 검사: 기간 (규약 14·16)', () => {
  it.each([
    ['둘 다 비움', '', ''],
    ['시작일만', '2025-03-01', ''],
    ['종료일만', '', '2025-03-01'],
    ['같은 날', '2025-03-01', '2025-03-01'],
    ['차례대로', '2025-03-01', '2025-03-02'],
  ])('%s은 된다', async (_name, startedOn, endedOn) => {
    expect((await planOf(undefined, valid({ startedOn, endedOn }))).type).toBe('create');
  });

  it('달력에 없는 날짜는 그 필드의 오류다', async () => {
    expect(await errorsOf({ startedOn: '2025-02-30' })).toEqual({ startedOn: MESSAGES.date });
    expect(await errorsOf({ endedOn: '2025-02-29' })).toEqual({ endedOn: MESSAGES.date });
  });

  it('종료일이 시작일보다 빠르면 종료일 오류다', async () => {
    expect(await errorsOf({ startedOn: '2025-03-02', endedOn: '2025-03-01' })).toEqual({
      endedOn: MESSAGES.endedOnBefore,
    });
  });

  it('시작일이 달력에 없으면 앞뒤를 비교하지 않는다', async () => {
    expect(await errorsOf({ startedOn: '2025-13-01', endedOn: '2020-01-01' })).toEqual({
      startedOn: MESSAGES.date,
    });
  });

  it('편집에서 시작일만 고쳐도 저장된 종료일과 합쳐 검사한다', async () => {
    expect(await planEdit(stored(), { startedOn: '2026-01-01' })).toEqual({
      type: 'invalid',
      errors: { endedOn: MESSAGES.endedOnBefore },
    });
  });
});

describe('입력 검사: 링크 (규약 16)', () => {
  it.each(['githubUrl', 'demoUrl'] as const)(
    '%s는 비우거나 http(s) 주소다. /uploads/ 경로는 링크가 아니다',
    async (field) => {
      expect((await planOf(undefined, valid({ [field]: 'http://example.com' }))).type).toBe(
        'create',
      );
      for (const value of ['ftp://example.com', 'example.com', '/uploads/a.png', 'https://?']) {
        expect(await errorsOf({ [field]: value }), value).toEqual({ [field]: MESSAGES.link });
      }
    },
  );

  it('500자까지 되고 501자는 막는다', async () => {
    const base = 'https://example.com/';

    expect(
      (await planOf(undefined, valid({ demoUrl: base + 'a'.repeat(500 - base.length) }))).type,
    ).toBe('create');
    expect(await errorsOf({ demoUrl: base + 'a'.repeat(501 - base.length) })).toEqual({
      demoUrl: MESSAGES.link,
    });
  });
});

describe('편집: update·unchanged (규약 18·19)', () => {
  it('바뀐 것이 없으면(앞뒤 공백만 달라도) unchanged다', async () => {
    expect(await planEdit(stored(), {})).toEqual({ type: 'unchanged' });
    expect(
      await planEdit(stored(), { title: ' 저장된 제목 ', contentMd: '저장된 본문\n' }),
    ).toEqual({ type: 'unchanged' });
    expect(await planEdit(emptyStored(), { role: '  ' })).toEqual({ type: 'unchanged' });
  });

  it.each([
    ['title', '새 제목'],
    ['summary', '새 요약'],
    ['contentMd', '새 본문'],
    ['isPublished', false],
    ['isFeatured', true],
    ['thumbnailUrl', '/uploads/b.png'],
    ['startedOn', '2025-04-01'],
    ['endedOn', '2025-08-31'],
    ['role', 'Lead'],
    ['githubUrl', 'https://git.example.com/b'],
    ['demoUrl', 'https://demo.example.com/b'],
  ] as const)('%s만 바꾸면 그 필드만 보낸다', async (field, value) => {
    expect(await planEdit(stored(), { [field]: value })).toEqual({
      type: 'update',
      change: { [field]: value },
      slugChanged: false,
    });
  });

  it.each(['contentMd', 'startedOn', 'endedOn', 'role', 'githubUrl', 'demoUrl'] as const)(
    '%s을 비우면 null을 보낸다',
    async (field) => {
      expect(await planEdit(stored(), { [field]: '' })).toEqual({
        type: 'update',
        change: { [field]: null },
        slugChanged: false,
      });
    },
  );

  it('비공개로 바꾸며 썸네일을 비우면 둘 다 보낸다(썸네일은 null)', async () => {
    expect(await planEdit(stored(), { isPublished: false, thumbnailUrl: '' })).toEqual({
      type: 'update',
      change: { isPublished: false, thumbnailUrl: null },
      slugChanged: false,
    });
  });

  it('주소가 바뀌면 slugChanged가 true다', async () => {
    expect(await planEdit(stored(), { slug: ' new-address ' })).toEqual({
      type: 'update',
      change: { slug: 'new-address' },
      slugChanged: true,
    });
  });

  it('고른 기술의 순서만 바뀌어도 전체 id를 새 순서로 보낸다', async () => {
    expect(await planEdit(stored(), { techStackIds: [1, 3, 2] })).toEqual({
      type: 'update',
      change: { techStackIds: [1, 3, 2] },
      slugChanged: false,
    });
  });

  it('기술을 모두 끄면 빈 배열을 보낸다(null이 아니다)', async () => {
    expect(await planEdit(stored(), { techStackIds: [] })).toMatchObject({
      type: 'update',
      change: { techStackIds: [] },
    });
  });
});

describe('isProjectDirty (규약 23)', () => {
  it('손대지 않은 새 프로젝트(템플릿)와 막 연 편집은 변경이 아니다', async () => {
    const { isProjectDirty, toFormInput } = await form();

    expect(isProjectDirty(undefined, toFormInput())).toBe(false);
    expect(isProjectDirty(stored(), toFormInput(stored()))).toBe(false);
    expect(isProjectDirty(emptyStored(), toFormInput(emptyStored()))).toBe(false);
  });

  it('새 프로젝트에서 무엇이든 고치거나 템플릿을 지우면 변경이다', async () => {
    const { isProjectDirty, toFormInput } = await form();
    for (const change of [
      { title: 'a' },
      { contentMd: '' },
      { isPublished: true },
      { isFeatured: true },
      { techStackIds: [1] },
    ]) {
      expect(
        isProjectDirty(undefined, { ...toFormInput(), ...change }),
        JSON.stringify(change),
      ).toBe(true);
    }
  });

  it('검사에 걸리는 값이어도 저장된 값과 다르면 변경이다', async () => {
    const { isProjectDirty, toFormInput } = await form();
    const opened = toFormInput(stored());

    expect(isProjectDirty(stored(), { ...opened, title: '' })).toBe(true);
    expect(isProjectDirty(stored(), { ...opened, slug: 'BAD' })).toBe(true);
    expect(isProjectDirty(stored(), { ...opened, techStackIds: [1, 2, 3] })).toBe(true);
  });

  it('앞뒤 공백만 다르면 변경이 아니다', async () => {
    const { isProjectDirty, toFormInput } = await form();

    expect(isProjectDirty(stored(), { ...toFormInput(stored()), title: ' 저장된 제목 ' })).toBe(
      false,
    );
  });
});
