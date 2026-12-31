import {
  CSRF_HEADER_NAME,
  dtoFields,
  generatedSchemaBlock,
  generatedTypes,
  document,
  operation,
  parameterOf,
  refNameOf,
  responseSchemaOf,
} from './fixtures/openapi-document';

// M4-U8e 규약 13: GET /api/admin/media/{id}/usages 의 OpenAPI 계약과 생성 타입.
// 저장소에 커밋된 backend/openapi.json 과 frontend/src/generated/api-types.ts 를 읽어 고정한다(DB 불필요).

const PATH = '/api/admin/media/{id}';
const USAGES_PATH = `${PATH}/usages`;
const ITEM_DTO = 'MediaUsageItemDto';
const LIST_DTO = 'MediaUsageListResponseDto';
const OWNER_TYPES = ['experience', 'post', 'post_draft', 'profile', 'project'];

describe('OpenAPI 계약: 미디어 사용처 조회 (M4-U8e)', () => {
  describe('경로와 응답', () => {
    it('GET /api/admin/media/{id}/usages 가 Media 태그로 문서에 있다', () => {
      expect(operation('GET', USAGES_PATH).tags).toEqual(operation('GET', '/api/admin/media').tags);
    });

    it('id 는 uuid 형식의 필수 path 파라미터이고 쿼리는 없다', () => {
      const id = parameterOf('GET', USAGES_PATH, { in: 'path', name: 'id' });
      const queries = (operation('GET', USAGES_PATH).parameters ?? []).filter(
        (parameter) => parameter.in === 'query',
      );

      expect(id?.required).toBe(true);
      expect(id?.schema?.type).toBe('string');
      expect(id?.schema?.format).toBe('uuid');
      expect(queries).toEqual([]);
    });

    it('200 은 MediaUsageListResponseDto 다', () => {
      expect(refNameOf(responseSchemaOf('GET', USAGES_PATH, '200'))).toBe(LIST_DTO);
    });

    it.each(['400', '401', '404'])('%s 응답이 선언돼 있다', (status) => {
      const response = operation('GET', USAGES_PATH).responses?.[status];

      expect(response).toBeDefined();
      expect(refNameOf(response?.content?.['application/json']?.schema)).toBe('ErrorResponseDto');
    });

    it('GET 은 요청 본문과 CSRF 헤더 파라미터가 없다(읽기 작업)', () => {
      const op = operation('GET', USAGES_PATH);

      expect(op.requestBody).toBeUndefined();
      expect((op.parameters ?? []).some((p) => p.name === CSRF_HEADER_NAME)).toBe(false);
    });
  });

  describe('DTO', () => {
    it('MediaUsageListResponseDto 는 필수 배열 items(MediaUsageItemDto)만 갖는다', () => {
      const { properties, required } = dtoFields(LIST_DTO);

      expect(Object.keys(properties)).toEqual(['items']);
      expect(required).toEqual(['items']);
      expect(properties.items?.type).toBe('array');
      expect(refNameOf(properties.items?.items)).toBe(ITEM_DTO);
    });

    it('MediaUsageItemDto 는 ownerType·ownerId·title·postId 네 필드이고 모두 필수다', () => {
      const { properties, required } = dtoFields(ITEM_DTO);

      expect(Object.keys(properties).sort()).toEqual(['ownerId', 'ownerType', 'postId', 'title']);
      expect([...required].sort()).toEqual(['ownerId', 'ownerType', 'postId', 'title']);
    });

    it('title 은 nullable 문자열, postId 는 nullable 정수다', () => {
      const { properties } = dtoFields(ITEM_DTO);

      expect(properties.title?.type).toBe('string');
      expect(properties.title?.nullable).toBe(true);
      expect(properties.postId?.type).toBe('integer');
      expect(properties.postId?.nullable).toBe(true);
    });

    it('ownerType 은 MediaUsageDto 와 같은 다섯 값이고 ownerId 는 문자열이다', () => {
      const { properties } = dtoFields(ITEM_DTO);

      expect([...(properties.ownerType?.enum ?? [])].sort()).toEqual(OWNER_TYPES);
      expect(properties.ownerId?.type).toBe('string');
    });
  });

  describe('기존 계약은 그대로', () => {
    it('MediaUsageDto 는 ownerType·ownerId 두 필드뿐이다(title·postId 가 섞이지 않는다)', () => {
      expect(Object.keys(dtoFields('MediaUsageDto').properties).sort()).toEqual([
        'ownerId',
        'ownerType',
      ]);
    });

    it('DELETE 409 는 여전히 MediaInUseErrorDto 이고 usages 는 MediaUsageDto 배열이다', () => {
      const conflict = operation('DELETE', PATH).responses?.['409'];
      const usages = dtoFields('MediaInUseErrorDto').properties.usages;

      expect(refNameOf(conflict?.content?.['application/json']?.schema)).toBe('MediaInUseErrorDto');
      expect(refNameOf(usages?.items)).toBe('MediaUsageDto');
    });

    it('목록 GET /api/admin/media 는 그대로 MediaListResponseDto 다', () => {
      expect(refNameOf(responseSchemaOf('GET', '/api/admin/media', '200'))).toBe(
        'MediaListResponseDto',
      );
    });
  });

  describe('생성 타입(api-types.ts)', () => {
    const operationId = (): string => {
      const id = (operation('GET', USAGES_PATH) as { operationId?: string }).operationId;
      if (id === undefined) throw new Error('사용처 조회 작업에 operationId 가 없다');
      return id;
    };

    it('경로가 paths 에 있고 작업이 operations 에 연결돼 있다', () => {
      const start = generatedTypes.indexOf(`"${USAGES_PATH}": {`);

      expect(start).toBeGreaterThan(-1);
      expect(generatedTypes.slice(start, start + 400)).toContain(
        `get: operations["${operationId()}"]`,
      );
    });

    it('operations 의 200 응답이 MediaUsageListResponseDto 다', () => {
      const start = generatedTypes.indexOf(`    ${operationId()}: {`);
      const block = generatedTypes.slice(start, generatedTypes.indexOf('\n    };', start));

      expect(start).toBeGreaterThan(-1);
      expect(block).toContain(`"application/json": components["schemas"]["${LIST_DTO}"]`);
    });

    it('MediaUsageItemDto 는 title: string | null, postId: number | null 필수 필드다', () => {
      const block = generatedSchemaBlock(ITEM_DTO);

      expect(block).toMatch(/\n\s+title: string \| null;/);
      expect(block).toMatch(/\n\s+postId: number \| null;/);
      expect(block).toMatch(/\n\s+ownerId: string;/);
      expect(block).toMatch(
        /\n\s+ownerType: "post" \| "post_draft" \| "project" \| "experience" \| "profile";/,
      );
    });

    it('MediaUsageListResponseDto 는 items: MediaUsageItemDto[] 다', () => {
      expect(generatedSchemaBlock(LIST_DTO)).toContain(
        `items: components["schemas"]["${ITEM_DTO}"][];`,
      );
    });

    it('기존 MediaUsageDto 의 생성 타입에는 title·postId 가 없다', () => {
      const block = generatedSchemaBlock('MediaUsageDto');

      expect(block).not.toMatch(/\n\s+title/);
      expect(block).not.toMatch(/\n\s+postId/);
    });
  });

  it('문서에 새 DTO 두 개가 components 에 있다', () => {
    expect(Object.keys(document.components.schemas)).toEqual(
      expect.arrayContaining([ITEM_DTO, LIST_DTO]),
    );
  });
});
