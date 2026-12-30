import { emptyResponse, errorResponse, jsonResponse, type RecordedCall } from './browser-mocks';
import { mediaItem, type MediaListItem } from './post-editor-harness';

// M4-U8a: 관리자 미디어 화면 단위 시험(올리기·크게 보기)이 같이 쓰는 가짜 API와 도구.
// vi.mock(next/navigation)은 각 spec 파일에 둔다(호이스팅은 파일 단위). 여기서는 구현만 내보낸다.
// 업로드 본문(multipart)을 읽으려면 spec이 installNodeFormData()를 먼저 불러야 한다(jsdom FormData는 본문이 비어 있다).

export const MEDIA_PATH = '/api/admin/media';
export const ORIGIN = 'http://localhost:3000';
const PAGE_SIZE = 20;

/**
 * 서버(M4-U8c)와 같은 파일 이름 검색: 앞뒤 공백을 빼고 대소문자를 구분하지 않는 부분 일치.
 * 검색어를 조합형(NFC)과 풀린 형태(NFD) 둘 다로 찾는다. 빈 검색어는 거르지 않는다.
 */
export function nameMatches(originalName: string, rawQuery: string): boolean {
  const query = rawQuery.trim();
  if (query === '') return true;
  const name = originalName.toLowerCase();
  return [query.normalize('NFC'), query.normalize('NFD')].some((form) =>
    name.includes(form.toLowerCase()),
  );
}

export type Reply = (call: RecordedCall) => Response | Promise<Response>;

export const imageNamed = (name: string, overrides: Partial<MediaListItem> = {}) =>
  mediaItem({ originalName: name, ...overrides });

export const documentNamed = (name: string, overrides: Partial<MediaListItem> = {}) =>
  mediaItem({
    originalName: name,
    kind: 'DOCUMENT',
    mimeType: 'application/pdf',
    url: `/uploads/2026/12/${name}`,
    width: null,
    height: null,
    ...overrides,
  });

export const numberedImages = (count: number) =>
  Array.from({ length: count }, (_, index) =>
    imageNamed(`file-${String(index + 1).padStart(2, '0')}.png`),
  );

export function deferred() {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  return { gate, release };
}

/** multipart 본문에서 올린 파일 이름·종류(kind 필드)를 읽는다. */
export function uploadOf(call: RecordedCall): {
  name: string | undefined;
  kind: string | undefined;
} {
  const body = call.body ?? '';
  return {
    name: /name="file"; filename="([^"]*)"/.exec(body)?.[1],
    kind: /name="kind"\r\n\r\n([^\r]*)/.exec(body)?.[1],
  };
}

/**
 * 미디어 API 가짜: GET(kind·unused·q·page·size)·DELETE(기본 204)·POST(올리면 맨 앞에 더하고 201).
 * onUpload로 올리기 응답을 바꾼다(실패·지연). 요청 기록은 installHttpMock이 한다.
 */
export class FakeLibraryMedia {
  items: MediaListItem[];
  onDelete: Reply | undefined;
  /** name은 올린 파일 이름. undefined를 돌려주면 기본(201 + 목록 맨 앞에 더함)으로 처리한다. */
  onUpload:
    ((call: RecordedCall, name: string) => Response | Promise<Response> | undefined) | undefined;

  constructor(items: MediaListItem[] = []) {
    this.items = [...items];
  }

  handle(call: RecordedCall): Response | Promise<Response> {
    const url = new URL(call.path, ORIGIN);
    if (url.pathname === MEDIA_PATH) {
      if (call.method === 'GET') return this.list(url.searchParams);
      if (call.method === 'POST') return this.upload(call);
    }
    const id = /^\/api\/admin\/media\/([^/]+)$/.exec(url.pathname)?.[1];
    if (call.method === 'DELETE' && id) {
      return this.onDelete ? this.onDelete(call) : this.remove(id);
    }
    return errorResponse(500, 'UNPLANNED');
  }

  remove(id: string): Response {
    this.items = this.items.filter((item) => item.id !== id);
    return emptyResponse(204);
  }

  private upload(call: RecordedCall): Response | Promise<Response> {
    const { name } = uploadOf(call);
    if (!name) return errorResponse(400, 'MEDIA_INVALID');
    return this.onUpload?.(call, name) ?? this.accept(call);
  }

  /** 올린 파일을 목록 맨 앞에 더하고 201을 준다(onUpload가 지연 뒤 정상 처리할 때도 쓴다). */
  accept(call: RecordedCall): Response {
    const { name, kind } = uploadOf(call);
    const item =
      kind === 'document'
        ? documentNamed(name ?? 'unnamed.pdf', { sizeBytes: 4096 })
        : imageNamed(name ?? 'unnamed.png');
    this.items = [item, ...this.items];
    return jsonResponse(201, item);
  }

  private list(query: URLSearchParams): Response {
    const kind = (query.get('kind') ?? 'image').toUpperCase();
    const unusedOnly = query.get('unused') === 'true';
    const page = Number(query.get('page') ?? 1);
    const size = Number(query.get('size') ?? PAGE_SIZE);
    const nameQuery = query.get('q') ?? '';
    const matching = this.items.filter(
      (item) =>
        item.kind === kind &&
        (!unusedOnly || item.usageCount === 0) &&
        nameMatches(item.originalName, nameQuery),
    );
    return jsonResponse(200, {
      items: matching.slice((page - 1) * size, page * size),
      page,
      size,
      totalItems: matching.length,
      totalPages: Math.ceil(matching.length / size),
    });
  }
}
