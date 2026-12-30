import type { MediaKind } from '@/lib/media/media-api';

// 미디어 화면의 조건(파일 종류·미사용만·파일 이름 검색어·페이지)과 URL 쿼리 사이의 변환 (지시서 M3-12c 규약 3).
// 조건을 URL에 담아 새로고침·뒤로 가기에서 유지한다. 기본값(이미지·해제·빈 검색어·1쪽)은 주소에 쓰지 않는다.

export interface MediaQuery {
  kind: MediaKind;
  unused: boolean;
  q: string;
  page: number;
}

export const MEDIA_PATH = '/admin/media';
export const MEDIA_PAGE_SIZE = 20;

const DEFAULT_KIND: MediaKind = 'image';
const FIRST_PAGE = 1;
const UNUSED_ON = 'true';

type ReadableParams = { get(name: string): string | null };

function kindOf(raw: string | null): MediaKind {
  return raw === 'document' ? 'document' : DEFAULT_KIND;
}

function pageOf(raw: string | null): number {
  const page = Number(raw);
  return Number.isInteger(page) && page >= FIRST_PAGE ? page : FIRST_PAGE;
}

/** URL 쿼리를 조건으로 읽는다. 모르는 값은 기본값으로 둔다(주소를 손으로 고쳐도 화면이 깨지지 않게). */
export function readMediaQuery(params: ReadableParams): MediaQuery {
  return {
    kind: kindOf(params.get('kind')),
    unused: params.get('unused') === UNUSED_ON,
    q: params.get('q')?.trim() ?? '',
    page: pageOf(params.get('page')),
  };
}

export function mediaHref({ kind, unused, q, page }: MediaQuery): string {
  const params = new URLSearchParams();
  if (kind !== DEFAULT_KIND) params.set('kind', kind);
  if (unused) params.set('unused', UNUSED_ON);
  if (q) params.set('q', q);
  if (page > FIRST_PAGE) params.set('page', String(page));
  const search = params.toString();
  return search ? `${MEDIA_PATH}?${search}` : MEDIA_PATH;
}
