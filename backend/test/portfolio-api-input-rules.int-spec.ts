import { createHarness, type Harness } from './fixtures/admin-posts-app';
import { PORTFOLIO_PROFILE_BODY } from './fixtures/admin-routes';
import { expectErrorShape } from './fixtures/error-body';

// M4-01 Codex r1 지적 1·2 회귀: C5 URL 검증과 C4 공백 제거. DTO 검증이 핸들러보다 먼저 동작하는지 본다.
// 검증을 통과한 요청의 상태: 프로젝트(M4-03 전)는 501, M4-02 로 구현된 경력·기술스택 생성은 201, 프로필 PUT 은 200 이다.

const NOT_IMPLEMENTED = 501;
const CREATED = 201;
const OK = 200;
const BAD_REQUEST = 400;
const BASE_PROJECT = { title: 'Portfolio Project', summary: '한 줄 소개' };
const UPLOAD_PATH = '/uploads/2026/12/x.webp';
const VALID_LINK = 'https://github.com/a';
// 호스트가 없거나 스킴이 다른 값은 링크·미디어 모두 거부한다.
const BROKEN_URLS = [
  'https://?',
  'https://',
  'http:///x',
  'https:// a',
  'ftp://a.com',
  'javascript:alert(1)',
];

type Method = 'post' | 'put' | 'patch';
interface UrlTarget {
  label: string;
  kind: 'link' | 'media';
  method: Method;
  url: string;
  bodyWith: (value: string) => object;
}

const TARGETS: UrlTarget[] = [
  {
    label: '프로젝트 githubUrl',
    kind: 'link',
    method: 'post',
    url: '/api/admin/projects',
    bodyWith: (value) => ({ ...BASE_PROJECT, githubUrl: value }),
  },
  {
    label: '프로젝트 demoUrl',
    kind: 'link',
    method: 'post',
    url: '/api/admin/projects',
    bodyWith: (value) => ({ ...BASE_PROJECT, demoUrl: value }),
  },
  {
    label: '프로필 소셜 url',
    kind: 'link',
    method: 'put',
    url: '/api/admin/profile',
    bodyWith: (value) => ({
      ...PORTFOLIO_PROFILE_BODY,
      socialLinks: [{ type: 'github', url: value }],
    }),
  },
  {
    label: '프로젝트 thumbnailUrl',
    kind: 'media',
    method: 'post',
    url: '/api/admin/projects',
    bodyWith: (value) => ({ ...BASE_PROJECT, thumbnailUrl: value }),
  },
  {
    label: '프로젝트 수정 thumbnailUrl',
    kind: 'media',
    method: 'patch',
    url: '/api/admin/projects/1',
    bodyWith: (value) => ({ thumbnailUrl: value }),
  },
  {
    label: '경력 logoUrl',
    kind: 'media',
    method: 'post',
    url: '/api/admin/experiences',
    bodyWith: (value) => ({
      company: 'Acme',
      role: 'Engineer',
      startedOn: '2024-01-01',
      description: '설명',
      logoUrl: value,
    }),
  },
  {
    label: '프로필 avatarUrl',
    kind: 'media',
    method: 'put',
    url: '/api/admin/profile',
    bodyWith: (value) => ({ ...PORTFOLIO_PROFILE_BODY, avatarUrl: value }),
  },
  {
    label: '프로필 resumeUrl',
    kind: 'media',
    method: 'put',
    url: '/api/admin/profile',
    bodyWith: (value) => ({ ...PORTFOLIO_PROFILE_BODY, resumeUrl: value }),
  },
];

/** 검증을 통과한 요청이 핸들러에서 받는 상태(프로젝트만 아직 구현 전). */
const passedStatus = (method: Method, url: string): number => {
  if (url.startsWith('/api/admin/projects')) return NOT_IMPLEMENTED;
  return method === 'put' ? OK : CREATED;
};

const cases = (filter: (target: UrlTarget) => boolean, values: string[]) =>
  TARGETS.filter(filter).flatMap((target) => values.map((value) => ({ ...target, value })));

describe('포트폴리오 입력 규칙: C5 URL·C4 공백 제거 (Codex r1)', () => {
  let h: Harness;

  beforeAll(async () => {
    h = await createHarness();
  });
  afterAll(async () => {
    await h?.close();
  });
  beforeEach(async () => {
    await h.reset();
  });

  const send = (method: Method, url: string, body: object) => h[method](url, body);

  describe('C5 URL', () => {
    it.each(cases(() => true, BROKEN_URLS))(
      '$label 에 호스트 없는·다른 스킴 값 "$value" → 400 VALIDATION_FAILED',
      async ({ method, url, bodyWith, value }) => {
        const response = await send(method, url, bodyWith(value));

        expect(response.status).toBe(BAD_REQUEST);
        expectErrorShape(response.body, {
          statusCode: BAD_REQUEST,
          code: 'VALIDATION_FAILED',
          path: url,
        });
      },
    );

    it.each(cases(() => true, [VALID_LINK]))(
      '$label 에 정상 http(s) URL → 검증 통과(핸들러 도달)',
      async ({ method, url, bodyWith, value }) => {
        expect((await send(method, url, bodyWith(value))).status).toBe(passedStatus(method, url));
      },
    );

    it.each(cases((target) => target.kind === 'media', [UPLOAD_PATH]))(
      '$label 에 /uploads/ 경로 → 검증 통과(핸들러 도달)',
      async ({ method, url, bodyWith, value }) => {
        expect((await send(method, url, bodyWith(value))).status).toBe(passedStatus(method, url));
      },
    );

    it.each(cases((target) => target.kind === 'link', [UPLOAD_PATH]))(
      '$label 에 /uploads/ 경로(링크는 http(s) 만) → 400',
      async ({ method, url, bodyWith, value }) => {
        expect((await send(method, url, bodyWith(value))).status).toBe(BAD_REQUEST);
      },
    );
  });

  describe('C4 공백 제거', () => {
    const PADDED = (value: string) => `  ${value}  `;
    const ok: Array<[string, Method, string, object]> = [
      [
        '프로젝트 slug',
        'post',
        '/api/admin/projects',
        { ...BASE_PROJECT, slug: PADDED('valid-slug') },
      ],
      ['프로젝트 수정 slug', 'patch', '/api/admin/projects/1', { slug: PADDED('valid-slug') }],
      [
        '기술스택 slug',
        'post',
        '/api/admin/tech-stacks',
        { name: 'Go', iconKey: 'go', slug: PADDED('go-lang') },
      ],
      ['기술스택 iconKey', 'post', '/api/admin/tech-stacks', { name: 'Go', iconKey: PADDED('go') }],
      [
        '프로필 email',
        'put',
        '/api/admin/profile',
        { ...PORTFOLIO_PROFILE_BODY, email: PADDED('a@b.com') },
      ],
      [
        '프로젝트 summary 공백 포함 64자(본문 60자)',
        'post',
        '/api/admin/projects',
        { ...BASE_PROJECT, summary: PADDED('ㄱ'.repeat(60)) },
      ],
      [
        '프로젝트 title 공백 포함 204자(본문 200자)',
        'post',
        '/api/admin/projects',
        { ...BASE_PROJECT, title: PADDED('a'.repeat(200)) },
      ],
    ];
    it.each(ok.map(([label, method, url, body]) => ({ label, method, url, body })))(
      '$label 는 공백을 제거한 뒤 통과한다(핸들러 도달)',
      async ({ method, url, body }) => {
        expect((await send(method, url, body)).status).toBe(passedStatus(method, url));
      },
    );

    const rejected: Array<[string, Method, string, object]> = [
      ['공백뿐인 slug', 'post', '/api/admin/projects', { ...BASE_PROJECT, slug: '   ' }],
      ['공백뿐인 summary', 'post', '/api/admin/projects', { ...BASE_PROJECT, summary: '   ' }],
      [
        '공백 제거 뒤에도 61자인 summary',
        'post',
        '/api/admin/projects',
        { ...BASE_PROJECT, summary: PADDED('ㄱ'.repeat(61)) },
      ],
      ['공백뿐인 iconKey', 'post', '/api/admin/tech-stacks', { name: 'Go', iconKey: '   ' }],
      ['공백이 가운데 든 slug', 'post', '/api/admin/projects', { ...BASE_PROJECT, slug: 'a b' }],
      [
        '공백이 가운데 든 email',
        'put',
        '/api/admin/profile',
        { ...PORTFOLIO_PROFILE_BODY, email: 'a @b.com' },
      ],
    ];
    it.each(rejected.map(([label, method, url, body]) => ({ label, method, url, body })))(
      '$label → 400',
      async ({ method, url, body }) => {
        expect((await send(method, url, body)).status).toBe(BAD_REQUEST);
      },
    );
  });
});
