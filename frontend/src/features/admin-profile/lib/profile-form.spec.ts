import { describe, expect, it } from 'vitest';

/**
 * M4-08b ① 선작성: 프로필 입력 도구 (지시서 동작 규약 7·8·15, "테스트 대상 인터페이스" profile-form.ts).
 * - toProfileForm(null | 프로필) → 글자 필드 모두 문자열(비운 아바타·이력서는 ""), 소셜 링크는 그대로.
 * - planProfileSave(원본, 입력): 앞뒤 공백을 뺀 값으로 검사·전송. invalid(오류 모음) / unchanged / save(전체 입력).
 * - 글자 수는 서버(class-validator Length)처럼 서로게이트 쌍(이모지)을 1자로 센다.
 * - 주소 규칙은 서버 isAllowedUrl과 같은 값을 받고 거른다(media: http(s) 절대 주소 또는 /uploads/ 경로, link: http(s)만).
 * 문구는 한 글자도 다르지 않게 고정한다.
 */

type Social = { type: 'github' | 'linkedin' | 'x' | 'youtube' | 'website'; url: string };
type Profile = {
  name: string;
  title: string;
  headline: string;
  intro: string;
  bio: string;
  email: string;
  avatarUrl: string | null;
  resumeUrl: string | null;
  socialLinks: Social[];
  updatedAt: string;
};
type FormInput = {
  name: string;
  title: string;
  headline: string;
  intro: string;
  bio: string;
  email: string;
  avatarUrl: string;
  resumeUrl: string;
  socialLinks: Social[];
};
type Errors = Partial<Record<keyof Omit<FormInput, 'socialLinks'>, string>> & {
  socialLinks?: Record<number, string>;
};
type SaveInput = Omit<Profile, 'updatedAt'>;
type Plan =
  { type: 'invalid'; errors: Errors } | { type: 'unchanged' } | { type: 'save'; input: SaveInput };

interface FormModule {
  toProfileForm(profile: Profile | null): FormInput;
  planProfileSave(original: Profile | null, input: FormInput): Plan;
  isMediaUrl(value: string): boolean;
}

async function loadForm(): Promise<FormModule> {
  const path = './profile-form';
  return (await import(/* @vite-ignore */ path)) as FormModule;
}

const MESSAGES = {
  name: '이름은 1~50자로 입력해 주세요.',
  title: '직함은 1~100자로 입력해 주세요.',
  headline: '헤드라인은 1~200자로 입력해 주세요.',
  intro: '소개문은 1~1000자로 입력해 주세요.',
  bio: 'Bio는 1~5000자로 입력해 주세요.',
  email: '이메일 주소를 확인해 주세요.',
  media: 'http(s) 주소나 업로드한 파일 주소를 입력해 주세요.',
  link: 'http(s) 주소를 입력해 주세요.',
} as const;

const original: Profile = {
  name: 'Example Kim',
  title: 'Backend Developer',
  headline: '**Example** headline\n둘째 줄',
  intro: '소개문입니다.',
  bio: 'Bio입니다.',
  email: 'dev@example.com',
  avatarUrl: 'https://example.com/avatar.png',
  resumeUrl: '/uploads/2026/12/resume.pdf',
  socialLinks: [
    { type: 'github', url: 'https://github.com/example' },
    { type: 'website', url: 'https://example.com' },
  ],
  updatedAt: '2026-12-26T00:00:00.000Z',
};

const formOf = (profile: Profile): FormInput => ({
  name: profile.name,
  title: profile.title,
  headline: profile.headline,
  intro: profile.intro,
  bio: profile.bio,
  email: profile.email,
  avatarUrl: profile.avatarUrl ?? '',
  resumeUrl: profile.resumeUrl ?? '',
  socialLinks: profile.socialLinks.map((link) => ({ ...link })),
});
const valid = (extra: Partial<FormInput> = {}): FormInput => ({ ...formOf(original), ...extra });
const errorsOf = (plan: Plan): Errors => {
  if (plan.type !== 'invalid') throw new Error(`invalid가 아니다: ${plan.type}`);
  return plan.errors;
};
const typeOf = async (original_: Profile | null, input: FormInput) =>
  (await loadForm()).planProfileSave(original_, input).type;
const plan = async (original_: Profile | null, input: FormInput) =>
  (await loadForm()).planProfileSave(original_, input);

describe('toProfileForm', () => {
  it('프로필이 없으면(null) 글자 필드는 모두 빈 문자열이고 소셜 링크는 비어 있다', async () => {
    const { toProfileForm } = await loadForm();

    expect(toProfileForm(null)).toEqual({
      name: '',
      title: '',
      headline: '',
      intro: '',
      bio: '',
      email: '',
      avatarUrl: '',
      resumeUrl: '',
      socialLinks: [],
    });
  });

  it('프로필이 있으면 값을 그대로 옮기고 updatedAt은 넣지 않는다', async () => {
    const { toProfileForm } = await loadForm();

    expect(toProfileForm(original)).toEqual(formOf(original));
  });

  it('비운 아바타·이력서(null)는 빈 문자열이 된다', async () => {
    const { toProfileForm } = await loadForm();

    const form = toProfileForm({ ...original, avatarUrl: null, resumeUrl: null });

    expect(form.avatarUrl).toBe('');
    expect(form.resumeUrl).toBe('');
  });

  it('소셜 링크는 순서·종류·주소를 그대로 옮기고 원본 배열과 공유하지 않는다', async () => {
    const { toProfileForm } = await loadForm();

    const form = toProfileForm(original);
    form.socialLinks[0]!.url = '바꿈';

    expect(form.socialLinks.map((link) => link.type)).toEqual(['github', 'website']);
    expect(original.socialLinks[0]!.url).toBe('https://github.com/example');
  });
});

describe('planProfileSave: 글자 필드 (규약 7)', () => {
  it.each([
    ['name', 50, MESSAGES.name],
    ['title', 100, MESSAGES.title],
    ['headline', 200, MESSAGES.headline],
    ['intro', 1000, MESSAGES.intro],
    ['bio', 5000, MESSAGES.bio],
  ] as const)(
    '%s: 비었거나 공백뿐이면 invalid, 1자와 %i자는 통과, 한 자 넘으면 invalid',
    async (field, max, message) => {
      for (const value of ['', '   ', '\n\t ']) {
        expect(
          errorsOf(await plan(original, valid({ [field]: value }))),
          JSON.stringify(value),
        ).toEqual({
          [field]: message,
        });
      }
      for (const value of ['가', '가'.repeat(max)]) {
        expect(
          (await plan(original, valid({ [field]: value }))).type,
          `${value.length}자`,
        ).not.toBe('invalid');
      }
      expect(
        errorsOf(await plan(original, valid({ [field]: '가'.repeat(max + 1) }))),
        '초과',
      ).toEqual({
        [field]: message,
      });
    },
  );

  it('글자 수는 앞뒤 공백을 뺀 값으로 센다(공백 포함 52자여도 50자면 통과)', async () => {
    expect((await plan(original, valid({ name: ` ${'가'.repeat(50)} ` }))).type).toBe('save');
  });

  it('가운데 공백과 줄바꿈은 글자 수에 들어간다(헤드라인 200자 안에 줄바꿈 포함)', async () => {
    const withBreak = `${'가'.repeat(100)}\n${'나'.repeat(100)}`;
    expect(withBreak).toHaveLength(201);

    expect(errorsOf(await plan(original, valid({ headline: withBreak })))).toEqual({
      headline: MESSAGES.headline,
    });
  });

  it('서로게이트 쌍(이모지)은 1자로 센다: 이모지 50개는 이름 50자로 통과, 51개는 invalid', async () => {
    expect('😀'.repeat(50)).toHaveLength(100);

    expect((await plan(original, valid({ name: '😀'.repeat(50) }))).type).toBe('save');
    expect(errorsOf(await plan(original, valid({ name: '😀'.repeat(51) })))).toEqual({
      name: MESSAGES.name,
    });
  });

  it('여러 필드가 틀리면 오류를 한꺼번에 담는다', async () => {
    const errors = errorsOf(
      await plan(original, valid({ name: '', title: ' ', bio: '', email: 'x' })),
    );

    expect(errors).toEqual({
      name: MESSAGES.name,
      title: MESSAGES.title,
      bio: MESSAGES.bio,
      email: MESSAGES.email,
    });
  });
});

describe('planProfileSave: 이메일 (규약 7)', () => {
  it.each(['dev@example.com', 'a.b+c@sub.example.co.kr', 'x@y.io', 'USER@EXAMPLE.COM'])(
    '"%s"는 통과한다',
    async (email) => {
      expect((await plan(original, valid({ email }))).type).not.toBe('invalid');
    },
  );

  it.each([
    '',
    '   ',
    'plain',
    'a@b',
    '@example.com',
    'a@.com',
    'a@example.',
    'a b@example.com',
    'a@exa mple.com',
    'a@@example.com',
    'a@example.com,b@example.com',
  ])('"%s"는 invalid(이메일 오류)다', async (email) => {
    expect(errorsOf(await plan(original, valid({ email })))).toEqual({ email: MESSAGES.email });
  });

  it('앞뒤 공백은 뺀 뒤 검사한다', async () => {
    const result = await plan(null, valid({ email: '  dev@example.com  ' }));

    expect(result).toMatchObject({ type: 'save', input: { email: 'dev@example.com' } });
  });

  it('254자까지 통과하고 255자는 invalid다', async () => {
    const tail = (length: number) => 'b'.repeat(length);
    // 도메인 레이블은 63자까지라 63.63.(나머지) 모양으로 만든다.
    const email = (total: number) => {
      const local = 'a'.repeat(64);
      const domainLength = total - local.length - 1;
      const lastLabel = domainLength - 63 - 1 - 63 - 1;
      return `${local}@${tail(63)}.${tail(63)}.${tail(lastLabel)}`;
    };

    expect(email(254)).toHaveLength(254);
    expect(email(255)).toHaveLength(255);
    expect((await plan(original, valid({ email: email(254) }))).type).not.toBe('invalid');
    expect(errorsOf(await plan(original, valid({ email: email(255) })))).toEqual({
      email: MESSAGES.email,
    });
  });
});

describe('planProfileSave: 아바타·이력서 주소 (규약 8)', () => {
  it.each(['avatarUrl', 'resumeUrl'] as const)(
    '%s: 비우면(공백뿐이어도) null로 보낸다',
    async (field) => {
      for (const value of ['', '   ']) {
        const result = await plan(null, valid({ [field]: value }));

        expect(result, JSON.stringify(value)).toMatchObject({
          type: 'save',
          input: { [field]: null },
        });
      }
    },
  );

  it.each(['avatarUrl', 'resumeUrl'] as const)(
    '%s: http(s) 절대 주소와 /uploads/ 경로는 통과하고 앞뒤 공백을 뺀다',
    async (field) => {
      for (const value of [
        'https://example.com/a.png',
        'http://example.com/a?x=1#h',
        '/uploads/2026/12/a.png',
      ]) {
        const result = await plan(null, valid({ [field]: `  ${value}  ` }));

        expect(result, value).toMatchObject({ type: 'save', input: { [field]: value } });
      }
    },
  );

  it.each([
    'ftp://example.com/a.pdf',
    'javascript:alert(1)',
    'data:image/png;base64,AAAA',
    'example.com/a.png',
    '//example.com/a.png',
    'HTTPS://example.com/a.png',
    'http:///a.png',
    'https://',
    'https://?x=1',
    'https://#top',
    'https://example.com/a b.png',
    'http://[::1',
    'https://example.com:99999/a',
    '/uploads/',
    '/uploads',
    '/uploads/a b.png',
    '/upload/a.png',
    '/other/a.png',
    '../uploads/a.png',
  ])('"%s"는 invalid(주소 오류)다', async (value) => {
    expect(errorsOf(await plan(original, valid({ avatarUrl: value })))).toEqual({
      avatarUrl: MESSAGES.media,
    });
    expect(errorsOf(await plan(original, valid({ resumeUrl: value })))).toEqual({
      resumeUrl: MESSAGES.media,
    });
  });

  it('500자까지 통과하고 501자는 invalid다', async () => {
    const url = (length: number) => `https://example.com/${'a'.repeat(length - 20)}`;
    expect(url(500)).toHaveLength(500);

    expect((await plan(original, valid({ avatarUrl: url(500) }))).type).toBe('save');
    expect(errorsOf(await plan(original, valid({ avatarUrl: url(501) })))).toEqual({
      avatarUrl: MESSAGES.media,
    });
    const upload = (length: number) => `/uploads/${'a'.repeat(length - 9)}`;
    expect((await plan(original, valid({ resumeUrl: upload(500) }))).type).toBe('save');
    expect(errorsOf(await plan(original, valid({ resumeUrl: upload(501) })))).toEqual({
      resumeUrl: MESSAGES.media,
    });
  });
});

describe('isMediaUrl (규약 8, 서버 isAllowedUrl("media")과 같다)', () => {
  it.each([
    'https://example.com',
    'http://example.com/a/b.png?x=1#h',
    'https://example.com:8443/a',
    '/uploads/a.png',
    '/uploads/2026/12/한글.pdf',
  ])('"%s"는 true', async (value) => {
    expect((await loadForm()).isMediaUrl(value)).toBe(true);
  });

  it.each([
    '',
    'ftp://example.com',
    'javascript:alert(1)',
    'example.com',
    '//example.com',
    'HTTP://example.com',
    'http:///x',
    'https://?',
    'https://example.com/a b',
    'http://[::1',
    '/uploads/',
    '/uploads/a b',
    '/x/uploads/a.png',
  ])('"%s"는 false', async (value) => {
    expect((await loadForm()).isMediaUrl(value)).toBe(false);
  });
});

describe('planProfileSave: 소셜 링크 주소 (규약 8·13)', () => {
  it('http(s) 절대 주소만 받는다: /uploads/ 경로·빈 값·잘못된 값은 그 줄(0부터)의 오류다', async () => {
    const socialLinks: Social[] = [
      { type: 'github', url: 'https://github.com/example' },
      { type: 'x', url: '/uploads/a.png' },
      { type: 'youtube', url: '' },
      { type: 'website', url: 'ftp://example.com' },
      { type: 'linkedin', url: '   ' },
    ];

    const errors = errorsOf(await plan(original, valid({ socialLinks })));

    expect(errors).toEqual({
      socialLinks: { 1: MESSAGES.link, 2: MESSAGES.link, 3: MESSAGES.link, 4: MESSAGES.link },
    });
  });

  it('500자까지 통과하고 501자는 그 줄의 오류다', async () => {
    const url = (length: number) => `https://example.com/${'a'.repeat(length - 20)}`;

    expect(
      (await plan(original, valid({ socialLinks: [{ type: 'x', url: url(500) }] }))).type,
    ).toBe('save');
    expect(
      errorsOf(await plan(original, valid({ socialLinks: [{ type: 'x', url: url(501) }] }))),
    ).toEqual({ socialLinks: { 0: MESSAGES.link } });
  });

  it('같은 종류를 여러 개 넣을 수 있고 줄 순서를 그대로 보낸다', async () => {
    const socialLinks: Social[] = [
      { type: 'github', url: 'https://github.com/a' },
      { type: 'website', url: 'https://example.com/w' },
      { type: 'github', url: 'https://github.com/b' },
    ];

    const result = await plan(null, valid({ socialLinks }));

    expect(result).toMatchObject({ type: 'save', input: { socialLinks } });
  });

  it('줄의 주소는 앞뒤 공백을 빼고 보낸다', async () => {
    const result = await plan(
      null,
      valid({ socialLinks: [{ type: 'x', url: '  https://x.com/example  ' }] }),
    );

    expect(result).toMatchObject({
      type: 'save',
      input: { socialLinks: [{ type: 'x', url: 'https://x.com/example' }] },
    });
  });

  it('소셜 링크가 없어도 통과하고 빈 배열을 보낸다', async () => {
    const result = await plan(null, valid({ socialLinks: [] }));

    expect(result).toMatchObject({ type: 'save', input: { socialLinks: [] } });
  });

  it('소셜 링크 오류가 없으면 errors에 socialLinks 키가 없다', async () => {
    const errors = errorsOf(await plan(original, valid({ name: '' })));

    expect(errors).not.toHaveProperty('socialLinks');
  });
});

describe('planProfileSave: 결과 모양 (규약 15·16)', () => {
  it('원본이 없으면(null) 검사를 통과한 값을 save로 보낸다: 앞뒤 공백 제거·빈 주소는 null', async () => {
    const result = await plan(null, {
      name: ' Example Kim ',
      title: ' Dev ',
      headline: '  **강조**\n줄바꿈  ',
      intro: ' 소개 ',
      bio: ' Bio ',
      email: ' dev@example.com ',
      avatarUrl: '',
      resumeUrl: ' ',
      socialLinks: [],
    });

    expect(result).toEqual({
      type: 'save',
      input: {
        name: 'Example Kim',
        title: 'Dev',
        headline: '**강조**\n줄바꿈',
        intro: '소개',
        bio: 'Bio',
        email: 'dev@example.com',
        avatarUrl: null,
        resumeUrl: null,
        socialLinks: [],
      },
    });
  });

  it('바뀐 필드가 하나여도 전체를 보낸다(PUT은 전체 교체)', async () => {
    const result = await plan(original, valid({ title: '새 직함' }));

    expect(result).toEqual({
      type: 'save',
      input: {
        name: original.name,
        title: '새 직함',
        headline: original.headline,
        intro: original.intro,
        bio: original.bio,
        email: original.email,
        avatarUrl: original.avatarUrl,
        resumeUrl: original.resumeUrl,
        socialLinks: original.socialLinks,
      },
    });
  });

  it('보내는 값에 updatedAt이 없다', async () => {
    const result = await plan(original, valid({ name: '다른 이름' }));

    expect(result.type === 'save' && 'updatedAt' in result.input).toBe(false);
  });

  it('입력이 원본과 같으면 unchanged다', async () => {
    expect(await typeOf(original, valid())).toBe('unchanged');
  });

  it('앞뒤 공백만 다르면 unchanged다(공백을 뺀 값으로 비교한다)', async () => {
    expect(
      await typeOf(
        original,
        valid({
          name: ` ${original.name} `,
          bio: `\n${original.bio}\n`,
          email: ` ${original.email}`,
          avatarUrl: ` ${original.avatarUrl} `,
          socialLinks: [
            { type: 'github', url: ' https://github.com/example ' },
            { type: 'website', url: 'https://example.com' },
          ],
        }),
      ),
    ).toBe('unchanged');
  });

  it('원본이 null인 아바타·이력서를 비워 두면 unchanged다', async () => {
    const bare = { ...original, avatarUrl: null, resumeUrl: null };

    expect(await typeOf(bare, { ...formOf(bare), avatarUrl: '  ', resumeUrl: '' })).toBe(
      'unchanged',
    );
  });

  it('아바타를 비우면(원본에 값이 있음) 바뀐 것이다: avatarUrl null로 save', async () => {
    const result = await plan(original, valid({ avatarUrl: '' }));

    expect(result).toMatchObject({ type: 'save', input: { avatarUrl: null } });
  });

  it('소셜 링크의 종류·주소·순서·개수가 다르면 바뀐 것이다', async () => {
    const [github, website] = original.socialLinks as [Social, Social];

    expect(
      await typeOf(original, valid({ socialLinks: [{ ...github, type: 'x' }, website] })),
    ).toBe('save');
    expect(
      await typeOf(
        original,
        valid({ socialLinks: [github, { ...website, url: 'https://example.org' }] }),
      ),
    ).toBe('save');
    expect(await typeOf(original, valid({ socialLinks: [website, github] }))).toBe('save');
    expect(await typeOf(original, valid({ socialLinks: [github] }))).toBe('save');
    expect(
      await typeOf(
        original,
        valid({ socialLinks: [github, website, { type: 'x', url: 'https://x.com/e' }] }),
      ),
    ).toBe('save');
  });

  it('원본이 규칙 밖 값이고 입력이 그대로여도 검사가 먼저라 invalid다(unchanged가 아니다)', async () => {
    const legacy = { ...original, name: '' };

    expect(errorsOf(await plan(legacy, formOf(legacy)))).toEqual({ name: MESSAGES.name });
  });
});
