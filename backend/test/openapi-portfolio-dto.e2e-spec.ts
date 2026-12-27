import { ERROR_CODES } from '../src/common/errors/error-codes';
import {
  deref,
  dtoFields,
  flatten,
  generatedSchemaBlock,
  refNameOf,
  type SchemaNode,
} from './fixtures/openapi-document';

// M4-01 계약 1~3·5·6절: 포트폴리오 DTO 의 OpenAPI 필드·필수·nullable·format·enum·길이 제약과 생성 타입.
// 저장소에 커밋된 backend/openapi.json 과 frontend/src/generated/api-types.ts 를 읽어 고정한다(DB 불필요).
// 지시서가 이름을 정한 DTO 만 이름으로 찾는다. 순서 요청·409 본문 DTO 이름은 정하지 않았으므로 작업 쪽 테스트가 경로로 찾는다.

type Kind = 'string' | 'integer' | 'boolean' | 'array';
interface Field {
  t: Kind;
  /** 응답에서 null 이 올 수 있거나, 요청에서 null 로 비울 수 있다(nullable: true). */
  n?: true;
  /** string 의 format (date·date-time·email). */
  fmt?: string;
  enumValues?: string[];
  min?: number;
  max?: number;
  pattern?: string;
  def?: unknown;
  /** array 의 최대 개수. */
  maxItems?: number;
  /** array 항목이 가리키는 DTO 이름. */
  itemRef?: string;
  /** array 항목이 이름 없는 DTO 일 때 그 필드 이름 목록. */
  itemFields?: string[];
  /**
   * 요청 DTO 의 선택 필드인데 OpenAPI default 를 정하지 않은 것(M4-09b: 기본값이 scope 에 따라 달라진다).
   * 생성 타입의 `?` 표시는 default 선언 여부에 따라 달라지므로 있든 없든 허용한다.
   */
  looseOptional?: true;
}

const S: Field = { t: 'string' };
const S_NULL: Field = { t: 'string', n: true };
const DATE: Field = { t: 'string', fmt: 'date' };
const DATE_NULL: Field = { t: 'string', fmt: 'date', n: true };
const DATE_TIME: Field = { t: 'string', fmt: 'date-time' };
const INT: Field = { t: 'integer' };
const BOOL: Field = { t: 'boolean' };
const slugField = (extra: Partial<Field> = {}): Field => ({
  t: 'string',
  min: 1,
  max: 100,
  pattern: '^[a-z0-9-]+$',
  ...extra,
});
const text = (min: number, max: number, extra: Partial<Field> = {}): Field => ({
  t: 'string',
  min,
  max,
  ...extra,
});
const url = (extra: Partial<Field> = {}): Field => ({ t: 'string', max: 500, ...extra });
const SOCIAL_TYPES = ['github', 'linkedin', 'website', 'x', 'youtube'];
// M4-09b: 기술스택 목록 구분. enum 은 인라인이든 이름 있는 스키마든 deref 해서 본다.
const TECH_STACK_SCOPES = ['ABOUT', 'PROJECT'];
const SCOPE: Field = { t: 'string', enumValues: TECH_STACK_SCOPES };
const SCOPE_OPTIONAL: Field = { ...SCOPE, looseOptional: true };

const PROJECT_SUMMARY: Record<string, Field> = {
  slug: S,
  title: S,
  summary: S,
  thumbnailUrl: S,
  role: S_NULL,
  startedOn: DATE_NULL,
  endedOn: DATE_NULL,
  isFeatured: BOOL,
  techStacks: { t: 'array', itemRef: 'ProjectTechStackDto' },
};
const PROJECT_DETAIL: Record<string, Field> = {
  ...PROJECT_SUMMARY,
  githubUrl: S_NULL,
  demoUrl: S_NULL,
  updatedAt: DATE_TIME,
};
const ADMIN_PROJECT_LIST_ITEM: Record<string, Field> = {
  id: INT,
  slug: S,
  title: S,
  summary: S,
  thumbnailUrl: S_NULL,
  isPublished: BOOL,
  isFeatured: BOOL,
  sortOrder: INT,
  updatedAt: DATE_TIME,
};
const EXPERIENCE: Record<string, Field> = {
  id: INT,
  company: S,
  role: S,
  logoUrl: S_NULL,
  startedOn: DATE,
  endedOn: DATE_NULL,
  description: S,
};
const TECH_STACK: Record<string, Field> = { name: S, slug: S, iconKey: S, category: S_NULL };
const PROFILE: Record<string, Field> = {
  name: S,
  title: S,
  headline: S,
  intro: S,
  bio: S,
  avatarUrl: S_NULL,
  resumeUrl: S_NULL,
  email: S,
  socialLinks: { t: 'array', itemRef: 'SocialLinkDto' },
};

// 응답 DTO: 모든 필드가 필수(비울 수 있는 값도 빼지 않고 null, 계약 C3).
const RESPONSE_DTOS: Record<string, Record<string, Field>> = {
  SocialLinkDto: { type: { t: 'string', enumValues: SOCIAL_TYPES }, url: url() },
  ProfileDto: PROFILE,
  AdminProfileDto: { ...PROFILE, updatedAt: DATE_TIME },
  TechStackDto: TECH_STACK,
  ExperienceDto: EXPERIENCE,
  ProjectTechStackDto: { name: S, slug: S, iconKey: S },
  ProjectSummaryDto: PROJECT_SUMMARY,
  ProjectDetailDto: PROJECT_DETAIL,
  AdminProjectListItemDto: ADMIN_PROJECT_LIST_ITEM,
  AdminProjectDto: {
    ...ADMIN_PROJECT_LIST_ITEM,
    contentMd: S_NULL,
    role: S_NULL,
    startedOn: DATE_NULL,
    endedOn: DATE_NULL,
    githubUrl: S_NULL,
    demoUrl: S_NULL,
    techStacks: { t: 'array', itemFields: ['id', 'name', 'slug', 'iconKey'] },
  },
  AdminExperienceDto: { ...EXPERIENCE, sortOrder: INT },
  AdminTechStackDto: {
    id: INT,
    ...TECH_STACK,
    showOnHome: BOOL,
    sortOrder: INT,
    projectCount: INT,
    scope: SCOPE,
  },
};

// 요청 DTO: [필드 표, 필수 목록]. 선택 필드는 required 에 없고, 비울 수 있는 필드만 nullable 이다.
const PROJECT_REQUEST_FIELDS: Record<string, Field> = {
  title: text(1, 200),
  summary: text(1, 60),
  slug: slugField(),
  contentMd: text(0, 200_000, { n: true, min: undefined }),
  thumbnailUrl: url({ n: true }),
  role: text(1, 100, { n: true }),
  startedOn: DATE_NULL,
  endedOn: DATE_NULL,
  githubUrl: url({ n: true }),
  demoUrl: url({ n: true }),
  isFeatured: BOOL,
  isPublished: BOOL,
  techStackIds: { t: 'array', maxItems: 20 },
};
const withoutNullable = (fields: Record<string, Field>, names: string[]) =>
  Object.fromEntries(
    Object.entries(fields).map(([name, field]) => [
      name,
      names.includes(name) ? field : { ...field, n: undefined },
    ]),
  );

const REQUEST_DTOS: Record<string, [Record<string, Field>, string[]]> = {
  CreateProjectDto: [
    {
      ...withoutNullable(PROJECT_REQUEST_FIELDS, [
        'contentMd',
        'thumbnailUrl',
        'role',
        'startedOn',
        'endedOn',
        'githubUrl',
        'demoUrl',
      ]),
      isFeatured: { ...BOOL, def: false },
      isPublished: { ...BOOL, def: false },
    },
    ['title', 'summary'],
  ],
  UpdateProjectDto: [
    withoutNullable(PROJECT_REQUEST_FIELDS, [
      'contentMd',
      'thumbnailUrl',
      'role',
      'startedOn',
      'endedOn',
      'githubUrl',
      'demoUrl',
    ]),
    [],
  ],
  CreateExperienceDto: [
    {
      company: text(1, 100),
      role: text(1, 100),
      startedOn: DATE,
      description: text(1, 5000),
      logoUrl: url({ n: true }),
      endedOn: DATE_NULL,
    },
    ['company', 'role', 'startedOn', 'description'],
  ],
  UpdateExperienceDto: [
    {
      company: text(1, 100),
      role: text(1, 100),
      startedOn: DATE,
      description: text(1, 5000),
      logoUrl: url({ n: true }),
      endedOn: DATE_NULL,
    },
    [],
  ],
  CreateTechStackDto: [
    {
      name: text(1, 50),
      iconKey: text(1, 100, { pattern: '^[a-z0-9]+$' }),
      slug: slugField(),
      category: text(1, 50, { n: true }),
      // 기본값이 scope 에 따라 달라진다(ABOUT true, PROJECT false). OpenAPI default 는 정하지 않는다.
      showOnHome: { ...BOOL, looseOptional: true },
      scope: SCOPE_OPTIONAL,
    },
    ['name', 'iconKey'],
  ],
  // UpdateTechStackDto 는 scope 를 받지 않는다(만든 뒤 바꾸지 않는다).
  TechStackOrderDto: [{ ids: { t: 'array' }, scope: SCOPE_OPTIONAL }, ['ids']],
  UpdateTechStackDto: [
    {
      name: text(1, 50),
      iconKey: text(1, 100, { pattern: '^[a-z0-9]+$' }),
      slug: slugField(),
      category: text(1, 50, { n: true }),
      showOnHome: BOOL,
    },
    [],
  ],
  UpdateProfileDto: [
    {
      name: text(1, 50),
      title: text(1, 100),
      headline: text(1, 200),
      intro: text(1, 1000),
      bio: text(1, 5000),
      email: text(0, 254, { min: undefined, fmt: 'email' }),
      avatarUrl: url({ n: true }),
      resumeUrl: url({ n: true }),
      socialLinks: { t: 'array', itemRef: 'SocialLinkDto', maxItems: 10 },
    },
    ['name', 'title', 'headline', 'intro', 'bio', 'email', 'avatarUrl', 'resumeUrl', 'socialLinks'],
  ],
};

/** [기대 값, 스키마의 실제 값, 이름]. 기대 값이 없는(undefined) 항목은 검사하지 않는다(nullable 은 항상 검사). */
function constraintsOf(
  rawNode: SchemaNode | undefined,
  expected: Field,
): Array<[string, unknown, unknown]> {
  const node = deref(rawNode);
  return [
    ['type', node?.type, expected.t],
    ['format', node?.format, expected.fmt],
    ['minLength', node?.minLength, expected.min],
    ['maxLength', node?.maxLength, expected.max],
    ['pattern', node?.pattern, expected.pattern],
    ['default', node?.default, expected.def],
    ['maxItems', node?.maxItems, expected.maxItems],
    ['enum', node?.enum && [...node.enum].sort(), expected.enumValues],
  ];
}

function expectField(name: string, node: SchemaNode | undefined, expected: Field): void {
  expect([`${name}.nullable`, node?.nullable]).toEqual([`${name}.nullable`, expected.n]);
  for (const [what, actual, wanted] of constraintsOf(node, expected)) {
    if (wanted !== undefined)
      expect([`${name}.${what}`, actual]).toEqual([`${name}.${what}`, wanted]);
  }
  if (expected.itemRef) expect(refNameOf(node?.items)).toBe(expected.itemRef);
  if (expected.itemFields) {
    const itemNames = Object.keys(flatten(node?.items).properties).sort();
    expect(itemNames).toEqual([...expected.itemFields].sort());
  }
}

function expectGenerated(dto: string, fields: Record<string, Field>, required: string[]): void {
  const block = generatedSchemaBlock(dto);
  for (const [name, field] of Object.entries(fields)) {
    // default 가 있는 필드는 생성기가 필수로 출력한다(기존 CreateCategoryDto.isActive 도 같다). `?` 는 있든 없든 허용하고,
    // OpenAPI 쪽 required 제외·default 값은 요청 DTO 검사가 본다.
    const hasDefault = field.def !== undefined || field.looseOptional === true;
    const optional = hasDefault ? '\\??' : required.includes(name) ? '' : '\\?';
    const nullable = field.n ? ' \\| null' : '';
    const pattern = new RegExp(`\\n\\s+${name}${optional}: [^\\n]*?${nullable};`);
    expect([name, pattern.test(block)]).toEqual([name, true]);
    if (!field.n) {
      const line = block.split('\n').find((l) => new RegExp(`^\\s+${name}\\??: `).test(l)) ?? '';
      expect([name, line.includes('| null')]).toEqual([name, false]);
    }
  }
  if (Object.values(fields).some((field) => field.fmt === 'date')) {
    expect(block).toContain('/** Format: date */');
  }
}

describe('OpenAPI 계약: 포트폴리오 응답 DTO (M4-01 3·5절)', () => {
  describe.each(Object.entries(RESPONSE_DTOS))('%s', (dto, fields) => {
    it('필드가 정확히 계약과 같고 모두 필수다(비울 수 있는 값도 빼지 않는다)', () => {
      const { properties, required } = dtoFields(dto);

      expect(Object.keys(properties).sort()).toEqual(Object.keys(fields).sort());
      expect([...required].sort()).toEqual(Object.keys(fields).sort());
    });

    it('필드 타입·nullable·format·enum 이 계약과 같다', () => {
      const { properties } = dtoFields(dto);

      for (const [name, field] of Object.entries(fields))
        expectField(name, properties[name], field);
    });

    it('생성 타입(api-types.ts)에 같은 필드가 있고 null 허용 여부가 같다', () => {
      expectGenerated(dto, fields, Object.keys(fields));
    });
  });

  it('ProjectSummaryDto 의 thumbnailUrl 은 null 불가다(공개 프로젝트는 항상 썸네일이 있다)', () => {
    expect(dtoFields('ProjectSummaryDto').properties.thumbnailUrl?.nullable).toBeUndefined();
  });

  it('ProjectDetailDto 는 contentMd 가 없다(메타만)', () => {
    expect(dtoFields('ProjectDetailDto').properties.contentMd).toBeUndefined();
  });

  it('InternalProjectDto 는 project 하나뿐이고 ProjectDetailDto 필드에 contentMd(null 가능)를 더한 것이다', () => {
    const { properties, required } = dtoFields('InternalProjectDto');

    expect(Object.keys(properties)).toEqual(['project']);
    expect(required).toEqual(['project']);
    const project = flatten(properties.project);
    const expected = { ...PROJECT_DETAIL, contentMd: S_NULL };
    expect(Object.keys(project.properties).sort()).toEqual(Object.keys(expected).sort());
    expect([...project.required].sort()).toEqual(Object.keys(expected).sort());
    for (const [name, field] of Object.entries(expected)) {
      expectField(name, project.properties[name], field);
    }
    expect(project.properties.techStacks?.items?.$ref).toContain('ProjectTechStackDto');
    expect(generatedSchemaBlock('InternalProjectDto')).toMatch(/\n\s+project: /);
  });
});

describe('OpenAPI 계약: 포트폴리오 요청 DTO (M4-01 5절, C1~C6)', () => {
  describe.each(Object.entries(REQUEST_DTOS))('%s', (dto, [fields, requiredFields]) => {
    it('필드가 정확히 계약과 같고 필수는 계약의 필수뿐이다', () => {
      const { properties, required } = dtoFields(dto);

      expect(Object.keys(properties).sort()).toEqual(Object.keys(fields).sort());
      expect([...required].sort()).toEqual([...requiredFields].sort());
    });

    it('타입·nullable(null 로 비울 수 있는 필드만)·format·길이·패턴·기본값이 계약과 같다', () => {
      const { properties } = dtoFields(dto);

      for (const [name, field] of Object.entries(fields))
        expectField(name, properties[name], field);
    });

    it('생성 타입에 같은 필드가 있고 선택 필드는 ? 로 표시된다', () => {
      expectGenerated(dto, fields, requiredFields);
    });
  });

  it('CreateProjectDto·UpdateProjectDto 의 techStackIds 는 정수 배열이고 null 불가다', () => {
    for (const dto of ['CreateProjectDto', 'UpdateProjectDto']) {
      const node = dtoFields(dto).properties.techStackIds;

      expect([dto, node?.items?.type]).toEqual([dto, 'integer']);
      expect([dto, node?.nullable]).toEqual([dto, undefined]);
    }
  });

  it('UpdateProfileDto.socialLinks 항목은 SocialLinkDto(type 인라인 enum·url) 다', () => {
    const item = flatten(dtoFields('UpdateProfileDto').properties.socialLinks?.items);

    expect(Object.keys(item.properties).sort()).toEqual(['type', 'url']);
    expect([...item.required].sort()).toEqual(['type', 'url']);
    expect(item.properties.type?.$ref).toBeUndefined();
  });
});

describe('오류 코드 상수 (M4-01 6절)', () => {
  it.each([
    'PROFILE_NOT_FOUND',
    'PROJECT_NOT_FOUND',
    'EXPERIENCE_NOT_FOUND',
    'TECH_STACK_NOT_FOUND',
    'THUMBNAIL_REQUIRED',
    'PROJECT_SLUG_TAKEN',
    'TECH_STACK_NAME_TAKEN',
    'TECH_STACK_SLUG_TAKEN',
    'PROJECT_ORDER_OUTDATED',
    'EXPERIENCE_ORDER_OUTDATED',
    'TECH_STACK_ORDER_OUTDATED',
  ])('ERROR_CODES.%s 가 같은 문자열이다', (code) => {
    expect((ERROR_CODES as Record<string, string>)[code]).toBe(code);
  });
});
