import {
  CSRF_HEADER_NAME,
  deref,
  dtoFields,
  flatten,
  generatedTypes,
  INTERNAL_KEY_HEADER,
  operation,
  parameterOf,
  refNameOf,
  requestSchemaOf,
  responseOf,
  responseSchemaOf,
  document,
  SCHEMA_PREFIX,
} from './fixtures/openapi-document';

// M4-01 계약 3~6절: 공개·내부·관리자 모든 작업의 경로·메서드·상태·오류 코드·보안·요청/응답 DTO (DB 불필요).
// 순서 요청 본문·409 본문 DTO 는 이름을 정하지 않았으므로 작업의 요청/응답 스키마를 따라가 형태로 확인한다.

type Row = {
  method: string;
  path: string;
  /** 성공 상태 코드. */
  ok: string;
  /** 성공 본문 DTO(배열이면 [DTO], 본문 없으면 null). */
  body: string | [string] | null;
  /** 요청 본문 DTO 이름(순서 요청은 'ORDER', 없으면 null). */
  request: string | null;
  /** 그 밖의 선언해야 하는 응답: 상태 코드 -> 설명에 있어야 하는 오류 코드. */
  errors: Record<string, string[]>;
};

type RowShape = Pick<Row, 'ok' | 'body' | 'request'> & { errors?: Row['errors'] };
const row = (method: string, path: string, shape: RowShape): Row => ({
  method,
  path,
  errors: {},
  ...shape,
});

const PUBLIC_ROWS: Row[] = [
  row('GET', '/api/profile', {
    ok: '200',
    body: 'ProfileDto',
    request: null,
    errors: { '404': ['PROFILE_NOT_FOUND'] },
  }),
  row('GET', '/api/tech-stacks', { ok: '200', body: ['TechStackDto'], request: null }),
  row('GET', '/api/experiences', { ok: '200', body: ['ExperienceDto'], request: null }),
  row('GET', '/api/projects', { ok: '200', body: ['ProjectSummaryDto'], request: null }),
  row('GET', '/api/projects/{slug}', {
    ok: '200',
    body: 'ProjectDetailDto',
    request: null,
    errors: {
      '404': ['PROJECT_NOT_FOUND'],
    },
  }),
];
const INTERNAL_ROW = row('GET', '/internal/projects/{slug}', {
  ok: '200',
  body: 'InternalProjectDto',
  request: null,
  errors: {
    '401': ['UNAUTHORIZED'],
    '404': ['PROJECT_NOT_FOUND'],
  },
});

const LIST = 'AdminProjectListItemDto';
const ADMIN_ROWS: Row[] = [
  // Projects
  row('GET', '/api/admin/projects', { ok: '200', body: [LIST], request: null }),
  row('GET', '/api/admin/projects/{id}', {
    ok: '200',
    body: 'AdminProjectDto',
    request: null,
    errors: {
      '404': ['PROJECT_NOT_FOUND'],
    },
  }),
  row('POST', '/api/admin/projects', {
    ok: '201',
    body: 'AdminProjectDto',
    request: 'CreateProjectDto',
    errors: {
      '409': ['PROJECT_SLUG_TAKEN'],
      '422': ['THUMBNAIL_REQUIRED'],
    },
  }),
  row('PATCH', '/api/admin/projects/{id}', {
    ok: '200',
    body: 'AdminProjectDto',
    request: 'UpdateProjectDto',
    errors: {
      '404': ['PROJECT_NOT_FOUND'],
      '409': ['PROJECT_SLUG_TAKEN'],
      '422': ['THUMBNAIL_REQUIRED'],
    },
  }),
  row('DELETE', '/api/admin/projects/{id}', {
    ok: '204',
    body: null,
    request: null,
    errors: { '404': ['PROJECT_NOT_FOUND'] },
  }),
  row('PATCH', '/api/admin/projects/order', {
    ok: '200',
    body: [LIST],
    request: 'ORDER',
    errors: {
      '409': ['PROJECT_ORDER_OUTDATED'],
    },
  }),
  // Experiences
  row('GET', '/api/admin/experiences', { ok: '200', body: ['AdminExperienceDto'], request: null }),
  row('POST', '/api/admin/experiences', {
    ok: '201',
    body: 'AdminExperienceDto',
    request: 'CreateExperienceDto',
  }),
  row('PATCH', '/api/admin/experiences/{id}', {
    ok: '200',
    body: 'AdminExperienceDto',
    request: 'UpdateExperienceDto',
    errors: {
      '404': ['EXPERIENCE_NOT_FOUND'],
    },
  }),
  row('DELETE', '/api/admin/experiences/{id}', {
    ok: '204',
    body: null,
    request: null,
    errors: {
      '404': ['EXPERIENCE_NOT_FOUND'],
    },
  }),
  row('PATCH', '/api/admin/experiences/order', {
    ok: '200',
    body: ['AdminExperienceDto'],
    request: 'ORDER',
    errors: {
      '409': ['EXPERIENCE_ORDER_OUTDATED'],
    },
  }),
  // TechStacks
  row('GET', '/api/admin/tech-stacks', { ok: '200', body: ['AdminTechStackDto'], request: null }),
  row('POST', '/api/admin/tech-stacks', {
    ok: '201',
    body: 'AdminTechStackDto',
    request: 'CreateTechStackDto',
    errors: {
      '409': ['TECH_STACK_NAME_TAKEN', 'TECH_STACK_SLUG_TAKEN'],
    },
  }),
  row('PATCH', '/api/admin/tech-stacks/{id}', {
    ok: '200',
    body: 'AdminTechStackDto',
    request: 'UpdateTechStackDto',
    errors: {
      '404': ['TECH_STACK_NOT_FOUND'],
      '409': ['TECH_STACK_NAME_TAKEN', 'TECH_STACK_SLUG_TAKEN'],
    },
  }),
  row('DELETE', '/api/admin/tech-stacks/{id}', {
    ok: '204',
    body: null,
    request: null,
    errors: {
      '404': ['TECH_STACK_NOT_FOUND'],
    },
  }),
  // M4-09b: 기술스택 순서 요청은 scope 를 더한 전용 DTO 다(경력·프로젝트의 ids 전용 본문은 그대로).
  row('PATCH', '/api/admin/tech-stacks/order', {
    ok: '200',
    body: ['AdminTechStackDto'],
    request: 'TechStackOrderDto',
    errors: {
      '409': ['TECH_STACK_ORDER_OUTDATED'],
    },
  }),
  // Profile
  row('GET', '/api/admin/profile', {
    ok: '200',
    body: 'AdminProfileDto',
    request: null,
    errors: {
      '404': ['PROFILE_NOT_FOUND'],
    },
  }),
  row('PUT', '/api/admin/profile', {
    ok: '200',
    body: 'AdminProfileDto',
    request: 'UpdateProfileDto',
  }),
];

const ALL_ROWS = [...PUBLIC_ROWS, INTERNAL_ROW, ...ADMIN_ROWS];
const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const ids = (r: Row) => r.request === 'ORDER';

function bodyMatches(r: Row): void {
  const schema = responseSchemaOf(r.method, r.path, r.ok);
  if (r.body === null) return expect(schema).toBeUndefined();
  if (Array.isArray(r.body)) {
    expect(schema?.type).toBe('array');
    return expect(refNameOf(schema?.items)).toBe(r.body[0]);
  }
  expect(refNameOf(schema)).toBe(r.body);
}

describe('OpenAPI 계약: 포트폴리오 작업 (M4-01 3~6절)', () => {
  it('작업 수는 공개 5·내부 1·관리자 18 이다', () => {
    expect([PUBLIC_ROWS.length, ADMIN_ROWS.length]).toEqual([5, 18]);
  });

  describe('경로·메서드·성공 응답·요청 DTO', () => {
    it.each(ALL_ROWS.map((r) => [r.method, r.path, r] as const))(
      '%s %s 가 있고 성공 응답·본문 DTO 가 계약과 같다',
      (_method, _path, r) => {
        expect(responseOf(r.method, r.path, r.ok)).toBeDefined();
        bodyMatches(r);
        expect(operation(r.method, r.path).tags?.length ?? 0).toBeGreaterThan(0);
      },
    );

    it.each(
      ALL_ROWS.filter((r) => r.request && !ids(r)).map((r) => [r.method, r.path, r] as const),
    )('%s %s 의 요청 본문은 지정한 요청 DTO 다', (_method, _path, r) => {
      expect(refNameOf(requestSchemaOf(r.method, r.path))).toBe(r.request);
      expect(operation(r.method, r.path).requestBody?.required).toBe(true);
    });

    it.each(ADMIN_ROWS.filter(ids).map((r) => [r.method, r.path, r] as const))(
      '%s %s 의 요청 본문은 정수 배열 ids 를 필수로 가진다',
      (_method, _path, r) => {
        const { properties, required } = flatten(requestSchemaOf(r.method, r.path));

        expect(Object.keys(properties)).toEqual(['ids']);
        expect(required).toEqual(['ids']);
        expect(properties.ids?.type).toBe('array');
        expect(properties.ids?.items?.type).toBe('integer');
      },
    );

    it.each(ALL_ROWS.filter((r) => !r.request).map((r) => [r.method, r.path, r] as const))(
      '%s %s 는 요청 본문이 없다',
      (_method, _path, r) => {
        expect(operation(r.method, r.path).requestBody).toBeUndefined();
      },
    );

    it('경로가 계약의 메서드 집합과 같다(없는 메서드를 열지 않는다)', () => {
      const expected = new Map<string, string[]>();
      for (const r of ALL_ROWS) {
        expected.set(r.path, [...(expected.get(r.path) ?? []), r.method.toLowerCase()]);
      }
      for (const [path, methods] of expected) {
        expect([path, Object.keys(document.paths[path] ?? {}).sort()]).toEqual([
          path,
          methods.sort(),
        ]);
      }
    });
  });

  describe('상태·오류 코드 선언', () => {
    it.each(
      ALL_ROWS.flatMap((r) =>
        Object.entries(r.errors).map(([status, codes]) => ({ r, status, codes })),
      ),
    )('$r.method $r.path 의 $status 응답 설명에 $codes 가 있다', ({ r, status, codes }) => {
      const description = responseOf(r.method, r.path, status)?.description ?? '';

      for (const code of codes) expect(description).toContain(code);
    });

    it.each(ADMIN_ROWS.filter((r) => ids(r)).map((r) => [r.method, r.path, r] as const))(
      '%s %s 의 409 본문은 공통 오류 키와 현재 목록 items 를 담는다',
      (_method, _path, r) => {
        const { properties, required } = flatten(responseSchemaOf(r.method, r.path, '409'));

        for (const key of ['statusCode', 'code', 'message', 'path', 'timestamp', 'items']) {
          expect([key, key in properties]).toEqual([key, true]);
          expect([key, required.includes(key)]).toEqual([key, true]);
        }
        expect(properties.items?.type).toBe('array');
        expect(refNameOf(properties.items?.items)).toBe((r.body as [string])[0]);
      },
    );

    it.each(ADMIN_ROWS.map((r) => [r.method, r.path, r] as const))(
      '관리자 %s %s 는 400 VALIDATION_FAILED 를 선언한다',
      (_method, _path, r) => {
        expect(responseOf(r.method, r.path, '400')?.description ?? '').toContain(
          'VALIDATION_FAILED',
        );
      },
    );
  });

  describe('보안·CSRF 헤더', () => {
    it.each(PUBLIC_ROWS.map((r) => [r.method, r.path, r] as const))(
      '공개 %s %s 는 보안 요구·CSRF 헤더가 없다',
      (_method, _path, r) => {
        const op = operation(r.method, r.path);

        expect(op.security ?? []).toEqual([]);
        expect(op.parameters?.some((p) => p.name === CSRF_HEADER_NAME)).toBeFalsy();
      },
    );

    it('내부 GET /internal/projects/{slug} 는 X-Internal-Key 필수 헤더만 요구하고 jb_at 은 요구하지 않는다', () => {
      const op = operation('GET', INTERNAL_ROW.path);

      expect(op.security ?? []).toEqual([]);
      expect(
        parameterOf('GET', INTERNAL_ROW.path, { in: 'header', name: INTERNAL_KEY_HEADER })
          ?.required,
      ).toBe(true);
      expect(parameterOf('GET', INTERNAL_ROW.path, { in: 'path', name: 'slug' })?.required).toBe(
        true,
      );
    });

    it('내부 경로는 prefix 가 없다(/api/internal/projects/{slug} 는 문서에 없다)', () => {
      expect(document.paths['/api/internal/projects/{slug}']).toBeUndefined();
    });

    it.each(ADMIN_ROWS.map((r) => [r.method, r.path, r] as const))(
      '관리자 %s %s 는 jb_at 보안·401 을 선언하고, 변경은 CSRF 필수 헤더·403 도 선언한다',
      (_method, _path, r) => {
        const op = operation(r.method, r.path);
        const csrf = op.parameters?.find((p) => p.in === 'header' && p.name === CSRF_HEADER_NAME);

        expect(op.security).toEqual([{ jb_at: [] }]);
        expect(responseOf(r.method, r.path, '401')).toBeDefined();
        if (MUTATING.has(r.method)) {
          expect(csrf?.required).toBe(true);
          expect(responseOf(r.method, r.path, '403')).toBeDefined();
        } else {
          expect(csrf).toBeUndefined();
        }
      },
    );
  });

  describe('기술스택 두 목록 (M4-09b)', () => {
    const scopeValues = (path: string) => {
      const schema = parameterOf('GET', path, { in: 'query', name: 'scope' })?.schema;
      return [...(deref(schema)?.enum ?? [])].sort();
    };

    it('관리자 GET /api/admin/tech-stacks 의 query scope 는 선택이고 ABOUT·PROJECT 만 받는다', () => {
      const scope = parameterOf('GET', '/api/admin/tech-stacks', { in: 'query', name: 'scope' });

      expect(scope).toBeDefined();
      expect(scope?.required).toBeFalsy();
      expect(scopeValues('/api/admin/tech-stacks')).toEqual(['ABOUT', 'PROJECT']);
    });

    it('공개 GET /api/tech-stacks 의 query scope 는 선택이다(PROJECT 가 아니면 About 목록이라 enum 은 강제하지 않는다)', () => {
      const scope = parameterOf('GET', '/api/tech-stacks', { in: 'query', name: 'scope' });

      expect(scope).toBeDefined();
      expect(scope?.required).toBeFalsy();
    });

    it('PATCH /api/admin/tech-stacks/order 의 요청 본문은 TechStackOrderDto(ids 필수, scope 선택)다', () => {
      const schema = requestSchemaOf('PATCH', '/api/admin/tech-stacks/order');
      const { properties, required } = flatten(schema);

      expect(refNameOf(schema)).toBe('TechStackOrderDto');
      expect(Object.keys(properties).sort()).toEqual(['ids', 'scope']);
      expect(required).toEqual(['ids']);
      expect(properties.ids?.items?.type).toBe('integer');
    });

    it('경력·프로젝트 순서 요청은 그대로 ids 만 가진 본문이다(회귀)', () => {
      for (const path of ['/api/admin/experiences/order', '/api/admin/projects/order']) {
        const { properties, required } = flatten(requestSchemaOf('PATCH', path));

        expect([path, Object.keys(properties)]).toEqual([path, ['ids']]);
        expect([path, required]).toEqual([path, ['ids']]);
      }
    });

    it('PATCH /api/admin/tech-stacks/order 의 409 본문은 공통 오류 키와 현재 목록 items(AdminTechStackDto) 다', () => {
      const { properties, required } = flatten(
        responseSchemaOf('PATCH', '/api/admin/tech-stacks/order', '409'),
      );

      for (const key of ['statusCode', 'code', 'message', 'path', 'timestamp', 'items']) {
        expect([key, key in properties, required.includes(key)]).toEqual([key, true, true]);
      }
      expect(refNameOf(properties.items?.items)).toBe('AdminTechStackDto');
    });

    it('UpdateTechStackDto 에는 scope 가 없다(만든 뒤 바꾸지 않는다)', () => {
      expect(Object.keys(dtoFields('UpdateTechStackDto').properties)).not.toContain('scope');
    });

    it.each([
      ['PortfolioController_techStacks', 'scope'],
      ['AdminTechStacksController_list', 'scope'],
    ])('생성 타입의 %s 쿼리에 선택 %s 가 있다', (operationName, query) => {
      const start = generatedTypes.indexOf(`    ${operationName}: {`);
      const block = generatedTypes.slice(start, generatedTypes.indexOf('\n    };', start));

      expect(start).toBeGreaterThan(0);
      expect(block).toMatch(new RegExp(`\\n\\s+${query}\\?: `));
    });
  });

  describe('쿼리·경로 파라미터', () => {
    it.each([
      ['/api/tech-stacks', 'home'],
      ['/api/projects', 'featured'],
      ['/api/projects', 'tech'],
    ])('GET %s 의 쿼리 %s 는 선택이다', (path, name) => {
      expect(parameterOf('GET', path, { in: 'query', name })?.required).toBeFalsy();
      expect(parameterOf('GET', path, { in: 'query', name })).toBeDefined();
    });

    it('GET /api/projects/{slug} 의 slug 는 필수 경로 파라미터다', () => {
      expect(
        parameterOf('GET', '/api/projects/{slug}', { in: 'path', name: 'slug' })?.required,
      ).toBe(true);
    });

    it.each(
      ADMIN_ROWS.filter((r) => r.path.endsWith('/{id}')).map((r) => [r.method, r.path] as const),
    )('%s %s 의 id 는 필수 정수 경로 파라미터다', (method, path) => {
      const id = parameterOf(method, path, { in: 'path', name: 'id' });

      expect(id?.required).toBe(true);
      expect(id?.schema?.type).toBe('integer');
    });
  });

  describe('생성 타입 경로', () => {
    it.each([...new Set(ALL_ROWS.map((r) => r.path))])('api-types.ts 에 %s 경로가 있다', (path) => {
      expect(generatedTypes).toContain(`"${path}": {`);
    });

    it('스키마 참조는 모두 components.schemas 에서 풀린다', () => {
      const text = JSON.stringify(document);
      const refs = [...text.matchAll(/"\$ref":"(#\/components\/schemas\/[^"]+)"/g)].map(
        (m) => m[1],
      );
      const missing = refs.filter(
        (ref) => !document.components.schemas[(ref as string).slice(SCHEMA_PREFIX.length)],
      );

      expect(missing).toEqual([]);
    });
  });
});
