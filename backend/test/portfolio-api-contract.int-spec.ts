import { createHarness, type Harness } from './fixtures/admin-posts-app';
import { PORTFOLIO_ADMIN_ROUTES, PORTFOLIO_PROFILE_BODY } from './fixtures/admin-routes';
import { CSRF_HEADER } from './fixtures/auth-http';
import { expectErrorShape } from './fixtures/error-body';
import { INTERNAL_KEY_HEADER_NAME, TEST_INTERNAL_KEY } from './fixtures/internal-key';

// M4-01 계약 3~5·7절: 포트폴리오 핸들러는 구현 전 501 NOT_IMPLEMENTED 이고, 그 앞에서 인증·CSRF·내부 키·DTO 검증이 먼저 동작한다.
// 동작(조회·저장)은 M4-02·M4-03 에서 구현하므로 여기서는 "계약만 있는 상태"를 고정한다. 구현이 채워지면 501 기대는
// 해당 작업이 실제 상태로 바꾼다(관리자 경로는 fixtures/admin-routes.ts 의 IMPLEMENTED_STATUS_AFTER_GUARD 도 함께).
//
// M4-02 로 프로필·기술스택·경력은 구현됐다(동작은 portfolio-*·admin-tech-stacks·admin-experiences·admin-profile 테스트).
// 여기서 501 은 프로젝트(M4-03) 경로만 본다. 구현된 경로의 가드 뒤 상태는 auth-guard.int-spec.ts(statusAfterGuard)가 본다.
//
// 해석: 잘못된 본문 케이스는 DTO 단독으로 판정되는 것만 쓴다(DB·기존 행이 필요한 판정은 M4-03).
// 특히 PATCH 의 endedOn < startedOn 은 두 날짜가 한 본문에 함께 있을 때만 쓴다.

const NOT_IMPLEMENTED = 501;
const BAD_REQUEST = 400;
const OK_BODY_SAMPLE = { title: 'Portfolio Project', summary: '한 줄 소개' };

const PUBLIC_ROUTES = [
  '/api/projects',
  '/api/projects?featured=true&tech=react',
  '/api/projects/some-project',
];

const pathOf = (url: string): string => url.split('?')[0] ?? url;

describe('포트폴리오 API 계약 (실제 PostgreSQL, 핸들러는 501)', () => {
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

  describe('공개 API: 로그인 없이 GET 만, 프로젝트는 구현 전이라 501', () => {
    it.each(PUBLIC_ROUTES)(
      'GET %s 는 로그인 없이 501 NOT_IMPLEMENTED 공통 에러 형식이다',
      async (url) => {
        const response = await h.anonymous().get(url);

        expect(response.status).toBe(NOT_IMPLEMENTED);
        expectErrorShape(response.body, {
          statusCode: NOT_IMPLEMENTED,
          code: 'NOT_IMPLEMENTED',
          path: pathOf(url),
        });
      },
    );

    it.each([
      '/api/profile',
      '/api/tech-stacks',
      '/api/experiences',
      '/api/projects',
      '/api/projects/x',
    ])('%s 는 GET 외 메서드가 없다(POST 는 라우트 없음 404·405)', async (url) => {
      const response = await h.anonymous().post(url).set(CSRF_HEADER, 'jblog').send({});

      expect([404, 405]).toContain(response.status);
    });
  });

  describe('내부 API: GET /internal/projects/:slug (prefix 밖, InternalKeyGuard)', () => {
    it('키 없음 → 401 UNAUTHORIZED, 501 이 아니다', async () => {
      const response = await h.anonymous().get('/internal/projects/some-project');

      expect(response.status).toBe(401);
      expectErrorShape(response.body, {
        statusCode: 401,
        code: 'UNAUTHORIZED',
        path: '/internal/projects/some-project',
      });
    });

    it('키가 틀림 → 401 UNAUTHORIZED', async () => {
      const response = await h
        .anonymous()
        .get('/internal/projects/some-project')
        .set(INTERNAL_KEY_HEADER_NAME, `${TEST_INTERNAL_KEY}-wrong`);

      expect(response.status).toBe(401);
      expect(response.body.code).toBe('UNAUTHORIZED');
    });

    it('올바른 키 → 501 NOT_IMPLEMENTED 이고 응답은 private, no-store 다', async () => {
      const response = await h
        .anonymous()
        .get('/internal/projects/some-project')
        .set(INTERNAL_KEY_HEADER_NAME, TEST_INTERNAL_KEY);

      expect(response.status).toBe(NOT_IMPLEMENTED);
      expectErrorShape(response.body, {
        statusCode: NOT_IMPLEMENTED,
        code: 'NOT_IMPLEMENTED',
        path: '/internal/projects/some-project',
      });
      expect(response.headers['cache-control']).toBe('private, no-store');
    });

    it('관리자 쿠키만으로는 내부 경로를 열 수 없다(키 없음 → 401)', async () => {
      const response = await h.get('/internal/projects/some-project');

      expect(response.status).toBe(401);
    });

    it('/api/internal/projects/x 는 없다(내부 경로는 전역 prefix 밖) → 404', async () => {
      const response = await h
        .anonymous()
        .get('/api/internal/projects/x')
        .set(INTERNAL_KEY_HEADER_NAME, TEST_INTERNAL_KEY);

      expect(response.status).toBe(404);
    });
  });

  describe('관리자 API: 가드가 501 보다 먼저다', () => {
    it.each(PORTFOLIO_ADMIN_ROUTES)(
      '%s %s 는 로그인 없이 401 UNAUTHORIZED 다',
      async (method, url, body) => {
        const call = h.anonymous()[method](url).set(CSRF_HEADER, 'jblog');
        const response = await (body ? call.send(body) : call);

        expect(response.status).toBe(401);
        expectErrorShape(response.body, {
          statusCode: 401,
          code: 'UNAUTHORIZED',
          path: pathOf(url),
        });
      },
    );

    it.each(PORTFOLIO_ADMIN_ROUTES.filter(([method]) => method !== 'get'))(
      '%s %s 는 로그인했어도 X-Requested-With 가 없으면 403 CSRF_REQUIRED 다',
      async (method, url, body) => {
        const call = h.anonymous()[method](url).set('Cookie', `jb_at=${h.admin.access}`);
        const response = await (body ? call.send(body) : call);

        expect(response.status).toBe(403);
        expectErrorShape(response.body, {
          statusCode: 403,
          code: 'CSRF_REQUIRED',
          path: pathOf(url),
        });
      },
    );

    it.each(PORTFOLIO_ADMIN_ROUTES.filter(([, url]) => url.startsWith('/api/admin/projects')))(
      '%s %s (프로젝트, M4-03 전)는 로그인+올바른 본문이면 501 NOT_IMPLEMENTED 다',
      async (method, url, body) => {
        const call = { get: h.get, post: h.post, patch: h.patch, put: h.put, delete: h.del }[
          method
        ];
        const response = await (method === 'get' || method === 'delete'
          ? call(url)
          : call(url, body ?? {}));

        expect(response.status).toBe(NOT_IMPLEMENTED);
        expectErrorShape(response.body, {
          statusCode: NOT_IMPLEMENTED,
          code: 'NOT_IMPLEMENTED',
          path: pathOf(url),
        });
      },
    );

    it.each([
      ['/api/admin/projects/order', NOT_IMPLEMENTED, 'NOT_IMPLEMENTED'],
      ['/api/admin/experiences/order', 409, 'EXPERIENCE_ORDER_OUTDATED'],
      ['/api/admin/tech-stacks/order', 409, 'TECH_STACK_ORDER_OUTDATED'],
    ])(
      'PATCH %s 는 :id 가 아니라 순서 변경 라우트로 간다(숫자 id 검증 400 이 아니라 %i %s)',
      async (url, status, code) => {
        const response = await h.patch(url, { ids: [3, 1, 2] });

        expect(response.status).toBe(status);
        expect(response.body.code).toBe(code);
      },
    );

    it.each([
      ['/api/admin/projects', NOT_IMPLEMENTED],
      ['/api/admin/experiences', 201],
      ['/api/admin/tech-stacks', 201],
    ])(
      '본문의 null 로 비울 수 있는 값(%s 의 선택 필드)은 400 이 아니라 핸들러까지 간다(%i)',
      async (url, status) => {
        const bodies: Record<string, object> = {
          '/api/admin/projects': {
            ...OK_BODY_SAMPLE,
            contentMd: null,
            thumbnailUrl: null,
            role: null,
            startedOn: null,
            endedOn: null,
            githubUrl: null,
            demoUrl: null,
          },
          '/api/admin/experiences': {
            company: 'Acme',
            role: 'Engineer',
            startedOn: '2024-01-01',
            description: '설명',
            logoUrl: null,
            endedOn: null,
          },
          '/api/admin/tech-stacks': { name: 'Go', iconKey: 'go', category: null },
        };

        const response = await h.post(url, bodies[url] ?? {});

        expect(response.status).toBe(status);
      },
    );
  });

  describe('관리자 API: 잘못된 본문은 400 VALIDATION_FAILED 이고 501 이 아니다 (DTO 검증이 붙어 있다)', () => {
    const FIFTY_ONE = 'a'.repeat(51);
    const LONG_URL = `https://example.com/${'a'.repeat(500)}`;
    const validProfile = PORTFOLIO_PROFILE_BODY;
    const withoutKey = (key: string) =>
      Object.fromEntries(Object.entries(validProfile).filter(([name]) => name !== key));

    type Case = [label: string, method: 'post' | 'patch' | 'put', url: string, body: object];
    const CASES: Case[] = [
      // 프로젝트 생성·수정
      ['빈 title', 'post', '/api/admin/projects', { ...OK_BODY_SAMPLE, title: '' }],
      [
        '공백뿐인 title(앞뒤 공백을 제거한 뒤 길이를 잰다)',
        'post',
        '/api/admin/projects',
        { ...OK_BODY_SAMPLE, title: '   ' },
      ],
      ['title 없음', 'post', '/api/admin/projects', { summary: '한 줄 소개' }],
      [
        'summary 61자',
        'post',
        '/api/admin/projects',
        { ...OK_BODY_SAMPLE, summary: 'ㄱ'.repeat(61) },
      ],
      ['빈 summary', 'post', '/api/admin/projects', { ...OK_BODY_SAMPLE, summary: '' }],
      ['title 201자', 'post', '/api/admin/projects', { ...OK_BODY_SAMPLE, title: 'a'.repeat(201) }],
      ['대문자가 든 slug', 'post', '/api/admin/projects', { ...OK_BODY_SAMPLE, slug: 'Bad_Slug' }],
      ['slug 101자', 'post', '/api/admin/projects', { ...OK_BODY_SAMPLE, slug: 'a'.repeat(101) }],
      [
        '날짜 형식이 아닌 startedOn',
        'post',
        '/api/admin/projects',
        { ...OK_BODY_SAMPLE, startedOn: '2025/01/01' },
      ],
      [
        '달력에 없는 날짜',
        'post',
        '/api/admin/projects',
        { ...OK_BODY_SAMPLE, startedOn: '2025-13-40' },
      ],
      [
        'endedOn 이 startedOn 보다 앞',
        'post',
        '/api/admin/projects',
        { ...OK_BODY_SAMPLE, startedOn: '2025-02-01', endedOn: '2025-01-31' },
      ],
      [
        'techStackIds 중복',
        'post',
        '/api/admin/projects',
        { ...OK_BODY_SAMPLE, techStackIds: [1, 1] },
      ],
      [
        'techStackIds 21개',
        'post',
        '/api/admin/projects',
        { ...OK_BODY_SAMPLE, techStackIds: Array.from({ length: 21 }, (_, i) => i + 1) },
      ],
      [
        'techStackIds 가 정수가 아님',
        'post',
        '/api/admin/projects',
        { ...OK_BODY_SAMPLE, techStackIds: ['a'] },
      ],
      [
        'thumbnailUrl 이 /uploads/·http(s) 가 아님',
        'post',
        '/api/admin/projects',
        { ...OK_BODY_SAMPLE, thumbnailUrl: 'javascript:alert(1)' },
      ],
      [
        'thumbnailUrl 501자',
        'post',
        '/api/admin/projects',
        { ...OK_BODY_SAMPLE, thumbnailUrl: LONG_URL },
      ],
      [
        'githubUrl 이 /uploads/ 경로(링크는 http(s) 절대 URL 만)',
        'post',
        '/api/admin/projects',
        { ...OK_BODY_SAMPLE, githubUrl: '/uploads/a.png' },
      ],
      [
        'isPublished 가 불리언이 아님',
        'post',
        '/api/admin/projects',
        { ...OK_BODY_SAMPLE, isPublished: 'yes' },
      ],
      ['수정에서 title 을 null 로 비움', 'patch', '/api/admin/projects/1', { title: null }],
      ['수정에서 summary 를 null 로 비움', 'patch', '/api/admin/projects/1', { summary: null }],
      ['수정에서 slug 를 null 로 비움', 'patch', '/api/admin/projects/1', { slug: null }],
      [
        '수정에서 isPublished 를 null 로 비움',
        'patch',
        '/api/admin/projects/1',
        { isPublished: null },
      ],
      [
        '수정에서 isFeatured 를 null 로 비움',
        'patch',
        '/api/admin/projects/1',
        { isFeatured: null },
      ],
      [
        '수정에서 techStackIds 를 null 로 비움',
        'patch',
        '/api/admin/projects/1',
        { techStackIds: null },
      ],
      ['수정의 summary 61자', 'patch', '/api/admin/projects/1', { summary: 'ㄱ'.repeat(61) }],
      [
        '수정에서 두 날짜가 함께 있고 endedOn 이 앞',
        'patch',
        '/api/admin/projects/1',
        { startedOn: '2025-02-01', endedOn: '2025-01-31' },
      ],
      // 경력
      [
        '경력: 빈 company',
        'post',
        '/api/admin/experiences',
        { company: '', role: 'r', startedOn: '2024-01-01', description: 'd' },
      ],
      [
        '경력: startedOn 없음',
        'post',
        '/api/admin/experiences',
        { company: 'c', role: 'r', description: 'd' },
      ],
      [
        '경력: description 5001자',
        'post',
        '/api/admin/experiences',
        { company: 'c', role: 'r', startedOn: '2024-01-01', description: 'a'.repeat(5001) },
      ],
      [
        '경력: endedOn 이 startedOn 보다 앞',
        'post',
        '/api/admin/experiences',
        {
          company: 'c',
          role: 'r',
          startedOn: '2024-02-01',
          endedOn: '2024-01-01',
          description: 'd',
        },
      ],
      [
        '경력 수정: startedOn 을 null 로 비움',
        'patch',
        '/api/admin/experiences/1',
        { startedOn: null },
      ],
      [
        '경력 수정: company 를 null 로 비움',
        'patch',
        '/api/admin/experiences/1',
        { company: null },
      ],
      // 기술스택
      ['기술스택: 빈 name', 'post', '/api/admin/tech-stacks', { name: '', iconKey: 'go' }],
      ['기술스택: name 51자', 'post', '/api/admin/tech-stacks', { name: FIFTY_ONE, iconKey: 'go' }],
      [
        '기술스택: iconKey 에 대시(^[a-z0-9]+$ 위반)',
        'post',
        '/api/admin/tech-stacks',
        { name: 'Vue', iconKey: 'vue-js' },
      ],
      [
        '기술스택: iconKey 대문자',
        'post',
        '/api/admin/tech-stacks',
        { name: 'Vue', iconKey: 'Vue' },
      ],
      ['기술스택: iconKey 없음', 'post', '/api/admin/tech-stacks', { name: 'Vue' }],
      [
        '기술스택: showOnHome 불리언 아님',
        'post',
        '/api/admin/tech-stacks',
        { name: 'Vue', iconKey: 'vue', showOnHome: 'x' },
      ],
      ['기술스택 수정: name 을 null 로 비움', 'patch', '/api/admin/tech-stacks/1', { name: null }],
      [
        '기술스택 수정: iconKey 를 null 로 비움',
        'patch',
        '/api/admin/tech-stacks/1',
        { iconKey: null },
      ],
      // 프로필(전체 교체, 모든 필드 필수)
      ['프로필: bio 없음', 'put', '/api/admin/profile', withoutKey('bio')],
      [
        '프로필: avatarUrl 생략(비우려면 null)',
        'put',
        '/api/admin/profile',
        withoutKey('avatarUrl'),
      ],
      ['프로필: socialLinks 생략', 'put', '/api/admin/profile', withoutKey('socialLinks')],
      [
        '프로필: 이메일 형식이 아님',
        'put',
        '/api/admin/profile',
        { ...validProfile, email: 'not-an-email' },
      ],
      [
        '프로필: 없는 소셜 type',
        'put',
        '/api/admin/profile',
        { ...validProfile, socialLinks: [{ type: 'facebook', url: 'https://example.com' }] },
      ],
      [
        '프로필: 소셜 url 이 http(s) 아님',
        'put',
        '/api/admin/profile',
        { ...validProfile, socialLinks: [{ type: 'github', url: 'ftp://example.com' }] },
      ],
      [
        '프로필: 소셜 링크 11개',
        'put',
        '/api/admin/profile',
        {
          ...validProfile,
          socialLinks: Array.from({ length: 11 }, () => ({
            type: 'website',
            url: 'https://example.com',
          })),
        },
      ],
      ['프로필: name 51자', 'put', '/api/admin/profile', { ...validProfile, name: FIFTY_ONE }],
      [
        '프로필: headline 이 null',
        'put',
        '/api/admin/profile',
        { ...validProfile, headline: null },
      ],
    ];

    it.each(CASES.map((c) => ({ label: c[0], method: c[1], url: c[2], body: c[3] })))(
      '$label → 400 VALIDATION_FAILED',
      async ({ method, url, body }) => {
        const response = await h[method](url, body);

        expect(response.status).toBe(BAD_REQUEST);
        expectErrorShape(response.body, {
          statusCode: BAD_REQUEST,
          code: 'VALIDATION_FAILED',
          path: url,
        });
      },
    );

    it.each([
      ['빈 ids', { ids: [] }],
      ['ids 중복', { ids: [1, 1, 2] }],
      ['ids 가 정수가 아님', { ids: ['a'] }],
      ['ids 가 소수', { ids: [1.5] }],
      ['ids 없음', {}],
      ['ids 가 null', { ids: null }],
    ])('순서 변경: %s → 세 순서 라우트 모두 400 VALIDATION_FAILED', async (_label, body) => {
      for (const url of [
        '/api/admin/projects/order',
        '/api/admin/experiences/order',
        '/api/admin/tech-stacks/order',
      ]) {
        const response = await h.patch(url, body);

        expect([url, response.status]).toEqual([url, BAD_REQUEST]);
        expectErrorShape(response.body, {
          statusCode: BAD_REQUEST,
          code: 'VALIDATION_FAILED',
          path: url,
        });
      }
    });
  });
});
