import { randomUUID } from 'node:crypto';
import { expectErrorShape } from './fixtures/error-body';
import { seedPost } from './fixtures/admin-posts-app';
import {
  createMediaHarness,
  MEDIA_PATH,
  type MediaBody,
  type MediaHarness,
  type MediaListBody,
  seedMedia,
} from './fixtures/media-app';
import { makeImage } from './fixtures/media-images';

// M4-U8c 규약 1~8: GET /api/admin/media?q=… 는 원래 파일 이름(originalName)의 부분 일치(대소문자 무시)로 거른다.
// 실제 PostgreSQL + 임시 UPLOAD_DIR. 시드는 DB 에 직접 넣고, 업로드 한글 이름만 실제 업로드로 확인한다.

const OK = 200;
const CREATED = 201;
const BAD_REQUEST = 400;
const UNAUTHORIZED = 401;
const MS_PER_MINUTE = 60_000;
const UPLOAD_IMAGE_SIZE = { width: 40, height: 30 };

describe('미디어 목록 파일 이름 검색 q (실제 PostgreSQL)', () => {
  let h: MediaHarness;

  beforeAll(async () => {
    h = await createMediaHarness();
  });
  afterAll(async () => {
    await h?.close();
  });
  beforeEach(async () => {
    await h.reset();
  });

  const list = (query = '') => h.get(`${MEDIA_PATH}${query}`);
  const listBody = async (query = '') => {
    const response = await list(query);
    expect(response.status).toBe(OK);
    return response.body as MediaListBody;
  };
  /** 검색어를 URL 인코딩해 q 쿼리로 보낸다(공백·%·\ 도 그대로 전달). */
  const search = (q: string, extra = '') => listBody(`?q=${encodeURIComponent(q)}${extra}`);
  const idsOf = (body: MediaListBody) => body.items.map((item) => item.id);
  const namesOf = (body: MediaListBody) => body.items.map((item) => item.originalName);
  const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * MS_PER_MINUTE);
  const named = (originalName: string, createdAt?: Date) =>
    seedMedia(h.prisma, { originalName, createdAt });

  async function markUsed(mediaId: string): Promise<void> {
    const post = await seedPost(h.prisma);
    await h.prisma.mediaUsage.create({
      data: { mediaId, ownerType: 'post', ownerId: String(post.id) },
    });
  }

  describe('성공: 부분 일치', () => {
    it('이름의 앞·가운데·확장자 부분으로 찾고 대소문자는 무시한다', async () => {
      const target = await named('Quarterly-Report.PDF');
      await named('other-file.png');

      for (const q of ['quarterly', 'terly-rep', 'report', '.pdf', 'PDF', 'QUARTERLY-report.pdf']) {
        expect(idsOf(await search(q))).toEqual([target.id]);
      }
    });

    it('한글 이름은 앞·가운데·뒤 부분으로 찾는다', async () => {
      const target = await named('여름 바다 사진.png');
      await named('겨울 산 사진.png');

      expect(idsOf(await search('여름'))).toEqual([target.id]);
      expect(idsOf(await search('바다'))).toEqual([target.id]);
      expect(idsOf(await search('다 사진.png'))).toEqual([target.id]);
    });

    it('가운데 공백이 있는 검색어는 공백까지 그대로 찾는다', async () => {
      const spaced = await named('my summer photo.png');
      await named('my-summer-photo.png');

      expect(idsOf(await search('my summer'))).toEqual([spaced.id]);
    });

    it('앞뒤 공백은 지우고 찾는다', async () => {
      const target = await named('notes.txt');
      await named('photo.png');

      expect(idsOf(await search('   notes  '))).toEqual([target.id]);
    });

    it('한 글자 검색어도 찾는다(최소 길이 없음)', async () => {
      const target = await named('z.png');
      await named('abc.png');

      expect(idsOf(await search('z'))).toEqual([target.id]);
    });

    it('결과가 없으면 빈 쪽(totalItems 0, totalPages 0)이다', async () => {
      await named('photo.png');

      const body = await search('없는이름');

      expect(body).toEqual({ items: [], page: 1, size: 20, totalItems: 0, totalPages: 0 });
    });
  });

  describe('성공: 특수 문자는 글자 그대로', () => {
    it('% 는 와일드카드가 아니라 글자 % 로만 찾는다', async () => {
      const literal = await named('할인 100%.png');
      await named('할인 100abc.png'); // % 가 와일드카드라면 걸릴 이름
      await named('percent.png');

      expect(idsOf(await search('%'))).toEqual([literal.id]);
      expect(idsOf(await search('100%'))).toEqual([literal.id]);
    });

    it('_ 는 한 글자 와일드카드가 아니라 글자 _ 로만 찾는다', async () => {
      const literal = await named('a_b.png');
      await named('axb.png'); // _ 가 와일드카드라면 걸릴 이름
      await named('a-b.png');

      expect(idsOf(await search('a_b'))).toEqual([literal.id]);
      expect(idsOf(await search('_'))).toEqual([literal.id]);
    });

    it('\\ 는 이스케이프 문자가 아니라 글자 \\ 로만 찾는다', async () => {
      const literal = await named('dir\\file.png');
      await named('dirfile.png'); // \ 가 이스케이프라면 걸릴 이름
      await named('dir/file.png');

      expect(idsOf(await search('\\'))).toEqual([literal.id]);
      expect(idsOf(await search('dir\\f'))).toEqual([literal.id]);
    });

    it('% 와 _ 가 \\ 와 섞여도 그대로 찾는다', async () => {
      const literal = await named('x\\%_y.png');
      await named('x%_y.png');
      await named('xQQQy.png');

      expect(idsOf(await search('\\%_'))).toEqual([literal.id]);
    });
  });

  describe('성공: 한글 조합 형태(NFC·NFD)', () => {
    const NFC_NAME = '한글 보고서.png';
    const NFD_NAME = NFC_NAME.normalize('NFD');

    it('시드 이름이 서로 다른 문자열이다(NFC ≠ NFD)', () => {
      expect(NFC_NAME.normalize('NFC')).toBe(NFC_NAME);
      expect(NFD_NAME).not.toBe(NFC_NAME);
      expect('보고서'.normalize('NFD')).not.toBe('보고서');
    });

    it('NFD 로 저장된 이름을 NFC 검색어로 찾고 응답의 이름은 저장된 그대로다', async () => {
      const stored = await named(NFD_NAME);
      await named('english-notes.png');

      const body = await search('보고서'.normalize('NFC'));

      expect(idsOf(body)).toEqual([stored.id]);
      expect(body.items[0]?.originalName).toBe(NFD_NAME);
    });

    it('NFC 로 저장된 이름을 NFD 검색어로 찾고 응답의 이름은 저장된 그대로다', async () => {
      const stored = await named(NFC_NAME);
      await named('english-notes.png');

      const body = await search('보고서'.normalize('NFD'));

      expect(idsOf(body)).toEqual([stored.id]);
      expect(body.items[0]?.originalName).toBe(NFC_NAME);
    });

    it('NFC·NFD 로 각각 저장된 두 이름이 NFC 검색어 하나에 함께 나온다', async () => {
      const older = await named(NFD_NAME, minutesAgo(5));
      const newer = await named(NFC_NAME, minutesAgo(1));

      const body = await search('한글 보고서'.normalize('NFC'));

      expect(idsOf(body)).toEqual([newer.id, older.id]);
      expect(namesOf(body)).toEqual([NFC_NAME, NFD_NAME]);
    });

    it('NFD 이름은 자모 단위로 비교되므로 "가" 로 "각" 이 함께 나올 수 있다(허용)', async () => {
      const stored = await named('각.png'.normalize('NFD'));

      expect(idsOf(await search('가'))).toContain(stored.id);
    });
  });

  describe('성공: 실제 업로드로 저장한 이름', () => {
    it('업로드한 한글 파일 이름을 검색으로 찾고 이름이 그대로 나온다', async () => {
      const file = await makeImage('png', UPLOAD_IMAGE_SIZE);
      const uploaded = await h.upload({
        file,
        filename: '여름 휴가 사진.png',
        contentType: 'image/png',
        kind: 'image',
      });
      expect(uploaded.status).toBe(CREATED);
      const media = uploaded.body as MediaBody;
      await named('겨울 사진.png');

      const body = await search('휴가');

      expect(idsOf(body)).toEqual([media.id]);
      expect(body.items[0]?.originalName).toBe('여름 휴가 사진.png');
    });

    it('업로드 사진은 저장 파일이 .webp 여도 원래 이름의 png 로 찾는다', async () => {
      const file = await makeImage('png', UPLOAD_IMAGE_SIZE);
      const uploaded = await h.upload({
        file,
        filename: 'photo.png',
        contentType: 'image/png',
        kind: 'image',
      });
      expect(uploaded.status).toBe(CREATED);
      const media = uploaded.body as MediaBody;
      expect(media.url.endsWith('.webp')).toBe(true);

      expect(idsOf(await search('png'))).toEqual([media.id]);
      expect(idsOf(await search('webp'))).toEqual([]);
    });
  });

  describe('성공: 다른 쿼리와 함께', () => {
    it('q 는 최신순을 유지하고 totalItems·totalPages 는 걸러진 수 기준이다', async () => {
      const older = await named('trip-1.png', minutesAgo(30));
      const newest = await named('trip-3.png', minutesAgo(1));
      const middle = await named('trip-2.png', minutesAgo(10));
      await named('other.png', minutesAgo(2));

      const body = await search('trip');

      expect(idsOf(body)).toEqual([newest.id, middle.id, older.id]);
      expect(body).toMatchObject({ page: 1, size: 20, totalItems: 3, totalPages: 1 });
    });

    it('q&page&size 는 걸러진 목록 기준으로 페이지가 나뉜다', async () => {
      const a = await named('trip-a.png', minutesAgo(1));
      await named('other-1.png', minutesAgo(2));
      const b = await named('trip-b.png', minutesAgo(3));
      const c = await named('trip-c.png', minutesAgo(4));
      await named('other-2.png', minutesAgo(5));
      const d = await named('trip-d.png', minutesAgo(6));
      const e = await named('trip-e.png', minutesAgo(7));

      const first = await search('trip', '&page=1&size=2');
      const second = await search('trip', '&page=2&size=2');
      const third = await search('trip', '&page=3&size=2');
      const beyond = await search('trip', '&page=4&size=2');

      expect(idsOf(first)).toEqual([a.id, b.id]);
      expect(idsOf(second)).toEqual([c.id, d.id]);
      expect(idsOf(third)).toEqual([e.id]);
      expect(beyond.items).toEqual([]);
      expect(second).toMatchObject({ page: 2, size: 2, totalItems: 5, totalPages: 3 });
      expect(beyond.totalItems).toBe(5);
    });

    it('q&kind=image 는 두 조건을 모두 만족하는 것만 준다', async () => {
      const image = await named('report-image.png', minutesAgo(1));
      await seedMedia(h.prisma, {
        kind: 'DOCUMENT',
        path: `docs/${randomUUID()}.pdf`,
        mimeType: 'application/pdf',
        originalName: 'report-doc.pdf',
        createdAt: minutesAgo(2),
      });
      await named('plain.png', minutesAgo(3));

      const body = await search('report', '&kind=image');

      expect(idsOf(body)).toEqual([image.id]);
      expect(body.totalItems).toBe(1);
    });

    it('q&kind=document 는 두 조건을 모두 만족하는 것만 준다', async () => {
      await named('report-image.png', minutesAgo(1));
      const document = await seedMedia(h.prisma, {
        kind: 'DOCUMENT',
        path: `docs/${randomUUID()}.pdf`,
        mimeType: 'application/pdf',
        originalName: 'report-doc.pdf',
        createdAt: minutesAgo(2),
      });

      const body = await search('report', '&kind=document');

      expect(idsOf(body)).toEqual([document.id]);
      expect(body.totalItems).toBe(1);
    });

    it('q&unused=true 는 사용처 0건이면서 이름이 맞는 것만 주고 usageCount 는 0 이다', async () => {
      const usedMatch = await named('trip-used.png', minutesAgo(1));
      const unusedMatch = await named('trip-free.png', minutesAgo(2));
      const unusedOther = await named('other-free.png', minutesAgo(3));
      await markUsed(usedMatch.id);

      const body = await search('trip', '&unused=true');

      expect(idsOf(body)).toEqual([unusedMatch.id]);
      expect(idsOf(body)).not.toContain(unusedOther.id);
      expect(body.items[0]?.usageCount).toBe(0);
      expect(body.totalItems).toBe(1);
    });

    it('q 만 쓰면 사용 중인 미디어도 usageCount 와 함께 나온다', async () => {
      const used = await named('trip-used.png');
      await markUsed(used.id);

      const body = await search('trip');

      expect(idsOf(body)).toEqual([used.id]);
      expect(body.items[0]?.usageCount).toBe(1);
    });
  });

  describe('성공: 조합과 경계', () => {
    it('특수 문자와 NFD 한글이 섞인 검색어도 글자 그대로 찾는다', async () => {
      const stored = await named('할인%_\\한글.png'.normalize('NFD'));
      await named('할인AAA한글.png'.normalize('NFD')); // %·_·\\ 가 와일드카드라면 걸릴 이름
      await named('할인%_\\영문.png');

      expect(idsOf(await search('인%_\\한글'.normalize('NFC')))).toEqual([stored.id]);
      expect(idsOf(await search('인%_\\한글'.normalize('NFD')))).toEqual([stored.id]);
    });

    it('q·kind·unused 를 셋 다 쓰면 세 조건을 모두 만족하는 것만 준다(이름 조건이 다른 조건을 풀지 않는다)', async () => {
      const target = await named('trip-target.png', minutesAgo(1));
      const usedImage = await named('trip-used.png', minutesAgo(2));
      await seedMedia(h.prisma, {
        kind: 'DOCUMENT',
        path: `docs/${randomUUID()}.pdf`,
        mimeType: 'application/pdf',
        originalName: 'trip-doc.pdf',
        createdAt: minutesAgo(3),
      });
      await named('other-free.png', minutesAgo(4));
      await markUsed(usedImage.id);

      const body = await search('trip', '&kind=image&unused=true');

      expect(idsOf(body)).toEqual([target.id]);
      expect(body).toMatchObject({ totalItems: 1, totalPages: 1 });
    });

    it('NFC·NFD 두 형태로 검색해도 kind·unused 조건은 그대로 적용된다', async () => {
      const free = await named('한글 문서.png'.normalize('NFD'), minutesAgo(1));
      const used = await named('한글 문서 2.png', minutesAgo(2));
      await markUsed(used.id);

      const body = await search('한글 문서', '&kind=image&unused=true');

      expect(idsOf(body)).toEqual([free.id]);
    });

    it('매우 긴 검색어도 오류 없이 빈 결과를 준다', async () => {
      await named('photo.png');

      const body = await search('a'.repeat(5000));

      expect(body).toEqual({ items: [], page: 1, size: 20, totalItems: 0, totalPages: 0 });
    });

    it('이름 전체와 같은 긴 검색어는 찾는다', async () => {
      const longName = `${'가나다'.repeat(60)}.png`;
      const stored = await named(longName);

      expect(idsOf(await search(longName))).toEqual([stored.id]);
    });
  });

  describe('성공: 이름이 아닌 값은 찾지 않는다', () => {
    it('저장 경로·UUID·MIME 으로는 찾지 않는다', async () => {
      const uuid = randomUUID();
      await seedMedia(h.prisma, {
        path: `2026/12/${uuid}.webp`,
        originalName: 'photo.png',
        mimeType: 'image/webp',
      });

      expect(idsOf(await search(uuid))).toEqual([]);
      expect(idsOf(await search(uuid.slice(0, 8)))).toEqual([]);
      expect(idsOf(await search('2026/12'))).toEqual([]);
      expect(idsOf(await search('image/webp'))).toEqual([]);
      expect(idsOf(await search('webp'))).toEqual([]);
    });
  });

  describe('거부', () => {
    it('q 를 두 번 보내면 400 VALIDATION_FAILED 이고 메시지에 q 가 들어 있다', async () => {
      const response = await list('?q=a&q=b');

      expect(response.status).toBe(BAD_REQUEST);
      expectErrorShape(response.body, {
        statusCode: BAD_REQUEST,
        code: 'VALIDATION_FAILED',
        path: MEDIA_PATH,
      });
      expect(JSON.stringify(response.body.message)).toMatch(/\bq\b/);
      // 쿼리 자체를 모르는 속성으로 거절하는 지금의 메시지가 아니라, 값 검증으로 거절해야 한다.
      expect(JSON.stringify(response.body.message)).not.toContain('should not exist');
    });

    it('쿠키가 없으면 q 를 붙여도 401 이다', async () => {
      const response = await h.anonymous().get(`${MEDIA_PATH}?q=photo`);

      expect(response.status).toBe(UNAUTHORIZED);
    });
  });

  describe('회귀', () => {
    it.each([
      ['생략', ''],
      ['빈 값', '?q='],
      ['공백뿐', `?q=${encodeURIComponent('   ')}`],
    ])('q %s 는 거르지 않고 q 가 없던 때와 같은 결과다', async (_label, query) => {
      await named('a.png', minutesAgo(1));
      const used = await named('b.pdf', minutesAgo(2));
      await markUsed(used.id);
      await named('c.png', minutesAgo(3));
      const baseline = await listBody();

      const body = await listBody(query);

      expect(body).toEqual(baseline);
      expect(body.totalItems).toBe(3);
      expect(body.items.map((item) => item.usageCount)).toEqual([0, 1, 0]);
    });

    it('빈 q 도 kind·페이지 쿼리와 함께 쓰면 그 쿼리만 적용한다', async () => {
      const image = await named('a.png', minutesAgo(1));
      await seedMedia(h.prisma, {
        kind: 'DOCUMENT',
        path: `docs/${randomUUID()}.pdf`,
        mimeType: 'application/pdf',
        createdAt: minutesAgo(2),
      });

      const body = await listBody('?q=&kind=image&page=1&size=5');

      expect(idsOf(body)).toEqual([image.id]);
      expect(body).toMatchObject({ page: 1, size: 5, totalItems: 1, totalPages: 1 });
    });

    it('응답 형식은 그대로다(items·page·size·totalItems·totalPages)', async () => {
      await named('photo.png');

      const body = await search('photo');

      expect(Object.keys(body).sort()).toEqual([
        'items',
        'page',
        'size',
        'totalItems',
        'totalPages',
      ]);
      expect(Object.keys(body.items[0] ?? {}).sort()).toEqual([
        'createdAt',
        'height',
        'id',
        'kind',
        'mimeType',
        'originalName',
        'sizeBytes',
        'url',
        'usageCount',
        'width',
      ]);
    });
  });
});
